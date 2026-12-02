/**
 * A voz mostra uma FRASE, nunca o nome de uma chave.
 *
 * ⚠️ O DEFEITO, e a parte irónica é que o comentário imediatamente acima dele
 * descrevia a mesma armadilha e dizia *"este sítio foi esquecido, que é como
 * um defeito consertado volta pela porta do lado"*. Na linha a seguir, o erro
 * voltava pela porta do lado:
 *
 *     {(notice ? t(notice) : null) || (error ? t('voice.error.' + error) : …)}
 *
 * `useAmbient` guarda o erro **cru** — `error: name || message ||
 * 'mic_failed'` — portanto um microfone negado vale `'NotAllowedError'`. A
 * chave montada por interpolação não existe, e `t()` devolve a própria
 * string: o `VoiceOverlay`, que ocupa o ecrã inteiro, mostrava o prefixo do
 * erro de voz seguido do nome da excepção do browser.
 *
 * `voiceMessage.ts` existe exactamente para isto (`toVoiceErrorCode` mapeia
 * qualquer coisa desconhecida para `unknown`), e o irmão `VoiceStatus` já o
 * usava. Faltava no overlay.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { toVoiceErrorCode, voiceErrorKey } from './voiceMessage';

const ler = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

test('⚠️ O NOME DE UMA EXCEPÇÃO DO BROWSER VIRA UMA FRASE', () => {
  // Os valores que `useAmbient` realmente guarda quando algo corre mal.
  for (const cru of ['NotAllowedError', 'NotFoundError', 'AbortError', 'qualquer coisa']) {
    const codigo = toVoiceErrorCode(cru);
    assert.ok(
      codigo,
      `${cru} não foi mapeado — o overlay voltaria a mostrar o texto cru`,
    );
    assert.ok(
      !voiceErrorKey(codigo).includes(cru),
      `a chave de ${cru} ainda carrega o nome da excepção`,
    );
  }
});

test('⚠️ O OVERLAY PASSA PELO `voiceMessage`, não interpola a chave', () => {
  // ⚠️ A ASSERÇÃO É SOBRE O OVERLAY, e não sobre o `VoiceStatus`: o
  // `VoiceStatus` sempre fez isto bem. O defeito vivia na superfície que a
  // pessoa realmente lê — a de ecrã inteiro.
  const src = ler('../../ui/VoiceOverlay.tsx');
  assert.match(
    src,
    /toVoiceErrorCode\(error\)/,
    'o overlay deixou de normalizar o erro — um `NotAllowedError` volta a ser '
      + 'impresso como se fosse uma chave de tradução',
  );
  // ⚠️ E NÃO PODE VOLTAR A MONTAR A CHAVE À MÃO. Esta é a forma exacta do
  // defeito: um prefixo concatenado com o valor cru.
  assert.ok(
    !/['"`]voice\.error\.['"`]\s*\+/.test(src) && !/voice\.error\.\$\{/.test(src),
    'o overlay voltou a montar a chave por interpolação — é precisamente o '
      + 'defeito, e `t()` devolve a string quando a chave não existe',
  );
});

test('as duas superfícies de voz concordam', () => {
  // Uma a dizer a frase e a outra a chave seria pior que as duas erradas:
  // quem reporta vê uma coisa e quem corrige lê outra.
  for (const ficheiro of ['../../ui/VoiceOverlay.tsx', '../../ui/VoiceStatus.tsx']) {
    assert.match(
      ler(ficheiro),
      /voiceErrorKey/,
      `${ficheiro} deixou de usar o mapa partilhado de mensagens de voz`,
    );
  }
});
