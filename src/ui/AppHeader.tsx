import { useEffect, useRef, type ReactNode } from 'react';
import { Logo } from './Logo';
import { useT } from '../lib/useT';
import { border, surface } from './tokens';

/**
 * The top bar: identity on the left, voice on the right.
 *
 * WHY THIS EXISTS. Measured on the live app: there was **no header element at
 * all** and **no mic button anywhere**, at any width. The app's own voice
 * search was reachable only from inside the Search screen, so "talk to it" was
 * not an available action from the place a person actually looks — the top of
 * the screen.
 *
 * PRESENT AT EVERY WIDTH, unlike `SideNav`. The founder's phrasing was that
 * the app should listen "like alexa", and a control that only exists on
 * tablets would make voice a tablet feature. Phones get the same header, just
 * without the nav rail beside it.
 *
 * Publishes its height for the same measured-not-guessed reason `TabBar`
 * publishes its own: scroll containers need to clear it, and this app has
 * already shipped one bug from hardcoding another element's geometry.
 */
export function AppHeader({ children }: { children?: ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    const root = document.documentElement;
    if (!el) return;
    const publish = () => {
      root.style.setProperty(
        '--music-header-h',
        `${Math.ceil(el.getBoundingClientRect().height)}px`,
      );
    };
    publish();
    if (typeof ResizeObserver === 'undefined') return; // older WebViews
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--music-header-h');
    };
  }, []);

  return (
    <header
      ref={ref}
      className={`sticky top-0 z-40 flex items-center gap-3 border-b ${border.subtle} ${surface.glass} px-4 py-2 pt-[max(0.5rem,var(--safe-top))]`}
    >
      {/* The app had a logo and never showed it — only the launcher icon
          used it. A running app that never displays its own mark reads as
          unfinished. */}
      <Logo size={22} className="shrink-0" />
      <span className="truncate text-sm font-semibold text-zinc-100">{t('app.name')}</span>
      {/* `gap-3`, not `gap-2`. There are two 44px targets here now — search
          and the mic — and 8px between them on a phone is a mis-tap. 12px is
          the smallest gap that reliably separates two adjacent round buttons
          under a thumb. */}
      <span className="ml-auto flex items-center gap-3">{children}</span>
    </header>
  );
}
