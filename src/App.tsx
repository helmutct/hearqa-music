import { Search as SearchIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { loadLibrary } from './lib/sessionStore';
import { useT } from './lib/useT';
import { LibraryScreen } from './screens/LibraryScreen';
import { NowPlayingScreen } from './screens/NowPlayingScreen';
import { SearchScreen } from './screens/SearchScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { PlaylistScreen } from './screens/PlaylistScreen';
import { QueueScreen } from './screens/QueueScreen';
import { NowPlayingBar } from './ui/NowPlayingBar';
import { TabBar, type Tab } from './ui/TabBar';
import { SideNav } from './ui/SideNav';
import { AppHeader } from './ui/AppHeader';
import { focusRing, surface } from './ui/tokens';
import { AmbientMicButton } from './ui/AmbientMicButton';
import { useScreenWakeLock } from './lib/useScreenWakeLock';
import { useCharging } from './lib/useCharging';
import { useShortcuts } from './lib/nav/useShortcuts';
import { shouldHoldWakeLock } from './lib/wakeLockPolicy';
import { useMusicPlayer } from './player/react/useMusicPlayer';
import { navHistory } from './lib/nav/history';
import { fecharCamadaDoTopo } from './lib/nav/escapeTopmost';
import { fromPath, toPath, type Route } from './lib/nav/routes';

/**
 * App shell — routing and nothing else.
 *
 * The old `App.tsx` was 337 lines holding ELEVEN `useState` hooks (player,
 * queue, position, duration, volume, catalog, recents, …) and drilling 9–14
 * props into each child. All of that state now lives in two module singletons
 * that components subscribe to directly, so this file only decides which
 * screen is visible.
 *
 * ⚠️ NO SIGN-IN, AND NO HOME SHELVES. Both were the engine's: `HomeScreen`
 * rendered `fetchStations` (our own catalogue of scenes) and the account existed
 * because every `/v1/home/*` call spent YouTube search quota. The queue now
 * costs one search instead of four and the library lives in IndexedDB, so
 * neither has anything left to do. Search is where you start — which is what
 * the header already said by putting typing and speaking side by side.
 */
export default function App() {
  // ⚠️ THE DEEP LINK IS READ AT INITIALISATION, NOT IN AN EFFECT, and that is
  // a correctness fix rather than a style one. It used to run in an effect
  // while a SECOND effect mirrored state back to the URL — and the mirror's
  // `path` was computed on the first render, from the default tab. That was
  // harmless only while the default tab's path was `/`: Home was the default
  // AND the root. The queue is the default now, so opening `/library` pushed
  // `/` over it and landed on the queue. Measured by opening the URL; every
  // route test passed, because they test `fromPath`/`toPath`, not the order
  // two effects run in.
  const inicial = fromPath(navHistory.current());
  const [tab, setTab] = useState<Tab>(inicial.kind === 'tab' ? inicial.tab : 'queue');
  const [expanded, setExpanded] = useState(inicial.kind === 'player');
  // VÍDEO EXPANDIDO — o estado vive AQUI, e não no player, por causa da regra
  // que `useShortcuts` declara no topo: *"ONE LISTENER, NOT ONE PER SCREEN"*.
  // A tecla `f` tem de ser decidida no mesmo lugar que o `Esc`, senão as duas
  // correm em ouvintes separados e a ordem entre elas passa a ser uma corrida.
  //
  // ⚠️ NÃO VAI PARA `playerPrefs`: é um modo de momento, e abrir o app em tela
  // expandida sem perceber porquê é pior que repetir um clique
  // (`decisoes-medidas §4.86`).
  const [videoExpandido, setVideoExpandido] = useState(false);
  const t = useT();
  const [playlistId, setPlaylistId] = useState<string | null>(
    inicial.kind === 'playlist' ? inicial.id : null,
  );
  // SEARCH IS A PUSHED SCREEN, not a tab — searching and speaking are the same
  // intent, so both live in the header. `searchQuery` holds the last term so
  // reopening search shows what you last looked for.
  const [searchOpen, setSearchOpen] = useState(inicial.kind === 'search');
  // The committed search term, owned here because it is part of the ROUTE
  // (`/search?q=`) — that is what makes a search survive reload and be
  // shareable. `SearchScreen` still owns the live input it types into.
  const [searchQuery, setSearchQuery] = useState(
    inicial.kind === 'search' ? (inicial.q ?? '') : '',
  );

  // GO TO A TAB, clearing whatever was pushed over it.
  //
  // Playlist is "pushed over any tab" and mutually exclusive with a tab. Every
  // nav site used to clear it by hand, so one forgotten place left a tab tap
  // showing the previous screen. One helper owns the rule instead.
  const goToTab = useCallback((next: Tab) => {
    setPlaylistId(null);
    setSearchOpen(false);
    setTab(next);
  }, []);

  // OPEN SEARCH, from wherever. It is a pushed screen, so it clears the other
  // pushed screens the same way `goToTab` does — otherwise a playlist stays
  // mounted underneath and Back lands somewhere surprising.
  const openSearch = useCallback((q?: string) => {
    setPlaylistId(null);
    if (q !== undefined) setSearchQuery(q);
    setSearchOpen(true);
  }, []);

  // FECHAR O PLAYER DESEXPANDE O VÍDEO — e isto é um EFEITO, não três
  // chamadas.
  //
  // ⚠️ HÁ TRÊS SAÍDAS do player (o ⌄ do cabeçalho, o swipe para baixo, e o
  // Back do navegador via `setExpanded(r.kind === 'player')`), e `expandido`
  // ficava preso em qualquer uma delas: reabrir o player caía direto em tela
  // expandida, sem a pessoa ter pedido — exatamente o que a decisão de NÃO
  // guardar este estado existe para evitar (`decisoes-medidas §4.86`).
  //
  // Resetar nos três sítios é a lista que se edita à mão e que a quarta saída
  // esquece. Amarrado ao `expanded`, nenhuma saída pode falhar.
  useEffect(() => {
    if (!expanded) setVideoExpandido(false);
  }, [expanded]);

  useShortcuts({
    // ⚠️ UM `Esc` FECHA UMA CAMADA, e o vídeo expandido é a de cima. Sem este
    // ramo o `Esc` saltava direto para o player minimizado, deixando a pessoa
    // sem forma de sair do modo expandido a não ser perdendo o player inteiro.
    onDismiss: () => {
      if (videoExpandido) setVideoExpandido(false);
      else setExpanded(false);
    },
    // `f` — YouTube e VLC, a única convenção que a pesquisa confirmou. Só faz
    // algo com o player aberto; noutro ecrã `f` é apenas uma letra.
    onExpand: () => {
      if (expanded) setVideoExpandido((v) => !v);
    },
    // `/` opens the search screen. It used to call `goToTab('search')`, which
    // silently stopped meaning anything once search left the tab bar — a
    // keyboard-only path no phone test would ever catch.
    onFocusSearch: () => openSearch(),
  });

  // MEMOISED because `useAmbient` depends on it. An inline arrow here is a new
  // function every render, which would rebuild the voice callback (and its
  // in-flight request handling) on every unrelated state change.
  const routeToSearch = useCallback((q: string) => openSearch(q), [openSearch]);

  const charging = useCharging();
  const { playing } = useMusicPlayer();

  // BATTERY-AWARE, not unconditional.
  //
  // The appliance case is real — a counter-top tablet that dims between songs
  // is "a black rectangle you have to wake up before every interaction" — but
  // it was applied to every device, playing or not, plugged in or not. On a
  // phone on battery the display is the largest drain an app can cause.
  //
  // Charging is the honest proxy for "is this an appliance right now": the
  // tablet is plugged in by definition and keeps today's behaviour exactly,
  // while a phone on battery holds the screen only while something is playing.
  // An unknown charging state (iOS, Firefox) keeps the appliance behaviour.
  useScreenWakeLock(shouldHoldWakeLock({ charging, playing }));

  // READ THE DEVICE'S LIBRARY ONCE. This replaces `bootSession()`, which
  // restored an account before loading anything — and when the account went,
  // the load went with it: the library screen showed liked songs (its own
  // read) while the lists section stayed empty, because those come from the
  // store. Nothing here touches the network.
  useEffect(() => {
    void loadLibrary();
  }, []);

  // ROUTING. The app had none: four `useState` values shared one URL, so a
  // reload always landed on Home, the browser's Back button left the app
  // entirely, and no screen could be sent to anyone.
  //
  // State stays the SOURCE OF TRUTH and the URL mirrors it. The alternative —
  // deriving state from the URL — would mean rewriting every `setTab` call
  // site and re-rendering through the router on each keystroke in search.
  const route: Route = expanded
    ? { kind: 'player' }
    : playlistId
      ? { kind: 'playlist', id: playlistId }
      : searchOpen
        ? { kind: 'search', ...(searchQuery ? { q: searchQuery } : {}) }
        : { kind: 'tab', tab };

  // The entry the app booted on must not become a Back target pointing at
  // itself — `replace`, never `push`.
  useEffect(() => {
    navHistory.replace(toPath(inicial));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mirror state -> URL. `replace` rather than `push` for tab changes would
  // lose Back; `push` for every render would spam history. `toPath` is
  // idempotent and `navHistory.push` no-ops when the path already matches, so
  // a re-render with unchanged state writes nothing.
  const path = toPath(route);
  useEffect(() => {
    navHistory.push(path);
  }, [path]);

  // URL -> state, for a REAL Back/Forward only. `popstate` never fires for our
  // own push/replace, so this cannot loop.
  useEffect(() => {
    return navHistory.subscribe((next) => {
      // ⚠️ UMA CAMADA ABERTA CONSOME O BACK, e sem isto ele fechava DUAS
      // coisas de uma vez. MEDIDO no navegador, com a folha da fila aberta
      // sobre o player:
      //
      //     /player (folha aberta)  --Back-->  /search (folha fechada)
      //
      // ou seja, a folha E o player desapareceram no mesmo toque. É o mesmo
      // defeito que o `escapeTopmost` mata no Escape, e o Back não passava
      // por lá porque **nenhuma folha empurra histórico** — elas são estado,
      // não rota.
      //
      // ⚠️ E ISTO NÃO É DO ANDROID: acontece no browser, hoje. O degrau
      // nativo (minimizar) é outro assunto; a escada vale nos dois.
      //
      // `forward()` desfaz a navegação que o browser já fez. Repor a entrada
      // é o que mantém a URL e o estado de acordo — sem isso a rota ficaria
      // uma atrás do ecrã a partir daqui.
      if (fecharCamadaDoTopo()) {
        window.history.forward();
        return;
      }
      const r = fromPath(next);
      setExpanded(r.kind === 'player');
      setPlaylistId(r.kind === 'playlist' ? r.id : null);
      setSearchOpen(r.kind === 'search');
      // THE QUERY SURVIVES leaving the screen. It used to be cleared on any
      // navigation away, which directly contradicts what search now promises:
      // reopening it shows what you last looked for.
      if (r.kind === 'search' && r.q) setSearchQuery(r.q);
      if (r.kind === 'tab') setTab(r.tab);
    });
  }, []);

  const openNowPlaying = () => setExpanded(true);

  if (expanded) {
    return (
      <main className="h-dvh bg-zinc-950">
        {/* NO `NowPlayingBar` HERE. It is the MINIMIZED player, and this branch
            is the maximized one — rendering both put a second set of artwork,
            title, scrubber and transport controls on top of the full screen.
            It read as the player appearing twice, because it was.

            It was not hidden by luck of stacking either: the bar is
            `fixed z-40` at `bottom: var(--music-tabbar-h)`, and this branch
            renders no `TabBar`, so that variable held whatever the collapsed
            layout last published and floated the duplicate mid-screen. */}
        <NowPlayingScreen
          onCollapse={() => setExpanded(false)}
          expandido={videoExpandido}
          onToggleExpandido={() => setVideoExpandido((v) => !v)}
          // ⚠️ PROCURAR FECHA O PLAYER, e tem de ser uma acção só.
          //
          // `openSearch` apenas muda estado; este ramo (`if (expanded)`)
          // devolve o player INTEIRO e não monta mais nada, então abrir a
          // busca sem fechar deixaria o ecrã de busca escondido atrás dele.
          //
          // ⚠️ E É O MESMO `openSearch` DO CABEÇALHO, não um segundo caminho:
          // a busca por voz do player passa a cair no mesmo sítio que a do
          // cabeçalho, com a transcrição editável.
          onSearch={(q) => {
            setExpanded(false);
            openSearch(q);
          }}
        />
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-zinc-950">
      {/* Nav rail on tablets/desktop; the bottom bar takes over below `md`.
          Exactly one of them is visible at any width, and each publishes its
          own measured size so the mini-player never has to guess. */}
      <SideNav active={tab} onChange={goToTab} />

      {/* ⚠️ O CABEÇALHO ATRAVESSA A LARGURA INTEIRA, e isso é um conserto.
          Relatado pelo fundador: *"o logo do header do app nao fica a
          esquerda, fica depois do menu, é estranho"*.

          A CAUSA: ele vivia DENTRO do `md:pl-[…]` abaixo, que empurra tudo
          para lá da barra lateral. Medido: a barra em `x=0` com 224px, e o
          cabeçalho a começar em `x=224` — o logo nunca podia chegar ao canto
          porque o cabeçalho nunca chegava.

          Agora é irmão da barra e a barra começa ABAIXO dele (ver
          `SideNav`). É o padrão de Spotify, YouTube e Gmail: a marca ancora o
          canto e a navegação fica sob ela. */}
      <AppHeader>
          {/* TWO WAYS TO ASK, SIDE BY SIDE. Typing and speaking are the same
              intent — "find me something" — and they used to be 500px apart in
              different chrome, so the user had to classify their own intent
              before they could act. Adjacent, they read as one pair: type it,
              or say it. */}
          <button
            type="button"
            onClick={() => openSearch()}
            aria-label={t('nav.search')}
            className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${surface.hover} ${focusRing}`}
          >
            <SearchIcon size={20} className="text-zinc-300" />
          </button>
          <AmbientMicButton
            // A SPOKEN SEARCH IS A SEARCH. When the server declines to pick a
            // winner, this lands the query on the search screen — the same
            // place typing goes — instead of a spoken dead end.
            onSearch={routeToSearch}
            // UMA MÚSICA PEDIDA EM VOZ ALTA ABRE A TELA DE REPRODUÇÃO, como a
            // busca digitada já fazia. Quem fala de longe não está com a mão
            // no aparelho para maximizar.
            onOpenNowPlaying={openNowPlaying}
          />
      </AppHeader>

      {/* O CONTEÚDO continua recuado para lá da barra. `0px` de fallback é o
          que mantém isto correcto no telemóvel, onde `--music-sidenav-w`
          nunca é definido porque a `SideNav` é `display:none` e não publica
          nada. */}
      <div className="md:pl-[var(--music-sidenav-w,0px)]">
        {/* A readable measure on a wide screen. Without this the content ran
            edge to edge at 1141px — measured — which is a phone layout
            stretched, not a tablet layout. */}
        <div className="mx-auto w-full max-w-5xl">
          {playlistId ? (
            <PlaylistScreen
              id={playlistId}
              onClose={() => setPlaylistId(null)}
              onOpenNowPlaying={openNowPlaying}
            />
          ) : searchOpen ? (
            <SearchScreen
              onOpenNowPlaying={openNowPlaying}
              initialQuery={searchQuery}
              onQueryCommitted={setSearchQuery}
            />
          ) : (
            <>
              {tab === 'queue' && (
                <QueueScreen onOpenNowPlaying={openNowPlaying} onSearch={() => openSearch()} />
              )}
              {tab === 'library' && (
                <LibraryScreen
                  onOpenNowPlaying={openNowPlaying}
                  onOpenPlaylist={setPlaylistId}
                />
              )}
              {tab === 'settings' && <SettingsScreen />}
            </>
          )}
        </div>
      </div>

      <NowPlayingBar onExpand={openNowPlaying} />
      <TabBar active={tab} onChange={goToTab} />
    </main>
  );
}
