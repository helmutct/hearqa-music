import { useEffect, useState } from 'react';

import { layoutFor, type PlayerLayout } from './playerLayout';

/**
 * The current player layout, recomputed on resize.
 *
 * SEPARATE FILE FROM `playerLayout.ts` ON PURPOSE. That module is pure so the
 * test runner (`node --test`, no DOM harness) can import it directly; adding a
 * React import there would make the rules untestable in the same breath as
 * making them authoritative.
 *
 * WHY A JS SUBSCRIPTION AND NOT TAILWIND BREAKPOINTS. Visibility used to be
 * expressed as `lg:block` beside a conditional `hidden` — equal specificity, so
 * whichever Tailwind emitted later won, and it was `lg:block`. The toggle was
 * dead at >=1024px and nothing failed. Deciding in JS also lets the hidden
 * column actually UNMOUNT: `display:none` still mounts, which is why every
 * phone track was fetching its lyrics and sync offset twice.
 *
 * Resize, not `matchMedia`, because there are three layouts and two stops — a
 * single query would need pairing up with a second one that could disagree
 * with it, which is the class of bug this module exists to end.
 */
export function usePlayerLayout(): PlayerLayout {
  const [layout, setLayout] = useState<PlayerLayout>(() =>
    // SSR and the pre-hydration render have no window. `medium` is the safe
    // middle: it shows one panel rather than assuming a phone (which would drop
    // the columns) or a desktop (which would render three on a 390px screen).
    typeof window === 'undefined' ? 'medium' : layoutFor(window.innerWidth),
  );

  useEffect(() => {
    const read = () => setLayout(layoutFor(window.innerWidth));
    read(); // the first client render may have guessed; correct it immediately
    window.addEventListener('resize', read);
    // Rotating a phone fires `resize` on every browser we target, but an
    // Android WebView can report the pre-rotation width for a frame, so the
    // orientation event is a second, cheap chance to be right.
    window.addEventListener('orientationchange', read);
    return () => {
      window.removeEventListener('resize', read);
      window.removeEventListener('orientationchange', read);
    };
  }, []);

  return layout;
}


/**
 * O tamanho da janela, para as decisões que precisam da ALTURA.
 *
 * `usePlayerLayout` responde "quantas colunas cabem", uma pergunta de largura.
 * A tela cheia por rotação é uma pergunta de FORMA — largura contra altura —
 * e por isso precisa dos dois números, não do rótulo.
 *
 * Mesmos ouvintes: `resize` cobre tudo, e `orientationchange` é uma segunda
 * chance barata de estar certo no instante em que o aparelho gira.
 */
export function useViewport(): { width: number; height: number } {
  const [size, setSize] = useState(() =>
    typeof window === 'undefined'
      ? { width: 1024, height: 768 }
      : { width: window.innerWidth, height: window.innerHeight },
  );
  useEffect(() => {
    const read = () =>
      setSize({ width: window.innerWidth, height: window.innerHeight });
    read();
    window.addEventListener('resize', read);
    window.addEventListener('orientationchange', read);
    return () => {
      window.removeEventListener('resize', read);
      window.removeEventListener('orientationchange', read);
    };
  }, []);
  return size;
}
