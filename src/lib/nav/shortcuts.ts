/**
 * Keyboard shortcuts — and, more importantly, when NOT to fire one.
 *
 * THE BINDINGS
 * ============
 * There is no single standard; there are two rival conventions. Spotify binds
 * bare ArrowUp/ArrowDown to previous/next track and Left/Right to library
 * actions — an outlier that collides with volume, which every other player
 * puts on Up/Down. This follows the YouTube family (YouTube, YouTube Music,
 * and broadly SoundCloud/Deezer), which is the closest thing to a norm:
 *
 *   Space / K  play-pause      J / L  seek -10s / +10s
 *   Left/Right seek -5s / +5s  Up/Dn  volume +/-5%
 *   M          mute            F      expand the video (YouTube/VLC)
 *   Shift+N / Shift+P  next / previous
 *   /          focus search    ?      shortcuts help
 *   Esc        collapse the full-screen player
 *
 * THE GUARD IS THE FEATURE
 * ========================
 * The single most common bug in a music web app is a global Space handler that
 * calls `preventDefault()`. Per the HTML spec a focused `<button>` is activated
 * by Space on KEYUP — so a greedy handler means the user tabs to "Shuffle",
 * presses Space, and toggles PLAYBACK instead. The button appears dead.
 *
 * YouTube's own documentation encodes the rule: "Play/Pause when the seek bar
 * is selected. Activate a button if a button has focus." That is exactly why
 * `K` exists — an unconditional binding that never has to guess.
 *
 * WCAG 2.1.4 (Level A) additionally requires single-character shortcuts to be
 * disableable, remappable, or active only on focus — otherwise typing "milk"
 * into search mutes the audio. `isTypingContext` is how that is satisfied here.
 *
 * Pure: the whole decision table is testable with no DOM and no player.
 */

export type ShortcutAction =
  | { kind: 'toggle' }
  | { kind: 'seek'; deltaSeconds: number }
  | { kind: 'volume'; delta: number }
  | { kind: 'mute' }
  | { kind: 'next' }
  | { kind: 'previous' }
  | { kind: 'focusSearch' }
  | { kind: 'help' }
  | { kind: 'dismiss' }
  | { kind: 'expand' }
  | null;

/** What the event's target looks like — supplied by the caller so this stays pure. */
export interface TargetInfo {
  /** Uppercase tag name, e.g. 'BUTTON'. */
  tagName: string;
  /** Is it contenteditable? */
  isContentEditable: boolean;
  /** The nearest interactive `role`, if any (button, checkbox, slider, …). */
  role: string | null;
  /** Is the target inside an open dialog / modal? */
  inDialog: boolean;
  /**
   * Does the target have VISIBLE keyboard focus (`:focus-visible`)?
   *
   * ⚠️ ESTA É A DISTINÇÃO QUE FALTAVA, e sem ela o espaço parecia partido.
   *
   * MEDIDO no navegador: um clique de rato no ▶ deixa `BUTTON/Play` com o
   * foco. A partir daí `ownsActivationKeys` diz (correctamente) *"este botão
   * tem o seu próprio espaço"* e o atalho cede — para sempre, até alguém
   * clicar noutro sítio. O ouvinte dizia *"espaço funciona"*, o fundador
   * carregava no espaço e não acontecia nada.
   *
   * A regra que o `<button>` tem direito a defender é o espaço de quem
   * NAVEGOU até ele com o teclado. Um botão que apenas guarda o foco de um
   * clique não está a ser operado pelo teclado, e o browser já sabe a
   * diferença: `:focus-visible` é exactamente ela. Mesmo mecanismo que o
   * `PlayerGlass` usa para não se prender aberto depois de um clique.
   */
  focusVisible: boolean;
}

/** Elements whose OWN Space/Enter behaviour must never be stolen. */
const ACTIVATING_TAGS = new Set(['BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SELECT', 'SUMMARY']);
const ACTIVATING_ROLES = new Set([
  'button',
  'checkbox',
  'switch',
  'menuitem',
  'tab',
  'option',
  'slider',
  'radio',
  'textbox',
  'combobox',
]);

/** Would a keystroke here be text entry? Single-letter keys must stand down. */
export function isTypingContext(target: TargetInfo): boolean {
  if (target.isContentEditable) return true;
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return true;
  if (target.role === 'textbox' || target.role === 'combobox') return true;
  return false;
}

/** Does the target have its own Space/Enter activation we must not override? */
export function ownsActivationKeys(target: TargetInfo): boolean {
  if (ACTIVATING_TAGS.has(target.tagName)) return true;
  return target.role !== null && ACTIVATING_ROLES.has(target.role);
}

export interface KeyEventInfo {
  key: string;
  shiftKey: boolean;
  /** Any of Ctrl/Cmd/Alt — a browser or OS shortcut, never ours. */
  hasModifier: boolean;
  target: TargetInfo;
}

export function shortcutFor(e: KeyEventInfo): ShortcutAction {
  // A MODIFIED KEY IS NEVER OURS, except the Shift combinations we define.
  // Ctrl+L is the address bar; Cmd+M minimises. Stealing those is hostile.
  if (e.hasModifier) return null;

  // A MODAL OWNS THE KEYBOARD while it is open — except Escape, which is how
  // the user gets out of it.
  if (e.target.inDialog && e.key !== 'Escape') return null;

  const typing = isTypingContext(e.target);

  // Escape works everywhere, including out of a search field.
  if (e.key === 'Escape') return { kind: 'dismiss' };

  if (typing) {
    // TEXT ENTRY WINS, ALWAYS. Without this, typing "milk" mutes, "jazz" seeks
    // backwards, and the search box becomes unusable — the WCAG 2.1.4 case.
    return null;
  }

  switch (e.key) {
    case ' ':
      // THE ONE CONDITIONAL BINDING. Space must fall through to a focused
      // button, link, checkbox or slider — that is the element's own spec'd
      // behaviour, and overriding it makes every control in the app feel dead.
      //
      // ⚠️ MAS SÓ QUANDO O FOCO É DE TECLADO. Ver `focusVisible`: um botão
      // que ficou com o foco de um CLIQUE não está a ser operado pelo
      // teclado, e deixá-lo capturar o espaço é o que fazia o atalho parecer
      // morto depois de alguém carregar em ▶ com o rato.
      return ownsActivationKeys(e.target) && e.target.focusVisible
        ? null
        : { kind: 'toggle' };
    case 'k':
    case 'K':
      // Unconditional by design: this is the binding that never has to guess,
      // and the reason YouTube ships it alongside Space.
      return { kind: 'toggle' };
    case 'j':
    case 'J':
      return { kind: 'seek', deltaSeconds: -10 };
    case 'l':
    case 'L':
      return { kind: 'seek', deltaSeconds: 10 };
    case 'ArrowLeft':
      return { kind: 'seek', deltaSeconds: -5 };
    case 'ArrowRight':
      return { kind: 'seek', deltaSeconds: 5 };
    case 'ArrowUp':
      return { kind: 'volume', delta: 0.05 };
    case 'ArrowDown':
      return { kind: 'volume', delta: -0.05 };
    case 'm':
    case 'M':
      return { kind: 'mute' };
    case 'f':
    case 'F':
      // ⚠️ `f` É A ÚNICA TECLA QUE A PESQUISA CONFIRMOU para isto — YouTube e
      // VLC, documentação própria dos dois. Para esconder A LETRA ou A FILA
      // não há convenção nenhuma (o VLC usa `Ctrl+L`/`Ctrl+H`, que são o
      // oposto de padrão num browser: `Ctrl+L` é a barra de endereços), então
      // essas duas ficam SEM tecla em vez de inventar uma terceira.
      return { kind: 'expand' };
    case 'n':
    case 'N':
      // SHIFTED on purpose. Bare N/P are ordinary letters someone may want for
      // type-ahead, and Spotify's bare-arrow equivalent is the outlier binding
      // this file deliberately avoids.
      return e.shiftKey ? { kind: 'next' } : null;
    case 'p':
    case 'P':
      return e.shiftKey ? { kind: 'previous' } : null;
    case '/':
      return { kind: 'focusSearch' };
    case '?':
      return { kind: 'help' };
    default:
      return null;
  }
}

/**
 * Arrow keys are the D-pad's ONLY vocabulary.
 *
 * On a remote, Left/Right/Up/Down must move focus — not seek and not change
 * the volume — or the app becomes unnavigable the moment something is playing.
 * The caller passes the live input mode; this keeps that rule in one place
 * rather than at every call site.
 */
export function shortcutForMode(e: KeyEventInfo, mode: string): ShortcutAction {
  const action = shortcutFor(e);
  if (mode !== 'remote') return action;
  if (action?.kind === 'seek' || action?.kind === 'volume') return null;
  return action;
}
