import { Library, ListMusic, Settings } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { diag } from '../lib/diag';
import { useT } from '../lib/useT';
import type { Tab } from '../lib/nav/routes';
import { accent, border, focusRing, surface } from './tokens';

// RE-EXPORTED, NOT REDECLARED. This was its own union, so it and
// `routes.ts`'s could drift into disagreeing about what a destination is —
// and every route derivation in `App.tsx` reads one while every nav reads the
// other.
export type { Tab } from '../lib/nav/routes';

/**
 * THE nav items. Exported so `SideNav` renders the same list — a second array
 * is exactly the drift this repo keeps getting bitten by, and a tablet whose
 * sidebar is missing a destination the phone has is the worst version of it.
 */
export const TABS: Array<{ id: Tab; icon: typeof ListMusic; labelKey: string }> = [
  // THE QUEUE IS WHERE THE APP OPENS. Search moved to the header beside the
  // mic, because searching and speaking are the same intent and were 500px
  // apart in different chrome; and Home left with the engine — it rendered
  // `fetchStations`, our own catalogue of scenes, which no longer exists. The
  // queue is the one screen that always has something true on it.
  { id: 'queue', icon: ListMusic, labelKey: 'player.queue' },
  { id: 'library', icon: Library, labelKey: 'nav.library' },
  { id: 'settings', icon: Settings, labelKey: 'nav.settings' },
];

export function TabBar({ active, onChange }: { active: Tab; onChange: (tab: Tab) => void }) {
  const t = useT();
  const navRef = useRef<HTMLElement>(null);

  // PUBLISH THE REAL HEIGHT, so nothing has to guess it.
  //
  // The mini-player used to clear this bar with a hardcoded `bottom-16` (64px)
  // plus `md:bottom-0`. Both were wrong:
  //
  //   * 64px is a GUESS. The real height is padding + a 20px icon + a 10px
  //     label + `env(safe-area-inset-bottom)`, which is 0 on a desktop, ~34px
  //     on a notched iPhone and different again on a tablet. The guess only
  //     happened to look right on the phone it was written against.
  //   * `md:bottom-0` assumed the tab bar moves to a sidebar at ≥768px. It
  //     never does — it is `fixed bottom-0` at every width — so on EVERY
  //     tablet the mini-player dropped on top of it. Inherited from the
  //     app's first commit with no comment; a template's assumption that was
  //     never true here.
  //
  // Measuring removes both failure modes at once, and keeps working if the
  // labels wrap, the font scales, or a future tab is added. Same pattern the
  // karaoke stage uses for `--karaoke-lower-h`.
  //
  // AND IT IS WHAT MAKES THE SIDEBAR SAFE. At ≥768px this bar is `md:hidden`,
  // where `getBoundingClientRect().height` is 0 — so the variable publishes
  // `0px` and the mini-player sits flush at the bottom with no special case.
  // That is the whole reason the old `md:bottom-0` override was wrong and this
  // is right: one measured truth instead of two hardcoded guesses that have to
  // agree.
  useEffect(() => {
    const el = navRef.current;
    const root = document.documentElement;
    if (!el) return;
    const publish = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      root.style.setProperty('--music-tabbar-h', `${h}px`);
      // Diagnostic: the reported "second tab bar" is entirely about whether
      // this bar reserves the system navigation bar's height. Logs the three
      // values that decide it, so a device run answers the question directly
      // instead of by inference.
      diag('layout', 'tabbar', {
        h,
        padBottom: getComputedStyle(el).paddingBottom,
        androidInsetBottom:
          getComputedStyle(root).getPropertyValue('--android-inset-bottom').trim() || '(unset)',
        safeBottom: getComputedStyle(root).getPropertyValue('--safe-bottom').trim() || '(unset)',
        innerH: window.innerHeight,
      });
    };
    publish();
    // RE-MEASURE WHEN ANDROID PUBLISHES ITS INSETS.
    //
    // The native side sets `--android-inset-bottom` a few ms AFTER this
    // component mounts, and a ResizeObserver cannot catch it: until the
    // padding actually changes the element has not resized, so nothing fires
    // and the bar keeps its mount-time height of 0 padding. That is exactly
    // how a 48px navigation bar ended up overlapping the tab bar.
    window.addEventListener('hearqa:insets', publish);
    if (typeof ResizeObserver === 'undefined') return () => window.removeEventListener('hearqa:insets', publish); // older WebViews
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      window.removeEventListener('hearqa:insets', publish);
      ro.disconnect();
      root.style.removeProperty('--music-tabbar-h');
    };
  }, []);

  return (
    <nav
      ref={navRef}
      aria-label={t('app.name')}
      // OPAQUE, and pure black under the system bar.
      //
      // Three treatments were tried on this strip and the first two both read
      // as ONE tall bar holding our four tabs AND the system's ||| o <
      // icons — the "second tab bar" complaint — because they were the same
      // dark tone as the bar above them:
      //   * `surface.glass`  — the frosted panel simply continued downward.
      //   * `bg-zinc-950`    — the app background, near-identical to the glass.
      // Making it TRANSPARENT was worse still: content scrolled through the
      // strip, so album cards appeared BEHIND the system icons.
      //
      // `bg-black` is the answer: opaque, so nothing scrolls through, and
      // visibly darker than the zinc-900 glass above it, so the app's bar
      // plainly ends where the phone's begins.
      className={`fixed inset-x-0 bottom-0 z-50 md:hidden bg-black pb-[var(--safe-bottom)]`}
    >
      {/* The bar the user actually sees: glass + top border, sized to the
          buttons only, so the reserved strip below it stays transparent. */}
      <span className={`flex border-t ${border.subtle} ${surface.glass}`}>
      {TABS.map(({ id, icon: Icon, labelKey }) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          aria-current={active === id ? 'page' : undefined}
          className={`flex flex-1 flex-col items-center gap-0.5 py-2 ${focusRing}`}
        >
          <Icon size={20} className={active === id ? accent.text : 'text-zinc-500'} />
          <span className={`text-[10px] ${active === id ? accent.text : 'text-zinc-500'}`}>
            {t(labelKey)}
          </span>
        </button>
      ))}
      </span>
    </nav>
  );
}
