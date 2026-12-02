/**
 * Todo botão de ícone do player diz o que faz, ao rato e ao leitor de ecrã.
 *
 * ⚠️ O DEFEITO, apontado pelo fundador: *"os botyoes precisam de hints
 * (tooltip) pra serem mais intuitivos"*. Estava certo, e a parte irónica é que
 * o TEXTO JÁ EXISTIA: cada botão tinha um `aria-label` com a palavra exacta,
 * traduzida nas 3 línguas. Só que um `aria-label` é invisível para quem vê o
 * ecrã — a informação estava escrita e não chegava a ninguém com olhos.
 *
 * O cabeçalho do player são SETE glifos de 20px sem uma palavra: fechar,
 * procurar, coração, guardar numa lista, letra, fila, expandir.
 *
 * ⚠️ A GUARDA É SOBRE O PAR, NÃO SOBRE O `title`. `hint()` devolve os dois
 * atributos da mesma string, e é isso que se prende: escrever `aria-label` e
 * `title` à mão em cada botão é a lista que se edita em dois sítios, e o
 * primeiro rótulo que mudar num só faz a dica mentir sobre o que o botão faz.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const ler = (rel: string) =>
  stripComments(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'));

// ⚠️ OS TRÊS FICHEIROS, e não só o ecrã. O cabeçalho é um deles; os outros
// dois desenham os botões que o ouvinte usa mais — o transporte (anterior,
// tocar, seguinte, aleatório, repetir) e o microfone. Medido no navegador
// depois do primeiro conserto: os 7 do cabeçalho tinham dica e estes **4 não**,
// porque viviam noutro componente que a guarda não lia.
const FICHEIROS: readonly (readonly [string, string])[] = [
  ['NowPlayingScreen', ler('../screens/NowPlayingScreen.tsx')],
  ['TransportControls', ler('./TransportControls.tsx')],
  ['AmbientMicButton', ler('./AmbientMicButton.tsx')],
];
const PLAYER = FICHEIROS.map(([, src]) => src).join('\n');

test('⚠️ NENHUM BOTÃO DO PLAYER TEM RÓTULO SÓ PARA O LEITOR DE ECRÃ', () => {
  // Um `aria-label` cru é precisamente o estado anterior: certo para quem não
  // vê, mudo para quem vê. No player passa tudo por `hint()`.
  // ⚠️ A REGRA É SOBRE BOTÕES, e nem tudo que tem `aria-label` é um. Estas
  // duas excepções são legítimas e a guarda tem de as deixar passar — uma
  // guarda que recusa código correcto é desligada por quem lhe bate:
  //
  //   role="toolbar"  o rótulo do GRUPO de transporte. Nomeia o conjunto para
  //                   o leitor de ecrã; não é um alvo que se aponte, e um
  //                   `title` ali poria uma dica sobre a barra inteira.
  //   role="status"   o spinner de buffering. É uma MENSAGEM, não um controlo.
  //
  // As duas foram apanhadas por esta guarda ao ser estendida ao
  // `TransportControls`, e a resposta certa foi abrir a excepção, não pôr
  // `title` num elemento que ninguém pode carregar.
  const crus: string[] = [];
  for (const [nome, src] of FICHEIROS) {
    const linhas = src.split('\n');
    linhas.forEach((l, i) => {
      if (!/aria-label=/.test(l)) return;
      const vizinhanca = linhas.slice(Math.max(0, i - 4), i + 4).join(' ');
      if (/role="(toolbar|group|status)"/.test(vizinhanca)) return;
      crus.push(`${nome}:${i + 1}`);
    });
  }
  assert.deepEqual(
    crus,
    [],
    'um botão do player voltou a ter `aria-label` sozinho — quem usa o rato '
      + 'volta a ter de adivinhar o que o ícone faz. Use `hint(t(...))`',
  );
});

test('os rótulos continuam a vir do i18n, não escritos à mão', () => {
  // ⚠️ A DIRECÇÃO OPOSTA desta guarda: ela ficaria verde com `hint('Close')` —
  // rótulo visível, e sem tradução nenhuma. O defeito que isso devolve é pior
  // que o original, porque PARECE consertado.
  //
  // ⚠️ E A PRIMEIRA VERSÃO DESTA ASSERÇÃO NÃO O APANHAVA. Ela era
  // `PLAYER.match(/hint\(([^)]*\)?[^)]*)\)/g)` — uma regex sobre a fonte, com
  // `[^)]*` a atravessar parênteses. Num ficheiro onde o botão a seguir tem
  // `${surface.hover}` e um comentário de 20 linhas, a captura engolia 1,5 kB
  // de texto e a contagem saía errada. Mutante aplicado, suíte verde.
  //
  // A forma certa é olhar CADA SÍTIO DE CHAMADA, não a vizinhança: o que vem
  // logo a seguir a `hint(` tem de ser `t(`.
  const sitios = [...PLAYER.matchAll(/hint\(/g)].map((m) => m.index ?? 0);
  assert.ok(sitios.length >= 6, `só ${sitios.length} botões usam hint()`);
  // ⚠️ E O ARGUMENTO PODE SER UM TERNÁRIO — `hint(playing ? t('player.pause')
  // : t('player.play'))` é correcto e não começa em `t(`. O que a regra exige
  // é que haja uma chamada ao `t()` DENTRO do argumento, não que ele comece
  // por ela: foi assim que esta guarda recusou dois botões certos.
  // ⚠️ E O ARGUMENTO TEM DE SER LIDO ATÉ AO SEU PRÓPRIO FECHO, não por uma
  // janela de N caracteres — uma janela chega ao botão SEGUINTE e vê o `t()`
  // dele. Foi exactamente isso: `hint('Previous')` passava porque 160
  // caracteres à frente estava o `hint(t('player.play'))` do vizinho.
  // Conta-se parênteses, que é a única leitura que não atravessa a fronteira.
  const argumentoDe = (i: number): string => {
    let profundidade = 0;
    for (let j = i; j < PLAYER.length; j++) {
      const c = PLAYER[j];
      if (c === '(') profundidade++;
      else if (c === ')') {
        profundidade--;
        if (profundidade === 0) return PLAYER.slice(i, j + 1);
      }
    }
    return PLAYER.slice(i);
  };
  const literais = sitios
    .map((i) => argumentoDe(i + 'hint'.length))
    .filter((arg) => !arg.includes('t('));
  assert.deepEqual(
    literais,
    [],
    'um `hint()` recebeu texto literal em vez de `t(...)` — o botão passa a '
      + 'dizer inglês a quem abriu o app em português',
  );
});

test('⚠️ E O PAR SAI DA MESMA STRING', () => {
  const FONTE = readFileSync(
    fileURLToPath(new URL('./hint.ts', import.meta.url)),
    'utf8',
  );
  // ⚠️ CALCULAR NÃO É USAR: a função tem de devolver os DOIS atributos a
  // partir do mesmo argumento. Devolver só `title` deixaria o leitor de ecrã
  // sem nome nenhum — que é trocar um defeito de acessibilidade por outro.
  assert.match(
    FONTE,
    /'aria-label':\s*label,\s*title:\s*label/,
    '`hint` deixou de devolver os dois atributos da MESMA string — ou o leitor '
      + 'de ecrã fica sem nome, ou a dica e o rótulo podem divergir',
  );
});
