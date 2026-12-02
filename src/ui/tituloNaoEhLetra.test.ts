/**
 * O nome da música não pode parecer mais uma linha da letra.
 *
 * RELATO DO FUNDADOR
 * ==================
 *   "the title of the music in player page, now playing Tá Rocheda is getting
 *    confused with the lyrics"
 *
 * A CAUSA ERA A RAMPA DE CINZA — título, artista e letra viviam todos nela:
 *
 *     título   text-zinc-100
 *     artista  text-zinc-400
 *     letra    text-zinc-500    (vizinhas)
 *     letra    text-amber-300   (linha atual, o centro de gravidade)
 *
 * Nada marcava o título como um NOME, então ele lia como um verso apagado.
 *
 * ⚠️ A COR NÃO FOI ESCOLHIDA POR GOSTO: `QueuePanel` já pintava o nome da
 * música com `accent.text`. O player era a superfície fora do padrão.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readCode } from '../lib/testSource';

const TELA = readCode(
  new URL('../screens/NowPlayingScreen.tsx', import.meta.url).pathname,
);
const LETRA = readCode(new URL('./LyricsPanel.tsx', import.meta.url).pathname);
// ⚠️ A FILA DELEGA A LINHA A `TrackRow` desde que ganhou as ações que lhe
// faltavam (curtir, enfileirar, tocar-a-seguir, add à lista). O nome da música
// passou a ser marcado lá, então é lá que a regra tem de ser conferida.
const FILA = readCode(new URL('./TrackRow.tsx', import.meta.url).pathname);

test('o titulo do player usa o ACCENT, nao a rampa de cinza da letra', () => {
  const h1 = TELA.slice(TELA.indexOf('<h1'), TELA.indexOf('</h1>'));
  assert.ok(h1.includes('accent.text'),
    'o titulo voltou para a rampa de cinza e confunde-se com a letra');
  assert.doesNotMatch(h1, /text-zinc-\d00/,
    'um tom de zinc no titulo o devolve a familia da letra');
});

test('o titulo nao disputa o olho com a linha cantada', () => {
  // O ambar e o centro de gravidade por decisao deliberada (`LyricsPanel`).
  assert.match(LETRA, /text-amber-300/, 'a linha ativa perdeu o ambar');
  const h1 = TELA.slice(TELA.indexOf('<h1'), TELA.indexOf('</h1>'));
  assert.doesNotMatch(h1, /amber/,
    'titulo em ambar competiria com a linha que esta sendo cantada');
});

test('o app inteiro nomeia uma musica do mesmo jeito', () => {
  // ⚠️ UMA GRAFIA SO. A fila ja usava `accent.text` para o nome da musica; se
  // as duas superficies divergirem de novo, uma delas esta errada.
  assert.ok(FILA.includes('accent.text'),
    'a linha de faixa deixou de marcar o nome da musica com o token do app');
});
