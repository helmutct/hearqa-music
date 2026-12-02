import { ChevronRight, Search as SearchIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { searchMusic } from '../lib/api';
import { toggleLike, useSession } from '../lib/sessionStore';
import type { MediaEnvelope } from '../lib/types';
import { preferBackgroundCapable } from '../player/recovery';
import { useT } from '../lib/useT';
import * as player from '../player/musicPlayerSingleton';
import { Artwork } from '../ui/Artwork';
import { TrackRow } from '../ui/TrackRow';
import { useAddToPlaylist } from '../ui/useAddToPlaylist';
import { focusRing, radius, surface } from '../ui/tokens';

/**
 * Search.
 *
 * Results come from the backend ranker, so what arrives is already
 * entity-matched, official-version-preferred, and deduped. When the ranker's
 * top two were within 5% it declines to guess and returns candidates instead;
 * we surface those under a "which one did you mean?" heading rather than
 * auto-playing a coin flip.
 */
export function artistToOffer(results: readonly MediaEnvelope[]): string | null {
  const top = results.map((e) => (e.subtitle || '').trim()).filter(Boolean);
  if (!top.length) return null;
  if (top.length > 1 && top[1] !== top[0]) return null;
  return top[0];
}

/** How many results to show at a time. Ten is what a phone screen holds
 *  before the list stops feeling like an answer and starts feeling like a
 *  catalogue. */
const SEARCH_PAGE = 10;

export function SearchScreen({
  onOpenNowPlaying,
  initialQuery,
  onQueryCommitted,
}: {
  onOpenNowPlaying: () => void;
  /** The query from the URL (`/search?q=`), so a search survives reload and
   *  can be shared. Owned by `App.tsx` because it is part of the ROUTE; this
   *  screen still holds the live input value it types into. */
  initialQuery?: string;
  onQueryCommitted?: (q: string) => void;
}) {
  const t = useT();
  const addToPlaylist = useAddToPlaylist();
  const { countries, lang, likedIds } = useSession();
  // Search is a single-market question; the first choice is the primary one.
  const country = countries[0] ?? null;
  const [query, setQuery] = useState(initialQuery ?? '');
  const [results, setResults] = useState<MediaEnvelope[]>([]);
  // HOW MANY OF THE FETCHED RESULTS ARE ON SCREEN.
  //
  // "Show more" reveals what the app ALREADY HAS — it never asks the server
  // again. That is not an optimisation, it is the only safe design: YouTube's
  // `search.list` is capped at 100 CALLS PER DAY for the entire product and
  // cannot be bought, so a paginating UI backed by real searches would be a
  // quota incident rather than a feature.
  //
  // Because the client holds the whole list, "that's all" needs no server
  // flag: the button simply is not rendered when nothing is left.
  const [shown, setShown] = useState(SEARCH_PAGE);
  // The text that ACTUALLY produced `results`. Not `query`, which is a
  // controlled input: the user can edit it — or dictate again, which calls
  // setQuery with a fresh transcript — between searching and tapping a
  // result. Reporting that would evict a resolution row the user never
  // played, and the index has no TTL, so the eviction is permanent.
  const [resultsQuery, setResultsQuery] = useState('');
  const [ambiguous, setAmbiguous] = useState(false);
  // THE SERVER'S UP-NEXT LIST, kept so tapping a result plays with the queue
  // already in hand. Without it the player derives one over the network and
  // the queue sits at length 1 until that answers.
  const [serverQueue, setServerQueue] = useState<{
    queue: MediaEnvelope[];
    seed: string;
    genre: boolean;
  } | null>(null);
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** The in-flight search, so a newer query can abandon it. */
  const searchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    // Don't steal focus when the screen opened WITH a query: a shared
    // `/search?q=jazz` should show results, and popping the keyboard over them
    // on a phone hides the very thing the link was sent for.
    if (!initialQuery?.trim()) inputRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A DEEP-LINKED SEARCH MUST ACTUALLY SEARCH.
  //
  // Seeding the input from `?q=` only fills the box; without this the link a
  // friend opens shows the term and an empty page, which reads exactly like
  // the "app doesn't work" report this refactor started from. Runs once on
  // mount — later edits go through `run` as usual.
  useEffect(() => {
    const q = initialQuery?.trim();
    // Sem abrir o player: isto é um RETORNO à tela, não um pedido novo.
    if (q) void run(q, undefined, { abrirOPlayer: false });
    // Mount only, on purpose: re-running on every `initialQuery` change would
    // re-search while the user is typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** `alternatives` is present only for voice input — the recogniser's
   *  other hypotheses, which the server may use to recover a name the top
   *  hypothesis mangled. Typed input has none by definition. */
  const run = async (
    raw: string,
    alternatives?: readonly string[],
    /**
     * ⚠️ ABRIR O PLAYER É DO GESTO, NÃO DA BUSCA — e sem esta distinção o app
     * entrava em laço. O efeito de montagem refaz a busca de `?q=`, e ele roda
     * DE NOVO toda vez que esta tela remonta: minimizar o player desmontava
     * `NowPlayingScreen`, remontava esta, que rebuscava e reabria o player.
     * A URL piscava entre `/search` e `/player` e a tela nunca minimizava.
     *
     * Quem digitou ou falou quer ouvir agora; quem só voltou para a tela não
     * pediu nada.
     */
    opts: { abrirOPlayer?: boolean } = { abrirOPlayer: true },
  ) => {
    const q = raw.trim();
    if (!q) return;
    // Publish to the URL here and NOT on every keystroke: this is the one
    // point where a search is actually committed, so `/search?q=` matches what
    // the screen is showing and history gets one entry per real search rather
    // than one per character typed.
    onQueryCommitted?.(q);
    // ABANDON THE PREVIOUS SEARCH.
    //
    // Without this both queries resolve and whichever lands LAST wins, so a
    // slow first search can overwrite the results of a fast second one — the
    // user watches the right answer be replaced by a stale one. `api.ts`
    // already composes this signal with its own timeout; only the pass-through
    // was missing, and the `aborted` branch below already existed.
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setSearching(true);
    setMessage(null);
    try {
      const res = await searchMusic(q, {
        country,
        lang,
        alternatives,
        signal: controller.signal,
      });
      // A VIBE IS A STATION, not a search result. Typing "samba" used to show
      // one track — measured, a Romanian pop song — because /play answered a
      // genre like a title. The station engine returns Alcione, Arlindo Cruz
      // and Cartola for the same word, and it never runs out.
      if (res.station) {
        // AWAITED, so the spinner covers what the user is actually waiting for.
        // Fired-and-forgotten, the search resolved, the spinner cleared, and
        // the screen looked finished while the station was still fetching its
        // first batch and the player was still building — "done" with silence.
        // `startStation` never throws; it commits its own error state.
        // ⚠️ O LOTE VAI JUNTO. Sem ele `startStation` refazia o `/play` do zero,
        // e um clique construía a MESMA estação três vezes no servidor — dois
        // lotes descartados, e o terceiro (embaralhado de novo) podia vir mais
        // curto que o primeiro. Medido: uma resposta de 14 faixas virou 1.
        await player.startStation({
          seed: res.station,
          genre: true,
          country,
          lang,
          batch: res.envelope ? [res.envelope, ...(res.queue ?? [])] : (res.queue ?? []),
          // ⚠️ O MOTIVO DO VAZIO VIAJA JUNTO. Sem isto um lote vazio virava
          // "Lost the connection. Check your network and try again." — relatado
          // pelo fundador ao pedir "anos 80", com a rede boa; o que acabara era
          // a cota do dia (`decisoes-medidas §4.78`).
          semOrcamento: Boolean(res.semOrcamento),
        });
        // ⚠️ A LISTA SOBREVIVE AO PLAY, e apagá-la era o defeito. Isto fazia
        // `setResults([])`, então as 155 linhas de lista desta tela — com
        // curtir, enfileirar, tocar-a-seguir e adicionar-a-lista — eram
        // INALCANÇÁVEIS: `station` vem preenchido em toda busca, logo este
        // ramo é o único que roda.
        //
        // ⚠️ E TOCAR CONTINUA SENDO O PRIMEIRO ATO, porque a voz é o produto.
        // O Spotify deixou de autoplay na busca de propósito — lá a barra
        // serve para achar UMA música — mas aqui "Adi, toca forró" devolvendo
        // uma lista silenciosa é o oposto do que "toca" significa, e a
        // pesquisa mede 12s contra 25-35s como a diferença entre usar e
        // desistir. Então: toca na hora (a voz exige) E mostra a lista (o
        // toque merece), que é o que Spotify e YouTube Music fazem ao tocar
        // de uma busca.
        const daEstacao = res.envelope
          ? [res.envelope, ...(res.queue ?? [])]
          : (res.queue ?? []);
        setResults(preferBackgroundCapable(daEstacao));
        setShown(SEARCH_PAGE);
        setResultsQuery(q);
        // A fila do servidor, para quem tocar uma faixa DESTA lista continuar
        // ouvindo o resto em vez de parar numa faixa só.
        setServerQueue(
          res.queue?.length
            ? { queue: res.queue, seed: res.queueSeed || q, genre: Boolean(res.queueGenre) }
            : null,
        );
        if (opts.abrirOPlayer) onOpenNowPlaying();
        return;
      }
      const found = res.envelope ? [res.envelope, ...res.candidates] : res.candidates;
      // A source that survives a screen lock wins, always.
      //
      // This was behind a toggle. It should not have been: given two versions
      // of the same song, nobody would deliberately pick the one that stops
      // when the phone locks. Reordered, never filtered — a hard filter turns
      // a song with no streamable version into "no results", which is worse
      // than playing it in the foreground.
      const items = preferBackgroundCapable(found);
      setResults(items);
      setShown(SEARCH_PAGE);
      setResultsQuery(q);
      // Three states, not two. The server distinguishes "here it is" from
      // "I'm not sure, pick one" from "nothing matched", and collapsing the
      // middle case into either of the others is how a wrong song ends up
      // playing — or how a recoverable miss reads as a dead end.
      setAmbiguous(Boolean(res.abstained) && res.candidates.length > 0);
      setServerQueue(
        res.queue?.length
          ? { queue: res.queue, seed: res.queueSeed || q, genre: Boolean(res.queueGenre) }
          : null,
      );
      // ⚠️ A FRASE VEM DO SERVIDOR, não de um literal aqui. Isto dizia sempre
      // `t('search.empty')` — *"Nada encontrado. Tente escrever de outro
      // jeito."* — mesmo quando a resposta era "a cota de buscas do dia
      // acabou". Mandar reescrever o pedido quando reescrever não pode ajudar
      // é fazer a pessoa tentar até desistir.
      //
      // `res.message` é uma CHAVE, então passa por `t()`; o fallback cobre uma
      // resposta antiga que não a traga.
      if (!items.length) setMessage(t(res.message || 'search.empty'));
    } catch {
      // AN ABORT IS NOT A FAILURE. This branch used to be bare, so a query the
      // user themselves superseded would report "you're offline" and wipe the
      // results — telling them the network broke when in fact they just typed
      // another letter.
      if (controller.signal.aborted) return;
      setMessage(t('error.offline'));
      setResults([]);
    } finally {
      // Only the NEWEST search owns the spinner. Without this check an aborted
      // query's `finally` clears the loading state that the query replacing it
      // just set, and the screen looks idle while a request is still running.
      if (searchAbortRef.current === controller) {
        searchAbortRef.current = null;
        setSearching(false);
      }
    }
  };


  // The artist these results are ABOUT, or null when they disagree.
  //
  // THE TOP RESULT'S ARTIST, not a vote across several. A confident single
  // match is exactly when this is most useful — searching "bohemian rhapsody"
  // returns ONE result, and requiring two agreeing ones (the first version of
  // this) meant the clearest case got no artist row at all.
  //
  // Suppressed when the top two name DIFFERENT artists, because then the
  // search really is ambiguous ("hello" is Adele's and Lionel Richie's) and
  // picking one would be a guess.
  //
  // The RAW subtitle, deliberately. `clean_display_artist` lives on the server
  // and is the one fold for this question; adding a second one here is how
  // this codebase ended up with three channel-branding regexes that disagreed.
  // `/v1/home/artist` folds the name itself, so "Queen Official" resolves to
  // Queen there.
  const artistOfResults = artistToOffer(results);

  const play = (env: MediaEnvelope) => {
    // Pass the query along so that if this track turns out to be dead, the
    // player can tell the server which stored resolution to drop.
    //
    // `country`/`lang` ride along — the search knew the market, and the
    // station that follows it used to search without one, so a pt-BR result
    // drifted into an English catalogue after the first track.
    void player.playEnvelope(
      env,
      // THE SERVER'S QUEUE, BUT ONLY FOR THE TRACK IT WAS BUILT FOR.
      //
      // `/play` returns the up-next list for its WINNER — judged,
      // fame-ordered, shuffled within quality bands, which this screen cannot
      // reproduce. Tapping a different row is a different ask, and handing it
      // the winner's queue would play a stranger's continuation.
      //
      // Either branch produces a full queue: the other results play first and
      // a station extends past them. Neither is ever length 1.
      serverQueue && env.id === results[0]?.id
        ? { kind: 'server', ...serverQueue }
        : {
            kind: 'derive',
            seed: artistOfResults || resultsQuery,
            genre: false,
            visible: results,
          },
      { fromQuery: resultsQuery || undefined, country, lang },
    );
    onOpenNowPlaying();
  };

  return (
    <div className="px-4 pb-[var(--music-bottom-clearance)] pt-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(query);
        }}
        className="mb-4 flex items-center gap-2"
      >
        {/* ⚠️ UM `<label>` A ENVOLVER, E NÃO SÓ UMA PÍLULA MAIOR — e a
            diferença foi medida, não deduzida.
            
            MEDIDO: a pílula tinha 36px e o `<input>` lá dentro **20px**, num
            telefone. É o controlo PRINCIPAL desta tela — o que se toca para
            escrever — e falhar o alvo aqui é falhar a única coisa que a tela
            faz.
            
            ⚠️ CRESCER A PÍLULA PARA 44px NÃO BASTAVA: o `<input>` continua a
            ter 20px, e um toque nos 12px de cima atingia o `<div>` —
            `elementFromPoint` devolvia DIV, o campo não ganhava foco e o
            teclado não abria. Um alvo de 44px que só responde nos 20 do meio
            é um alvo de 20.
            
            `h-full` e `self-stretch` no input foram testados e também não
            chegavam à borda. O `<label>` resolve-o pela semântica em vez de
            por CSS: um toque em qualquer ponto do rótulo foca o controlo que
            ele rotula. Provado na página — clique a 3px do topo, campo
            focado. */}
        <label
          className={`flex min-h-[44px] flex-1 items-center gap-2 rounded-full px-4 py-2 ${surface.raised}`}
        >
          <SearchIcon size={18} className="shrink-0 text-zinc-500" />
          <input
            ref={inputRef}
            type="search"
            // THE KEYBOARD'S OWN SEARCH KEY, labelled as such. `type="search"`
            // alone leaves Android free to show a newline key on a field that
            // cannot accept one — `enterKeyHint` is what actually names it.
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            // ENTER RUNS THE SEARCH, explicitly.
            //
            // Reported as "i searched for raul seixas, nothing happened", and
            // reproduced on the device: typing the query and pressing the
            // keyboard's Search key did nothing at all — no results, no error,
            // no spinner.
            //
            // The form's `onSubmit` is correct and the whole search path works
            // (verified in a desktop browser: `requestSubmit()` returns nine
            // Raul Seixas tracks). What does not happen inside the Capacitor
            // WebView is IMPLICIT SUBMISSION — the rule that a one-field form
            // submits on Enter. Adding a real submit button did not restore it
            // either, so this does not wait for the browser to do it.
            //
            // Kept ALONGSIDE the submit button rather than instead of it: the
            // button is what a keyboard or screen-reader user activates, and
            // this is what the on-screen Search key reaches.
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              void run(query);
            }}
            placeholder={t('search.placeholder')}
            aria-label={t('search.placeholder')}
            className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
        </label>
        {/*
          A REAL SUBMIT CONTROL, even though the keyboard already has one.
          Reported as "i searched for raul seixas, nothing happened".

          The form had NO submit button at all — the two buttons it used to
          carry were both `type="button"`, so removing the microphone did not
          cause this; pressing Enter has never searched. It was simply never
          noticed, because tapping the (now deleted) mic was the only way in.

          Implicit submission is the spec's rule that a form with one field
          submits on Enter without a button, and it clearly is not reaching
          this form inside the Capacitor WebView. Rather than depend on it, the
          form now carries its own submit control. Visually hidden — the
          keyboard's Search key is the affordance on a phone, and a second
          button beside a 360px-wide field is the crowding that made the
          overflow menu necessary in the first place — but present, focusable
          and announced, so a keyboard or screen-reader user has a real target
          and Enter has something to activate.

          NO MIC HERE. There is ONE microphone in this app, in the header, on
          every screen — so this button put two of them on one page, 190px
          apart, in different sizes, doing different things.

          They were never the same feature. This one used the free browser
          recogniser and filled the box; the header one uploads audio to a
          model that reads "toca Pink Floyd" (two languages in one sentence)
          and returns structured intent. Asking a user to choose between them
          gave them a decision they had no basis to make.

          Voice search still works — better. `useAmbient` handles
          `verb: 'search'` and routes here with the query, so a spoken search
          and a typed one now land on this same screen, with this same picker.
        */}
        <button type="submit" className="sr-only">
          {t('search.placeholder')}
        </button>
      </form>

      {/* ⚠️ `role="status"` + `aria-live` — SEM ISTO A BUSCA ERA MUDA. Quem usa
          leitor de ecrã escrevia, carregava em Enter, e não ouvia NADA: nem
          "a procurar", nem quantos resultados chegaram, nem a mensagem de
          erro. É a interacção principal desta tela.
          
          O padrão já existia na casa — `NowPlayingBar` e `NowPlayingScreen`
          já anunciam assim. Faltava aqui.
          
          ⚠️ UMA REGIÃO SÓ, e não duas: `searching` e `message` são
          mutuamente exclusivos no tempo, e duas regiões vivas a trocar de
          conteúdo fazem o leitor anunciar duas vezes. */}
      <div role="status" aria-live="polite">
        {searching && <p className="text-sm text-zinc-400">{t('common.loading')}</p>}
        {message && (
          <p className="rounded-xl bg-zinc-900 p-4 text-sm text-zinc-400">{message}</p>
        )}
        {/* O número de resultados só é dito por aqui: a lista é um `<div>` sem
            semântica, e "12 resultados" é a informação que falta a quem não a
            vê. Visualmente redundante, por isso `sr-only`. */}
        {!searching && !message && results.length > 0 && (
          <p className="sr-only">
            {t('playlist.trackCount').replace('{n}', String(results.length))}
          </p>
        )}
      </div>

      {ambiguous && results.length > 0 && (
        <h2 className="mb-2 text-sm font-medium text-zinc-400">{t('search.notSure')}</h2>
      )}

      {/* THE WAY IN TO AN ARTIST. The name inside a `TrackRow` sits within its
          play button, so making it tappable there would nest one button in
          another — unusable with a keyboard or a screen reader. A row above the
          results is its own control, and it answers the question a search for
          an artist is actually asking. */}
      {/*
        THE ARTIST PAGE IS THE ANSWER TO "SHOW ME MORE", so it has to look like
        a destination.

        This was a plain row with grey right-aligned text, which reads as a
        caption rather than a button — reported as "I searched raul seixas and
        the one I remember was not there", by someone who had this on screen the
        whole time. Behind it sits the artist's whole banked catalogue (measured:
        25 songs for Raul Seixas), at zero YouTube quota — far deeper than any
        page of search results.

        Artwork, a two-line label and a chevron: the same shape as every row
        that goes somewhere.
      */}
      {artistOfResults && (
        <button
          type="button"
          onClick={() => {
            setQuery(artistOfResults);
            void run(artistOfResults);
          }}
          className={`mb-3 flex min-h-[56px] w-full items-center gap-3 px-3 text-left ${radius.card} ${surface.raised} ${focusRing}`}
        >
          <Artwork
            seed={artistOfResults}
            alt=""
            className="h-10 w-10 shrink-0 rounded-full"
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-zinc-100">
              {artistOfResults}
            </span>
            <span className="block truncate text-xs text-zinc-500">{t('common.artist')}</span>
          </span>
          <ChevronRight size={18} className="shrink-0 text-zinc-500" />
        </button>
      )}

      <div className="space-y-1">
        {results.slice(0, shown).map((env) => (
          <TrackRow
            key={env.id}
            envelope={env}
            liked={likedIds.has(env.id)}
            onPlay={play}
            onEnqueue={player.enqueue}
            onPlayNext={player.playNext}
            onToggleLike={(e) => void toggleLike(e)}
            onAddToPlaylist={addToPlaylist.open}
          />
        ))}
      </div>

      {/*
        MORE OF WHAT WE ALREADY FETCHED. No request, by design — see `shown`.
        Absent when there is nothing left, so it can never promise results that
        do not exist.
      */}
      {results.length > shown && (
        <button
          type="button"
          onClick={() => setShown((n) => n + SEARCH_PAGE)}
          className={`mt-3 min-h-[44px] w-full text-sm text-zinc-200 ${surface.raised} ${radius.control} ${focusRing}`}
        >
          {t('search.showMore')}
        </button>
      )}

      {/* The end of the list, said plainly, with somewhere to go next. The
          artist page holds the artist's whole banked catalogue for free. */}
      {results.length > 0 && results.length <= shown && artistOfResults && (
        <p className="mt-3 px-1 text-center text-xs text-zinc-500">{t('search.allResults')}</p>
      )}
      {addToPlaylist.sheet}

    </div>
  );
}
