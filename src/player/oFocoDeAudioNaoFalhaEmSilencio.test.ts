/**
 * Perder o foco de áudio não pode ser silencioso.
 *
 * ⚠️ `onAudioFocusChange` ERA A ÚNICA FUNÇÃO DO `audioFocusBridge` SEM
 * `try/catch` — e a única cuja falha é invisível. As outras seis degradam
 * para "não aconteceu", e o pior caso é o comportamento antigo:
 *
 *     requestAudioFocus        falha -> toca à mesma
 *     abandonAudioFocus        falha -> nada para libertar
 *     setNativeKeepAwake       falha -> o ecrã apaga como antes
 *     ensureNotificationPermission / ensureMicPermission -> devolvem false
 *
 * Esta é diferente: se o registo do ouvinte rejeitar, o app fica **sem saber
 * nada** sobre o foco. O comentário do sítio que a chama diz o que isso
 * custa, com as palavras de quem o viveu:
 *
 *     "a phone call talked over the music and pulling headphones blasted
 *      the phone speaker"
 *
 * E havia uma segunda falha, mais subtil: cancelar ANTES de a promessa
 * resolver não cancelava nada (`remove` ainda era `undefined`), e o ouvinte
 * ficava registado para sempre. É a mesma corrida que o `useFocusTrap` pagou
 * em `decisoes-medidas §4.109`.
 */

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const PONTE = stripComments(
  readFileSync(
    fileURLToPath(new URL('./adapters/audioFocusBridge.ts', import.meta.url)),
    'utf8',
  ),
);

test('⚠️ O REGISTO DO OUVINTE REPORTA A FALHA', () => {
  const bloco = PONTE.slice(PONTE.indexOf('export function onAudioFocusChange'));
  assert.match(
    bloco,
    /\.catch\(/,
    'o registo do ouvinte de foco voltou a não ter `.catch` — uma rejeição '
      + 'deixa o app sem pausar na chamada e sem pausar ao tirar os '
      + 'auscultadores, e nada no ecrã o explica',
  );
  // ⚠️ E REPORTAR NÃO É ENGOLIR: um `.catch(() => {})` satisfaria a asserção
  // acima e devolveria exactamente o defeito — falha invisível, agora com
  // aparência de tratada.
  assert.match(
    bloco,
    /diagError\(/,
    'a falha do foco de áudio voltou a ser engolida — `diag.ts` existe para '
      + 'que ela apareça no `adb logcat` em vez de se descobrir pelo sintoma',
  );
});

test('⚠️ CANCELAR ANTES DE RESOLVER NÃO DEIXA O OUVINTE ÓRFÃO', () => {
  const bloco = PONTE.slice(PONTE.indexOf('export function onAudioFocusChange'));
  // A bandeira é o que distingue "ainda não resolveu" de "já não interessa".
  // Sem ela, `remove?.()` sobre `undefined` não faz nada — silenciosamente.
  assert.match(
    bloco,
    /cancelado = true/,
    'o unsubscribe voltou a depender de `remove` já estar atribuído — quem '
      + 'cancelar antes da promessa resolver deixa o ouvinte registado',
  );
  assert.match(
    bloco,
    /if \(cancelado\)/,
    'a promessa deixou de verificar se já foi cancelada antes de guardar o '
      + '`remove` — o ouvinte fica para sempre',
  );
});

test('⚠️ E TODA A PONTE DEGRADA — nenhuma função deixa uma rejeição solta', () => {
  // ⚠️ VARRE O FICHEIRO em vez de listar as funções à mão: a lista é o que
  // fica desactualizado quando alguém acrescenta a oitava.
  //
  // A regra desta ponte está no seu próprio cabeçalho: `registerPlugin`
  // devolve um proxy que REJEITA na web, por isso qualquer chamada sem
  // tratamento vira um erro em tempo de execução no caminho quente do player.
  const chamadas = [...PONTE.matchAll(/await plugin\.\w+/g)].length;
  const tentativas = [...PONTE.matchAll(/try \{/g)].length;
  assert.ok(
    tentativas >= chamadas,
    `${chamadas} chamadas ao plugin para ${tentativas} \`try\` — alguma ficou `
      + 'sem rede, e na web o proxy do Capacitor rejeita sempre',
  );
});

test('o ponto de instalação continua a subscrever o foco', () => {
  // ⚠️ CALCULAR NÃO É USAR: a ponte pode estar perfeita e ninguém subscrever.
  // Foi assim que o foco de áudio não existiu de todo durante meses.
  const single = readFileSync(
    fileURLToPath(new URL('./musicPlayerSingleton.ts', import.meta.url)),
    'utf8',
  );
  assert.match(
    single,
    /onAudioFocusChange\(\(change\)/,
    'o player deixou de subscrever o foco de áudio — volta a chamada a falar '
      + 'por cima da música',
  );
});

test('nenhum outro adaptador registou um ouvinte sem rede', () => {
  // A mesma forma de defeito noutro sítio: `addListener(...).then(...)` sem
  // `.catch`. Varre os adaptadores, porque é onde o Capacitor é tocado.
  const dir = fileURLToPath(new URL('./adapters', import.meta.url));
  const soltos: string[] = [];
  for (const nome of readdirSync(dir)) {
    if (!nome.endsWith('.ts') || /\.test\./.test(nome)) continue;
    const src = stripComments(readFileSync(`${dir}/${nome}`, 'utf8'));
    // ⚠️ SÓ AS CHAMADAS, NÃO AS DECLARAÇÕES. A primeira versão desta varredura
    // apanhou o `NativeAudioAdapter` por causa da INTERFACE
    // (`addListener(event: 'status', …): Promise<…>`), que não executa nada —
    // três falsos positivos a par de um defeito verdadeiro. Uma guarda que
    // grita por nada é desligada por quem lhe bate, por isso exige-se o
    // objecto à frente: `Algo.addListener(`.
    for (const m of src.matchAll(/\w+\.addListener\([\s\S]{0,400}?(?=\n\s*\}|\n\n)/g)) {
      // ⚠️ O `await` ESTÁ ANTES DO CASAMENTO, e a primeira tentativa de o
      // detectar procurou-o DENTRO — nunca lá estava, porque a regex começa
      // em `NativeAudio.addListener`. Olha-se para trás, no que vem antes do
      // índice, que é onde a palavra vive.
      const antes = src.slice(Math.max(0, (m.index ?? 0) - 8), m.index);
      if (/await\s*$/.test(antes)) continue; // propaga para o `try` de quem chama
      if (!/\.catch\(|try \{/.test(m[0])) soltos.push(nome);
    }
  }
  assert.deepEqual(
    [...new Set(soltos)],
    [],
    'estes adaptadores registam um ouvinte sem tratar a rejeição — na web o '
      + 'proxy do Capacitor rejeita, e a falha não chega a ninguém',
  );
});
