/**
 * Apagar uma lista a tira da tela, sem recarregar a página.
 *
 * O DEFEITO, relatado pelo fundador: *"deletei uma playlist, mas ela nao
 * desapareceu, tive que dar refresh na pagina pra ela sumir"*.
 *
 * A CAUSA: `refreshPlaylists` abria com `if (!state.user) return;` e NUNCA
 * rodava — não há conta, então `user` é sempre `null`. A lista saía do
 * IndexedDB na hora; o que não saía era da MEMÓRIA (`state.playlists`), que é
 * de onde a tela lê. Só um recarregamento relia tudo do zero.
 *
 * ⚠️ É O MESMO PORTEIRO QUE `loadLibrary` TINHA, e eu consertei lá sem olhar o
 * irmão ao lado. A armadilha que este repositório registra como *"a mesma
 * decisão em dois lugares"* — e desta vez os dois lugares estavam no MESMO
 * ARQUIVO, a 50 linhas de distância.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from './testSource';

const SRC = stripComments(
  readFileSync(fileURLToPath(new URL('./sessionStore.ts', import.meta.url)), 'utf8'),
);

test('NENHUMA LEITURA DA BIBLIOTECA EXIGE CONTA', () => {
  // A guarda vale para o arquivo inteiro, não só para a função que eu
  // consertei — foi exatamente assim que o irmão passou despercebido.
  const porteiros = SRC.split('\n')
    .map((l, i) => [i + 1, l] as const)
    .filter(([, l]) => /if\s*\(!\s*state\.user\s*\)/.test(l));
  assert.deepEqual(
    porteiros, [],
    'um porteiro de conta voltou ao sessionStore — `user` é sempre null, '
      + 'então a função inteira vira um `return` silencioso',
  );
});

test('o campo `user` não decide mais nada', () => {
  // Ele sobrevive como tipo porque `api.ts` ainda manda um Bearer quando há um
  // — o teto de gasto do servidor. O que não pode voltar é ele decidindo se
  // uma leitura LOCAL acontece.
  assert.ok(
    !/state\.user\s*(\?|&&|\|\||===|!==)/.test(SRC),
    '`state.user` voltou a ser uma condição',
  );
});

test('e o restauro de sessão órfão não voltou', () => {
  // `bootSession`/`onSignedIn`/`completeNativeOAuth` existiam para um login
  // que não existe — `App.tsx` parou de chamá-los quando a tela de entrar foi
  // apagada, e eles ficaram se chamando entre si.
  for (const morto of ['bootSession', 'onSignedIn', 'completeNativeOAuth']) {
    assert.ok(!SRC.includes(morto), `\`${morto}\` voltou, sem tela de login para servi-lo`);
  }
});
