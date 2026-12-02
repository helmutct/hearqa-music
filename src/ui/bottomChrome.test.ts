/**
 * The bottom of the screen is shared, and nobody may guess its size.
 *
 * WHAT WENT WRONG
 * ===============
 * Three separate hardcoded numbers described one layout:
 *
 *   TabBar          `fixed bottom-0`, height = padding + icon + label +
 *                   env(safe-area-inset-bottom)  — i.e. NOT a constant
 *   NowPlayingBar   `bottom-16` (64px) — a GUESS at the above
 *                   `md:bottom-0`      — assumed a sidebar that never existed
 *   7 screens       `pb-40` (160px)    — a guess at tab bar + mini-player
 *
 * The `md:` override is the one that shipped a visible bug: the tab bar is
 * `fixed bottom-0` at EVERY width, so from 768px up — every tablet — the
 * mini-player dropped on top of it. Phones were fine, which is why it
 * survived; the app was only ever looked at on a phone.
 *
 * `pb-40` was wrong in both directions: 160px of dead space above the tab bar
 * when nothing was playing, and a coincidence when something was.
 *
 * THE FIX IS MEASUREMENT, NOT A BETTER NUMBER
 * ===========================================
 * Each component publishes its own height via ResizeObserver
 * (`--music-tabbar-h`, `--music-miniplayer-h`, the latter 0 when hidden) and
 * `--music-bottom-clearance` composes them in `global.css`. That keeps working
 * when the safe-area inset changes, when text scales, when a label wraps, or
 * when a tab is added — none of which a constant survives.
 *
 * These tests read the SOURCE, because the failure is a class name and a
 * jsdom-free runner cannot lay anything out. The geometry itself is asserted
 * by the device harness, which measures real bounding boxes at tablet size.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const raw = (p: string) => readFileSync(join(here, '..', p), 'utf8');

/**
 * Source with comments stripped.
 *
 * These tests assert the ABSENCE of class names, and the comments explaining
 * why those class names were removed necessarily quote them — so a naive
 * `includes()` matches its own documentation and the test fails on a correct
 * file. Stripping comments first is what makes "must not appear" mean "must
 * not appear IN THE CODE". Same reasoning as
 * `hearqa-karaoke/scripts/check-platform.mjs`, which strips comments before
 * grepping for the same reason.
 */
const src = (p: string) =>
  raw(p)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

test('the mini-player does not hardcode the tab bar height', () => {
  const s = src('ui/NowPlayingBar.tsx');
  assert.ok(
    !/\bbottom-16\b/.test(s),
    'bottom-16 is a 64px guess at a height that varies with the safe-area inset',
  );
  assert.ok(
    s.includes('--music-tabbar-h'),
    'the mini-player must sit on the tab bar’s MEASURED height',
  );
});

test('nothing GUESSES another element’s geometry at a breakpoint', () => {
  // RESTATED, not relaxed. This test used to forbid `md:bottom-*` outright,
  // on the grounds that it "assumes a sidebar layout this app does not have".
  // A sidebar now exists (`SideNav`), so that justification is gone — but the
  // invariant underneath it is the real one and survives unchanged:
  //
  //   nothing may hardcode a guess at where another element ends.
  //
  // A VERTICAL offset is still forbidden, because the tab bar's height is the
  // thing that varies (safe-area inset, font scale, wrapped labels) and it is
  // published as `--music-tabbar-h` precisely so nobody has to guess it. When
  // `TabBar` is `md:hidden` its measured height is 0, so the SAME expression
  // is already correct at every width — an `md:bottom-*` override could only
  // ever disagree with the measurement.
  const s = src('ui/NowPlayingBar.tsx');
  assert.ok(
    !/\bmd:bottom-/.test(s),
    'md:bottom-* re-creates the tablet overlap: --music-tabbar-h already ' +
      'measures 0 when the bar is hidden, so an override can only be wrong',
  );
  // A HORIZONTAL offset is required, and is a different thing: the rail's
  // width is likewise measured (`--music-sidenav-w`), and without clearing it
  // the mini-player slides underneath the nav on every tablet.
  assert.ok(
    s.includes('--music-sidenav-w'),
    'the mini-player must clear the nav rail using its MEASURED width',
  );
});

test('the tab bar yields to the rail, and says so by measuring zero', () => {
  const s = src('ui/TabBar.tsx');
  assert.ok(
    /md:hidden/.test(s),
    'the bottom bar must hide where SideNav takes over, or a tablet shows both',
  );
  // No separate "publish 0" branch is needed or wanted: a display:none element
  // has a zero bounding box, so the existing ResizeObserver publishes 0px on
  // its own. Asserting the measurement (not a hardcoded zero) is what keeps
  // the two nav surfaces from ever disagreeing.
  assert.ok(
    s.includes('getBoundingClientRect'),
    'the height must be MEASURED, which is what makes the hidden case 0px free',
  );
});

test('the nav rail publishes its width, and only exists above the breakpoint', () => {
  const s = src('ui/SideNav.tsx');
  assert.ok(s.includes('--music-sidenav-w'), 'SideNav must publish its width');
  assert.ok(
    /hidden[^"'`]*md:flex/.test(s),
    'SideNav must be hidden below md, or a phone gets two navigations',
  );
});

test('there is ONE list of nav destinations', () => {
  // A second array is how a tablet ends up missing a tab the phone has, and
  // the failure is silent. `SideNav` imports `TABS` from `TabBar`.
  const nav = src('ui/SideNav.tsx');
  assert.ok(
    /import\s*\{[^}]*TABS[^}]*\}\s*from\s*'\.\/TabBar'/.test(nav),
    'SideNav must import TABS from TabBar rather than declaring its own',
  );
  assert.ok(
    !/const\s+TABS\s*[:=]/.test(nav),
    'SideNav must not declare its own TABS — that is the drift this prevents',
  );
});

test('both bottom components publish their real height', () => {
  assert.ok(
    src('ui/TabBar.tsx').includes('--music-tabbar-h'),
    'TabBar must publish its height; it is the one that knows it',
  );
  const bar = src('ui/NowPlayingBar.tsx');
  assert.ok(bar.includes('--music-miniplayer-h'));
  assert.ok(
    /--music-miniplayer-h['"],\s*['"]0px/.test(bar),
    'the mini-player must publish ZERO when hidden, or screens reserve space ' +
      'for a bar that is not on screen',
  );
});

test('no screen hardcodes its bottom clearance', () => {
  const screens = [
    'screens/SearchScreen.tsx',
    'screens/LibraryScreen.tsx',
    'screens/SettingsScreen.tsx',
    'screens/QueueScreen.tsx',
    'screens/PlaylistScreen.tsx',
    // NOT `NowPlayingScreen`: it is the MAXIMIZED player and renders neither
    // the tab bar nor the mini-player, so it must NOT reserve their height.
    // Covered by its own test below instead.
  ];
  for (const f of screens) {
    const s = src(f);
    assert.ok(
      !/\bpb-(16|20|24|32|40|48)\b/.test(s),
      `${f} hardcodes a bottom pad; use pb-[var(--music-bottom-clearance)]`,
    );
  }
});

test('the clearance variable is defined with safe fallbacks', () => {
  const css = raw('global.css');
  assert.ok(css.includes('--music-bottom-clearance'));
  // A browser without ResizeObserver must degrade to the OLD phone rendering,
  // never to zero — a zero clearance hides the last row behind the tab bar.
  assert.ok(
    /--music-tabbar-h,\s*64px/.test(css) && /--music-miniplayer-h,\s*72px/.test(css),
    'both custom properties need a non-zero fallback',
  );
});

test('the PWA is not locked to portrait', () => {
  // A tablet is held landscape as often as portrait, and this is the only app
  // in the monorepo that locked it — karaoke and tv omit the key, the website
  // uses "any". It came from a template in the first commit, not a decision.
  const manifest = JSON.parse(raw('../public-web/manifest.json'));
  assert.notEqual(
    manifest.orientation,
    'portrait',
    'orientation:portrait stops an installed tablet PWA from rotating',
  );
});

/**
 * THE MINIMIZED PLAYER MUST NOT RENDER OVER THE MAXIMIZED ONE.
 *
 * Reported by the founder: "when i play a song, two player appears". Both were
 * real. `App.tsx` rendered `<NowPlayingScreen>` AND `<NowPlayingBar>` in the
 * `expanded` branch, so the full-screen player had a second artwork, title,
 * scrubber and transport stack floating on top of it.
 *
 * Stacking did not save it: the bar is `fixed z-40` anchored to
 * `bottom: var(--music-tabbar-h)`, and the expanded branch renders no
 * `TabBar` — so that variable kept whatever the collapsed layout last
 * published and the duplicate landed mid-screen.
 *
 * Asserted on the source for the reason given at the top of this file, and
 * because this is precisely the class of defect the `.ts`-only test glob
 * cannot see: there are no `.tsx` tests in this app at all.
 */
test('the mini-player renders only in the collapsed shell', () => {
  const src = readFileSync(join(here, '..', 'App.tsx'), 'utf8');

  // The expanded branch: from `if (expanded) {` to the end of its return.
  //
  // ⚠️ O ANCORAGEM INCLUI A CHAVE, e isso é um conserto: `if (expanded)` sem
  // ela deixou de ser único quando o atalho `f` ganhou um
  // `if (expanded) setVideoExpandido(...)` ANTES do render. O teste passou a
  // cortar a fatia a partir do atalho, não do ramo, e falhava dizendo que o
  // player tinha desaparecido — um vermelho sobre uma mudança correta.
  const start = src.indexOf('if (expanded) {');
  assert.ok(start > -1, 'App.tsx no longer has an `expanded` branch — update this test');
  const branch = src.slice(start, src.indexOf('return (', src.indexOf('}', start)));

  assert.ok(
    !/<NowPlayingBar\b/.test(branch),
    'NowPlayingBar is rendered inside the expanded branch — that is the ' +
      'minimized player drawn on top of the maximized one (two players)',
  );
  assert.ok(
    /<NowPlayingScreen\b/.test(branch),
    'the expanded branch must still render the full player',
  );
  // And it must still exist in the collapsed shell, or the mini-player is gone.
  assert.ok(
    /<NowPlayingBar\b/.test(src.slice(src.indexOf('return (', start + branch.length))),
    'NowPlayingBar vanished from the collapsed shell',
  );
});


test('FECHAR O PLAYER DESEXPANDE O VÍDEO — por efeito, não por três chamadas', () => {
  // ⚠️ O DEFEITO QUE ISTO PRENDE: `videoExpandido` é um modo de MOMENTO e
  // deliberadamente NÃO vai para `playerPrefs` — abrir o app em tela expandida
  // sem perceber porquê é pior que repetir um clique
  // (`decisoes-medidas §4.86`). Mas há TRÊS saídas do player — o ⌄ do
  // cabeçalho, o swipe para baixo, e o Back do navegador (que passa por
  // `setExpanded(r.kind === 'player')`) — e nenhuma delas limpava o estado, o
  // que fazia reabrir o player cair direto em expandido.
  //
  // ⚠️ E A FORMA IMPORTA MAIS QUE O FACTO: resetar nos três sítios é a lista
  // que se edita à mão, e a QUARTA saída esquece. Amarrado a um efeito sobre
  // `expanded`, nenhuma saída pode falhar — é o mesmo motivo por que
  // `goToTab` existe neste ficheiro.
  const s = src('App.tsx').replace(/\s+/g, ' ');
  assert.match(
    s,
    /useEffect\(\(\) => \{ if \(!expanded\) setVideoExpandido\(false\); \}, \[expanded\]\)/,
    'o reset do vídeo expandido deixou de estar amarrado ao `expanded` — se ' +
      'voltou a ser uma chamada por saída, a próxima saída esquece e reabrir ' +
      'o player cai em tela expandida sem ninguém a pedir',
  );
});

test('⚠️ O `Esc` FECHA UMA CAMADA: o expandido antes do player', () => {
  // Sem este ramo o `Esc` saltava direto para o player minimizado, deixando a
  // pessoa sem forma de sair do modo expandido a não ser perdendo o player
  // inteiro — e é a MESMA regra que `escapeTopmost.ts` documenta, aqui no
  // nível em que as duas camadas são irmãs e não aninhadas.
  const s = src('App.tsx').replace(/\s+/g, ' ');
  assert.match(
    s,
    /onDismiss: \(\) => \{ if \(videoExpandido\) setVideoExpandido\(false\); else setExpanded\(false\); \}/,
    'o `Esc` voltou a fechar o player direto, ignorando o vídeo expandido por ' +
      'cima — duas camadas fechadas num toque',
  );
});

test('the maximized player does not reserve room for chrome it never renders', () => {
  // MEASURED BUG. `NowPlayingScreen` used `pb-[var(--music-bottom-clearance)]`,
  // which resolves to `64px (tab bar) + 85px (mini-player) + 1.5rem` = 173px.
  // This screen renders NEITHER of those — `App.tsx`'s `expanded` branch is the
  // maximized player and deliberately omits both — so on a 749px-tall viewport
  // it left a 173px dead strip under the transport controls.
  //
  // The founder saw it as "there is an empty space in the bottom of the page".
  const s = src('screens/NowPlayingScreen.tsx');
  assert.ok(
    !s.includes('--music-bottom-clearance'),
    'the full-screen player must not pad for a tab bar and mini-player it does not render',
  );
  // It still needs SOME bottom padding — the controls must clear a phone's
  // home indicator — so this is not "remove the padding", it is "pad for what
  // is actually there".
  // `--safe-bottom`, not the raw `env()`. Chromium fills
  // `env(safe-area-inset-*)` from a display cutout ONLY — never from the
  // navigation bar — so on an Android phone with 3-button navigation the raw
  // form reserved nothing and the transport controls sat under the system bar
  // (seen on a Galaxy S23 FE). The token is `max(env(...), the real inset
  // published by MainActivity)`, so it still satisfies the intent here: pad
  // for what is actually there.
  // `--safe-bottom-floored`, which IS `max(1.5rem, --safe-bottom)`. The floor
  // moved into the CSS because `pb-[max(1.5rem,var(--safe-bottom))]` nests a
  // comma inside `max()` inside brackets and Tailwind emitted NOTHING for it —
  // the class silently did not exist, so the transport controls kept
  // overlapping the navigation bar even though the source looked right.
  assert.ok(
    s.includes('--safe-bottom-floored'),
    'the player still needs real bottom padding, safe-area aware',
  );
});
