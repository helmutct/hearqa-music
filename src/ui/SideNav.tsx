import { useEffect, useRef } from 'react';
import { useT } from '../lib/useT';
import { accent, border, focusRing, surface } from './tokens';
import { TABS, type Tab } from './TabBar';

/**
 * Navigation for tablets and desktops.
 *
 * WHY THIS EXISTS. Measured on the live app at a 1146px viewport: no header,
 * no search, and four tab buttons **285px wide each** — a phone bar stretched
 * across a tablet, with the labels marooned in the middle of enormous dead
 * targets. The content ran edge to edge at 1141px. It was not broken, it was
 * a big phone, and the primary device for this app is a tablet.
 *
 * A left rail is what every music app converges on at this width for a
 * concrete reason: horizontal space is abundant and vertical space is what
 * the content needs, so navigation costs nothing on the side and costs a row
 * of songs at the bottom.
 *
 * ONE SOURCE OF TRUTH. `TABS` is imported from `TabBar` rather than
 * redeclared. A second array would drift the first time a destination is
 * added, and the failure — a tablet missing a tab the phone has — is silent.
 *
 * PUBLISHES ITS OWN WIDTH, for the same reason `TabBar` publishes its height:
 * the mini-player has to clear it, and a hardcoded guess is what caused the
 * bug this app already fixed once. `0px` when hidden falls out for free,
 * because `getBoundingClientRect()` on a `display:none` element is 0.
 */
export function SideNav({ active, onChange }: { active: Tab; onChange: (tab: Tab) => void }) {
  const t = useT();
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = navRef.current;
    const root = document.documentElement;
    if (!el) return;
    const publish = () => {
      root.style.setProperty(
        '--music-sidenav-w',
        `${Math.ceil(el.getBoundingClientRect().width)}px`,
      );
    };
    publish();
    if (typeof ResizeObserver === 'undefined') return; // older WebViews
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    // Width changes at the breakpoint, which a ResizeObserver on the element
    // itself does catch — but only once the element has laid out. A resize
    // listener makes the transition immediate rather than one frame late.
    window.addEventListener('resize', publish);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', publish);
      root.style.removeProperty('--music-sidenav-w');
    };
  }, []);

  // ⚠️ COMEÇA ABAIXO DO CABEÇALHO, não no topo do ecrã.
  //
  // Era `inset-y-0`, e com isso a barra cobria o lado esquerdo de y=0 até ao
  // fundo — o cabeçalho tinha de ser empurrado para lá dela, e o logo ficava
  // a 224px do canto. Relatado assim: *"o logo do header do app nao fica a
  // esquerda, fica depois do menu, é estranho"*.
  //
  // ⚠️ E LÊ `--music-header-h` EM VEZ DE ADIVINHAR. `AppHeader` já a publica
  // por ResizeObserver — medido, 61px — e é a regra desta base: *"nothing may
  // hardcode a guess at where another element ends"* (`bottomChrome.test.ts`).
  // O `56px` é só o fallback que o `global.css` já usa para o mesmo valor.
  //
  // ⚠️ E `z-30`, NÃO `z-50`: o cabeçalho (`z-40`) passa a estar por cima, que
  // é o que faz dele uma barra contínua em vez de uma faixa cortada. A
  // `TabBar` continua em `z-50` — ela é do telemóvel, onde esta barra não
  // existe.
  return (
    <nav
      ref={navRef}
      aria-label={t('app.name')}
      className={`fixed bottom-0 left-0 top-[var(--music-header-h,56px)] z-30 hidden w-56 flex-col gap-1 border-r ${border.subtle} ${surface.glass} p-3 md:flex`}
    >
      {TABS.map(({ id, icon: Icon, labelKey }) => {
        const on = active === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            aria-current={on ? 'page' : undefined}
            className={`flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors ${focusRing} ${
              on ? `${accent.text} ${surface.raised}` : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Icon size={20} aria-hidden="true" />
            {t(labelKey)}
          </button>
        );
      })}
    </nav>
  );
}
