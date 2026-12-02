/**
 * Persisted transport preferences.
 *
 * Ported from `hearqa-website/src/features/home/player/playerPrefs.ts`. The
 * old music app reset volume to 80 on every launch and had no persisted
 * repeat/shuffle at all.
 *
 * Namespaced to this app: music.hearqa.com is a separate origin anyway, but a
 * distinct key means a future shared-domain move can't collide with the
 * website player's own prefs.
 */

export type RepeatMode = 'off' | 'all' | 'one';

export interface PlayerPrefs {
  /** 0..1. */
  volume: number;
  muted: boolean;
  rate: number;
  repeatMode: RepeatMode;
  shuffle: boolean;
  /**
   * A coluna da letra e a da fila estão visíveis?
   *
   * ⚠️ GUARDADAS DE PROPÓSITO, e a decisão é nossa: a pesquisa não achou **um
   * único fornecedor** que documente se o estado dos painéis sobrevive à
   * sessão. Quem esconde a letra não a quer de volta na faixa seguinte — é a
   * mesma lógica do `volume` e do `repeatMode`, que já vivem aqui.
   *
   * O modo EXPANDIDO não está aqui, e também de propósito: é um modo de
   * momento, e abrir o app em tela expandida sem perceber porquê é pior que
   * repetir um clique (`decisoes-medidas §4.86`).
   */
  lyricsVisible: boolean;
  queueVisible: boolean;
}

const KEY = 'hearqa-music-prefs-v1';

const DEFAULTS: PlayerPrefs = {
  volume: 1,
  muted: false,
  rate: 1,
  repeatMode: 'off',
  shuffle: false,
  // Ambos à vista por omissão: é o layout de três colunas que o fundador
  // pediu, e esconder é a excepção que ele escolhe.
  lyricsVisible: true,
  queueVisible: true,
};

export function readPlayerPrefs(): PlayerPrefs {
  if (typeof window === 'undefined') return { ...DEFAULTS };
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<PlayerPrefs>;
    return {
      volume: clamp01(typeof parsed.volume === 'number' ? parsed.volume : DEFAULTS.volume),
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULTS.muted,
      rate: clampRate(typeof parsed.rate === 'number' ? parsed.rate : DEFAULTS.rate),
      repeatMode:
        parsed.repeatMode === 'all' || parsed.repeatMode === 'one'
          ? parsed.repeatMode
          : DEFAULTS.repeatMode,
      shuffle: typeof parsed.shuffle === 'boolean' ? parsed.shuffle : DEFAULTS.shuffle,
      // ⚠️ UMA GRAVAÇÃO ANTIGA NÃO TRAZ ESTES CAMPOS, e a falta deles tem de
      // ler como "à vista" — o contrário esconderia os painéis de toda a gente
      // que já usou o app, sem nenhuma acção da parte dela.
      lyricsVisible:
        typeof parsed.lyricsVisible === 'boolean' ? parsed.lyricsVisible : DEFAULTS.lyricsVisible,
      queueVisible:
        typeof parsed.queueVisible === 'boolean' ? parsed.queueVisible : DEFAULTS.queueVisible,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function writePlayerPrefs(patch: Partial<PlayerPrefs>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...readPlayerPrefs(), ...patch }));
  } catch {
    /* private mode / quota — non-fatal */
  }
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function clampRate(n: number): number {
  return Math.max(0.25, Math.min(4, n));
}
