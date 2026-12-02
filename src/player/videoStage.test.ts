/**
 * The video stage — and the full-screen iframe it must never bring back.
 *
 * `YouTubeAdapter`'s own docstring records what happened the last time this
 * iframe was allowed a real size: `position:absolute;inset:0;100%x100%` on the
 * reasoning that "the UI layer positions it via CSS", with no such container
 * ever built. The mount is a sibling of a hidden `<audio>` on `document.body`,
 * so with no positioned ancestor `inset:0` resolved against the VIEWPORT —
 * measured on production, a 1146x749 iframe over the whole app, every `nav`
 * gone, and every tap landing on YouTube.
 *
 * So these test the two properties that keep that from recurring: the stage is
 * only ever a container the UI hands over, and releasing restores the hidden
 * geometry rather than leaving the element sized.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';
import { claimVideoStage, currentVideoStage, onVideoStageChange } from './videoStage';

const el = (name: string) => ({ name }) as unknown as HTMLElement;

test('nothing is on stage until a surface offers one', () => {
  assert.equal(currentVideoStage(), null);
});

test('claiming and releasing round-trips to empty', () => {
  const release = claimVideoStage(el('artwork'));
  assert.ok(currentVideoStage(), 'the slot must be readable while claimed');
  release();
  assert.equal(currentVideoStage(), null, 'releasing must clear the stage');
});

test('a stale release cannot tear down the current stage', () => {
  // Two surfaces are mounted at once mid-transition (the full player opening
  // over the mini bar). If the loser's unmount cleared the stage, the video
  // would blank out at exactly the moment the player appeared.
  const releaseFirst = claimVideoStage(el('mini'));
  const releaseSecond = claimVideoStage(el('full'));
  releaseFirst();
  assert.ok(currentVideoStage(), 'the newer claim must survive the older release');
  releaseSecond();
  assert.equal(currentVideoStage(), null);
});

test('subscribers hear both claim and release', () => {
  const seen: (string | null)[] = [];
  const off = onVideoStageChange((s) => seen.push(s ? 'claimed' : null));
  const release = claimVideoStage(el('artwork'));
  release();
  off();
  assert.deepEqual(seen, ['claimed', null]);
  // And nothing after unsubscribing — a listener holding a detached node for
  // the life of the page is the leak this guards.
  const release2 = claimVideoStage(el('again'));
  release2();
  assert.deepEqual(seen, ['claimed', null], 'an unsubscribed listener must stay silent');
});

test('the hidden geometry is what a release returns to', () => {
  // THE LOAD-BEARING PROPERTY. Hiding by `display:none` or zero size stops
  // YouTube playback outright — that is why the mount is 1x1 rather than
  // hidden — so a release must restore a real, tiny, off-screen box.
  const src = stripComments(
    readFileSync(fileURLToPath(new URL('./adapters/YouTubeAdapter.ts', import.meta.url)), 'utf8'),
  );
  const hidden = src.match(/const HIDDEN_CSS = \[([\s\S]*?)\]\.join/);
  assert.ok(hidden, 'the off-screen geometry must be a named constant, not inline');
  for (const rule of ['width:1px', 'height:1px', 'opacity:0', 'pointer-events:none']) {
    assert.ok(hidden[1].includes(rule), `hidden mount must keep ${rule}`);
  }
  assert.ok(
    !/display:\s*none/.test(hidden[1]),
    'display:none gives the iframe no layout box, which stops playback',
  );
});

test('o adapter segue o palco sem consultar o rótulo `version`', () => {
  // ESTE TESTE FOI INVERTIDO, e vale registrar por quê.
  //
  // Ele exigia `envelope.version === 'official_video' ? followVideoStage`,
  // defendendo que "um upload de imagem estática deve manter a capa — ~93% do
  // catálogo". Medido na tabela de produção, a premissa é falsa duas vezes:
  //
  //   version ausente   6.102 de 6.102 linhas (100%)
  //   artwork ausente   6.102 de 6.102 linhas (100%)
  //
  // Ou seja, o rótulo nunca dizia `official_video` para ninguém, e a "capa"
  // que ele protegia era um gradiente de placeholder. O teste protegia um
  // benefício inexistente e travava a correção.
  //
  // Quem decide se HÁ palco é a UI, num lugar só (`VideoOrArtwork`). O adapter
  // apenas segue o palco que existir — e sem palco, `apply(null)` devolve o
  // mount ao 1x1 fora da tela, que é a proteção que os testes acima fixam.
  const src = stripComments(
    readFileSync(fileURLToPath(new URL('./adapters/YouTubeAdapter.ts', import.meta.url)), 'utf8'),
  );
  assert.match(
    src,
    // O SEGUNDO ARGUMENTO É A RETOMADA DE POSIÇÃO (ver `retomaAposNavegar`), e
    // nada tem a ver com o rótulo que este teste bane — por isso o `[^)]*`.
    /const releaseStage = followVideoStage\(mount[^)]*\)/,
    'o adapter deve seguir o palco incondicionalmente',
  );
  assert.doesNotMatch(
    src,
    /version === 'official_video'\s*\?\s*followVideoStage/,
    'o rótulo não pode voltar a decidir se o iframe aparece',
  );
});

test('o iframe preenche a caixa em porcentagem, nunca em pixels fixos', () => {
  // MEDIDO no celular: caixa 336x189 (16:9 certo) com iframe de 640x360 dentro
  // e `overflow:hidden` no pai — o usuário via a faixa central-esquerda de um
  // vídeo com quase o dobro da largura da janela. `YT.Player` embute 640x360
  // como ATRIBUTOS e ignora o que o pai mede.
  //
  // O app é responsivo: a mesma moldura tem 336px em retrato e 466px em
  // paisagem. Qualquer número fixo aqui só troca um recorte por outro.
  const src = stripComments(
    readFileSync(fileURLToPath(new URL('./adapters/YouTubeAdapter.ts', import.meta.url)), 'utf8'),
  );
  const bloco = src.match(/const preencherCaixa = new MutationObserver\(([\s\S]*?)\}\);/);
  assert.ok(bloco, 'o iframe precisa ser reajustado quando o player o cria');
  assert.match(bloco[1], /width:100%/, 'largura em porcentagem');
  assert.match(bloco[1], /height:100%/, 'altura em porcentagem');
  assert.doesNotMatch(
    bloco[1],
    /\d{2,}px|['"]\d{3,}['"]/,
    'nenhuma dimensão fixa: a caixa manda, o iframe obedece',
  );
  assert.match(src, /preencherCaixa\.disconnect\(\)/, 'o observer precisa ser solto no destroy');
});
