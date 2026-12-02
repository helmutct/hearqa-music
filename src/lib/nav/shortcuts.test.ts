/**
 * Shortcuts must never steal a key the focused element already owns.
 *
 * THE BUG THESE EXIST FOR — the most common one in music web apps.
 * Per the HTML spec, a focused `<button>` is activated by Space on KEYUP. A
 * global Space handler that calls `preventDefault()` therefore breaks every
 * button in the app: the user tabs to "Shuffle", presses Space, and playback
 * toggles instead. The control appears dead.
 *
 * YouTube's own docs state the rule: "Play/Pause when the seek bar is
 * selected. Activate a button if a button has focus." `K` exists precisely so
 * there is one binding that never has to guess.
 *
 * WCAG 2.1.4 (Level A) separately requires single-character shortcuts to be
 * disableable, remappable, or focus-scoped — otherwise typing "milk" in the
 * search box mutes the audio.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { shortcutFor, shortcutForMode, type TargetInfo } from './shortcuts';

const BODY: TargetInfo = {
  tagName: 'BODY',
  isContentEditable: false,
  role: null,
  inDialog: false,
  focusVisible: false,
};
const of = (t: Partial<TargetInfo>): TargetInfo => ({ ...BODY, ...t });
const press = (key: string, target = BODY, extra: Partial<{ shiftKey: boolean; hasModifier: boolean }> = {}) =>
  shortcutFor({ key, shiftKey: false, hasModifier: false, target, ...extra });

test('Space toggles playback from the page background', () => {
  assert.deepEqual(press(' '), { kind: 'toggle' });
});

test('⚠️ Space does NOT toggle when a button has KEYBOARD focus', () => {
  // The headline defect. Every one of these owns Space per the HTML spec.
  //
  // ⚠️ ESTE TESTE GANHOU UMA PALAVRA — `focusVisible` — E A INVARIANTE
  // APERTOU EM VEZ DE AFROUXAR. Ele dizia "quando um botão tem o foco", e
  // isso cobria demais: MEDIDO no navegador, um clique de rato no ▶ deixa
  // `BUTTON/Play` focado, e a partir daí o espaço cedia-lhe para sempre. O
  // fundador carregava no espaço e não acontecia nada — *"cliquei na tela com
  // o mouse e nao pausou"*.
  //
  // A regra que um `<button>` tem direito a defender é o espaço de quem
  // NAVEGOU até ele com o teclado. O resto é foco residual de um clique.
  for (const target of [
    of({ tagName: 'BUTTON', focusVisible: true }),
    of({ tagName: 'A', focusVisible: true }),
    of({ tagName: 'SUMMARY', focusVisible: true }),
    of({ tagName: 'INPUT', focusVisible: true }),
    of({ tagName: 'SELECT', focusVisible: true }),
    of({ role: 'button', focusVisible: true }),
    of({ role: 'checkbox', focusVisible: true }),
    of({ role: 'switch', focusVisible: true }),
    of({ role: 'slider', focusVisible: true }),
    of({ role: 'tab', focusVisible: true }),
    of({ role: 'option', focusVisible: true }),
  ]) {
    assert.equal(
      press(' ', target),
      null,
      `Space was stolen from ${target.tagName}/${target.role} — that control now looks dead`,
    );
  }
});

test('⚠️ MAS O FOCO DEIXADO POR UM CLIQUE NÃO CAPTURA O ESPAÇO', () => {
  // O defeito relatado, preso: clicar em ▶ com o rato e carregar no espaço.
  // Sem isto o atalho fica morto até alguém clicar fora de um botão, e nada
  // no ecrã explica porquê.
  for (const target of [
    of({ tagName: 'BUTTON' }),
    of({ role: 'button' }),
    of({ tagName: 'A' }),
  ]) {
    assert.deepEqual(
      press(' ', target),
      { kind: 'toggle' },
      `o espaço continua preso em ${target.tagName}/${target.role} depois de um `
        + 'clique de rato — o atalho parece partido e não há pista no ecrã',
    );
  }
});

test('⚠️ E UM CAMPO DE TEXTO NUNCA PERDE O ESPAÇO, clicado ou não', () => {
  // ⚠️ A DIRECÇÃO OPOSTA, e é por aqui que este conserto podia estragar tudo:
  // se a nova condição valesse para INPUT/TEXTAREA, clicar num campo de busca
  // e escrever uma frase pausaria a música a cada palavra. Quem trata disso é
  // `isTypingContext`, que corre ANTES e não olha para `focusVisible` — este
  // teste prende essa ordem.
  for (const target of [
    of({ tagName: 'INPUT' }),
    of({ tagName: 'TEXTAREA' }),
    of({ role: 'textbox' }),
    of({ isContentEditable: true }),
  ]) {
    assert.equal(
      press(' ', target),
      null,
      `o espaço foi roubado a ${target.tagName}/${target.role} — escrever um `
        + 'espaço na busca passa a pausar a música',
    );
  }
});

test('K toggles unconditionally, even on a focused button', () => {
  // The whole reason K exists: one binding that never has to guess.
  assert.deepEqual(press('k', of({ tagName: 'BUTTON' })), { kind: 'toggle' });
  assert.deepEqual(press('K', of({ role: 'slider' })), { kind: 'toggle' });
});

test('typing in a text field never triggers a shortcut', () => {
  // "milk" would otherwise mute; "jazz" would seek backwards.
  for (const target of [
    of({ tagName: 'INPUT' }),
    of({ tagName: 'TEXTAREA' }),
    of({ isContentEditable: true }),
    of({ role: 'textbox' }),
    of({ role: 'combobox' }),
  ]) {
    // ⚠️ `f` ENTRA AQUI PORQUE É A LETRA MAIS PERIGOSA DA LISTA: as duas
    // buscas mais prováveis deste app começam por ela — "forró", "funk" — e
    // sem esta guarda a primeira tecla de cada uma expandia o vídeo.
    for (const key of ['k', 'm', 'j', 'l', '/', ' ', 'n', 'f']) {
      assert.equal(press(key, target), null, `${key} fired while typing`);
    }
  }
});

test('F expande o vídeo — a única convenção que a pesquisa confirmou', () => {
  // YouTube e VLC, documentação própria dos dois. Para esconder A LETRA ou A
  // FILA não há padrão nenhum (o VLC usa `Ctrl+L`/`Ctrl+H`, que num browser
  // são a barra de endereços e o histórico), então essas duas ficam sem tecla
  // em vez de inventar uma terceira convenção.
  assert.deepEqual(press('f'), { kind: 'expand' });
  assert.deepEqual(press('F'), { kind: 'expand' });
});

test('Escape still works while typing — it is the way out', () => {
  assert.deepEqual(press('Escape', of({ tagName: 'INPUT' })), { kind: 'dismiss' });
});

test('a modifier key means the shortcut is the browser or the OS', () => {
  // Ctrl+L is the address bar; Cmd+M minimises. Stealing those is hostile.
  for (const key of ['k', 'l', 'm', ' ', 'f']) {
    assert.equal(press(key, BODY, { hasModifier: true }), null, key);
  }
});

test('an open dialog owns the keyboard, except Escape', () => {
  const inDialog = of({ inDialog: true });
  assert.equal(press('k', inDialog), null);
  assert.equal(press(' ', inDialog), null);
  assert.deepEqual(press('Escape', inDialog), { kind: 'dismiss' });
});

test('seek and volume follow the YouTube family, not Spotify', () => {
  // Spotify binds bare Up/Down to prev/next — an outlier that collides with
  // volume, which every other player puts there. Deliberately not copied.
  assert.deepEqual(press('j'), { kind: 'seek', deltaSeconds: -10 });
  assert.deepEqual(press('l'), { kind: 'seek', deltaSeconds: 10 });
  assert.deepEqual(press('ArrowLeft'), { kind: 'seek', deltaSeconds: -5 });
  assert.deepEqual(press('ArrowRight'), { kind: 'seek', deltaSeconds: 5 });
  assert.deepEqual(press('ArrowUp'), { kind: 'volume', delta: 0.05 });
  assert.deepEqual(press('ArrowDown'), { kind: 'volume', delta: -0.05 });
});

test('next/previous require Shift', () => {
  // Bare n/p are ordinary letters a user may want for type-ahead.
  assert.equal(press('n'), null);
  assert.deepEqual(press('n', BODY, { shiftKey: true }), { kind: 'next' });
  assert.equal(press('p'), null);
  assert.deepEqual(press('p', BODY, { shiftKey: true }), { kind: 'previous' });
});

test('arrows move FOCUS on a remote, they do not seek', () => {
  // A D-pad has only four keys. If Left/Right seek while something plays, the
  // television becomes unnavigable — the single worst outcome here.
  const arrows = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
  for (const key of arrows) {
    const e = { key, shiftKey: false, hasModifier: false, target: BODY };
    assert.notEqual(shortcutForMode(e, 'keyboard'), null, `${key} should act on a keyboard`);
    assert.equal(shortcutForMode(e, 'remote'), null, `${key} must stay focus movement on a remote`);
  }
});

test('non-arrow shortcuts still work on a remote', () => {
  // A remote with a play/pause button, or a paired keyboard, must keep these.
  const e = { key: 'k', shiftKey: false, hasModifier: false, target: BODY };
  assert.deepEqual(shortcutForMode(e, 'remote'), { kind: 'toggle' });
});
