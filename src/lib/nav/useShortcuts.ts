'use client';

/**
 * The one keyboard listener. Decisions live in `shortcuts.ts`; this performs
 * them and does the DOM inspection that module deliberately avoids.
 *
 * ONE LISTENER, NOT ONE PER SCREEN. A handler per component means the bindings
 * differ by where you happen to be, and two screens can both claim a key.
 */

import { useEffect } from 'react';
import { controls, getSnapshot, seek, setMuted, setVolume } from '../../player/musicPlayerSingleton';
import { getInputMode } from './inputMode';
import { shortcutForMode, type TargetInfo } from './shortcuts';

/**
 * Tem este elemento foco VISÍVEL de teclado?
 *
 * Separado para o `try` não ficar no meio de `describe`, e porque o lado
 * seguro de falhar é documentado: `false` devolve o espaço ao atalho.
 */
function temFocoDeTeclado(el: HTMLElement): boolean {
  try {
    return el.matches(':focus-visible');
  } catch {
    return false;
  }
}

/** Read what `shortcuts.ts` needs to decide, without it touching the DOM. */
function describe(target: EventTarget | null): TargetInfo {
  const el = target instanceof HTMLElement ? target : null;
  if (!el) {
    return {
      tagName: '',
      isContentEditable: false,
      role: null,
      inDialog: false,
      focusVisible: false,
    };
  }
  // The nearest interactive ancestor, not just the element itself: a click
  // target is often a <span> inside the real button.
  const interactive = el.closest(
    '[role="button"],[role="checkbox"],[role="switch"],[role="menuitem"],' +
      '[role="tab"],[role="option"],[role="slider"],[role="radio"],' +
      '[role="textbox"],[role="combobox"]',
  );
  return {
    tagName: el.tagName,
    isContentEditable: el.isContentEditable,
    role: interactive?.getAttribute('role') ?? null,
    inDialog: Boolean(el.closest('dialog[open],[role="dialog"]')),
    // ⚠️ `:focus-visible` É A LEITURA, e tem de ser feita no ELEMENTO FOCADO,
    // não no alvo do evento — num keydown os dois coincidem, mas depender
    // disso é depender de uma coincidência. `matches` atira em motores que
    // não conheçam o selector, e um falso `false` aqui só torna o atalho MAIS
    // disponível, que é o lado seguro para falhar.
    focusVisible: temFocoDeTeclado(el),
  };
}

export interface ShortcutHandlers {
  onFocusSearch?: () => void;
  onDismiss?: () => void;
  onHelp?: () => void;
  /**
   * Expandir o vídeo (`f`) — só o player maximizado o fornece.
   *
   * Opcional como os outros: quem não está no player não tem nada a expandir,
   * e `f` ali é apenas uma letra.
   */
  onExpand?: () => void;
}

export function useShortcuts(handlers: ShortcutHandlers = {}): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const action = shortcutForMode(
        {
          key: e.key,
          shiftKey: e.shiftKey,
          hasModifier: e.ctrlKey || e.metaKey || e.altKey,
          target: describe(e.target),
        },
        getInputMode(),
      );
      if (!action) return;

      // `preventDefault` ONLY once we have decided to act. Calling it before
      // the decision is exactly how a greedy Space handler breaks every button
      // in the app.
      e.preventDefault();

      const state = getSnapshot();
      switch (action.kind) {
        case 'toggle':
          if (state.playing) controls.pause();
          else controls.play();
          break;
        case 'seek':
          seek(Math.max(0, state.positionSeconds + action.deltaSeconds));
          break;
        case 'volume':
          setVolume(Math.min(1, Math.max(0, state.volume + action.delta)));
          break;
        case 'mute':
          setMuted(!state.muted);
          break;
        case 'next':
          controls.next();
          break;
        case 'previous':
          controls.previous();
          break;
        case 'focusSearch':
          handlers.onFocusSearch?.();
          break;
        case 'dismiss':
          handlers.onDismiss?.();
          break;
        case 'expand':
          handlers.onExpand?.();
          break;
        case 'help':
          handlers.onHelp?.();
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlers]);
}
