/**
 * O iframe do YouTube tem de nascer DENTRO do mount, e sair com ele.
 *
 * O BUG, medido no celular do fundador: tocar uma faixa e apertar BACK deixava
 * `iframes: 1` com cadeia `IFRAME < BODY` a 1x1, e ZERO elementos
 * `[data-hearqa-yt]`. A música parava sem meio de retomar — "the playing
 * stopped and there is no way to resume".
 *
 * A CAUSA é uma propriedade da API do YouTube, não do nosso layout:
 * `new YT.Player(el)` SUBSTITUI `el` por um `<iframe>`. Passando o mount, ele
 * saía do DOM no instante em que o player subia, e o `mount.remove()` do
 * `destroy()` passava a operar sobre um nó órfão — deixando o iframe tocando
 * solto no body enquanto o app não tinha mais onde montar o próximo.
 *
 * Este teste não carrega o adaptador (ele importa a API do YouTube e a
 * `window`): reproduz a SUBSTITUIÇÃO, que é a parte que importa e a única que
 * o nosso código pode errar.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/** Imita `new YT.Player(el)`: troca o elemento por um iframe. */
function fakeYTPlayer(el: { parentElement: Fake | null }, doc: Fake): Fake {
  const iframe: Fake = { tag: 'IFRAME', children: [], parentElement: null };
  const parent = el.parentElement;
  if (parent) {
    parent.children = parent.children.map((c) => (c === el ? iframe : c));
    iframe.parentElement = parent;
  } else {
    doc.children.push(iframe);
    iframe.parentElement = doc;
  }
  return iframe;
}

type Fake = { tag: string; children: Fake[]; parentElement: Fake | null };
const el = (tag: string): Fake => ({ tag, children: [], parentElement: null });
const append = (p: Fake, c: Fake) => { p.children.push(c); c.parentElement = p; };
const remove = (n: Fake) => {
  if (n.parentElement) n.parentElement.children = n.parentElement.children.filter((c) => c !== n);
  n.parentElement = null;
};
const conta = (root: Fake, tag: string): number =>
  root.children.reduce((n, c) => n + (c.tag === tag ? 1 : 0) + conta(c, tag), 0);

test('passar o MOUNT ao player deixa um iframe orfao no body — o bug', () => {
  const body = el('BODY');
  const mount = el('DIV');
  append(body, mount);

  fakeYTPlayer(mount, body);       // a API troca o mount pelo iframe
  remove(mount);                   // destroy(): opera sobre um no ja orfao

  assert.equal(conta(body, 'IFRAME'), 1, 'o iframe sobreviveu solto no body');
  assert.equal(conta(body, 'DIV'), 0, 'e o mount sumiu junto');
});

test('passar um FILHO descartavel mantem o mount e leva o iframe embora', () => {
  const body = el('BODY');
  const mount = el('DIV');
  append(body, mount);

  const target = el('DIV');
  append(mount, target);
  fakeYTPlayer(target, body);      // o iframe nasce DENTRO do mount

  assert.equal(conta(mount, 'IFRAME'), 1, 'o iframe precisa nascer dentro do mount');

  remove(mount);                   // destroy(): leva o iframe junto
  assert.equal(conta(body, 'IFRAME'), 0, 'nenhum iframe pode sobrar tocando no body');
});

test('o adaptador passa um filho, nunca o mount', () => {
  const src = readFileSync(
    new URL('./adapters/YouTubeAdapter.ts', import.meta.url), 'utf8',
  );
  assert.match(src, /new YT\.Player\(target,/,
    'o player recebeu o mount de volta — o iframe vai orfanar no BACK');
  assert.match(src, /mount\.appendChild\(target\)/,
    'o alvo descartavel precisa viver dentro do mount');
});
