/**
 * Uma música pedida em voz alta abre a tela de reprodução.
 *
 * O DEFEITO, relatado pelo fundador na primeira vez que a voz funcionou:
 * *"funcionou, mas abriu a musica minimizada, queria que abrisse na tela de
 * reproducao"*.
 *
 * A busca DIGITADA chama `onOpenNowPlaying()` depois de tocar
 * (`SearchScreen`); a voz chamava `playEnvelope` e parava aí. O mesmo backend,
 * o mesmo player, duas chegadas diferentes — e a voz é onde isto mais importa,
 * porque quem fala de longe não está com a mão no aparelho para maximizar.
 *
 * ⚠️ E A ORDEM É A REGRA: a tela abre DEPOIS de a reprodução começar, nunca no
 * pedido. Abrir antes mostraria o player vazio enquanto a busca corre, e um
 * pedido que não acha nada deixaria a pessoa numa tela de reprodução sem
 * reprodução.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../testSource';

const le = (rel: string) =>
  stripComments(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'));

test('A VOZ ABRE O PLAYER', () => {
  const src = le('./useAmbient.ts');
  assert.match(
    src, /onOpenNowPlaying\?\.\(\)/,
    'a voz voltou a tocar minimizada — ela chama `playEnvelope` e não abre nada',
  );
});

test('e abre DEPOIS de tocar, nunca no pedido', () => {
  // A âncora é a posição relativa a `play_ok`, que só é registrado quando a
  // promessa de reprodução resolve.
  const src = le('./useAmbient.ts');
  const ok = src.indexOf("'play_ok'");
  const abre = src.indexOf('onOpenNowPlaying?.()');
  assert.ok(ok !== -1, 'precondição: `play_ok` existe');
  assert.ok(
    abre > ok,
    'a tela abre antes de a reprodução confirmar — um pedido que não acha '
      + 'nada deixaria a pessoa numa tela de reprodução vazia',
  );
});

test('o App entrega a alça ao microfone', () => {
  // Sem isto o hook recebe `undefined` e o `?.()` vira um silêncio — o teste
  // acima passaria com o defeito de pé.
  const app = le('../../App.tsx');
  const i = app.indexOf('<AmbientMicButton');
  assert.notEqual(i, -1, 'precondição: o botão está montado');
  const bloco = app.slice(i, app.indexOf('/>', i));
  assert.match(
    bloco, /onOpenNowPlaying=\{openNowPlaying\}/,
    'o microfone não recebe mais a alça, então a voz volta a tocar minimizada',
  );
});
