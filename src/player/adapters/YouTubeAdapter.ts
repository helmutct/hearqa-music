/**
 * YouTube IFrame Player API adapter.
 *
 * This is what replaced the old app's raw `postMessage` iframe plus the
 * `setInterval(+1s)` progress SIMULATION in App.tsx. That simulation ran
 * against a hardcoded 240-second default, so every track "ended" at exactly
 * 4:00 regardless of its real length, and the scrubber drifted from reality
 * the moment anything buffered.
 *
 * Here, `onTimeUpdate` reports what the player actually reports, and `onEnded`
 * fires on the real ENDED state.
 *
 * TIER: always `embed`. YouTube's Terms of Service forbid background /
 * audio-only playback of embedded content, so this handle can never survive
 * backgrounding — that is a licensing ceiling, not a bug. It is also why
 * `selectAdapter` checks for YouTube FIRST and unconditionally: no YouTube
 * source may ever reach the native engine.
 *
 * Uses the IFrame API (not a bare iframe) because we need real position,
 * duration, ended, and error events. The API script is injected lazily on
 * first play rather than blocking every cold load from `index.html`.
 */

import type { AdapterFactory, PlayerHandle } from '../PlayerHandle';
import { fromYouTubeErrorCode } from '../playbackError';
import { currentVideoStage, onVideoStageChange } from '../videoStage';

// Poll interval for position. The IFrame API has no `timeupdate` event, so
// polling is the only option.
//
// ⚠️ ERA 250ms, "smooth for a scrubber" — e a barra de progresso não é o
// consumidor exigente. A LETRA é: a varredura fica até um intervalo inteiro
// atrás da música, e **250ms ultrapassa os ~185ms** que a ITU-R BT.1359 dá
// como limite de aceitabilidade para dessincronia áudio-visual (a mesma norma
// que o karaokê cita para o seu avanço perceptual). A 100ms fica dentro.
//
// ⚠️ E O CUSTO QUE EU TINHA ALEGADO PARA NÃO MEXER NISTO ESTAVA ERRADO POR DUAS
// ORDENS DE GRANDEZA. Eu escrevi que 10 Hz seria "2,5× os renders de uma tela
// que já hospeda o palco de vídeo". MEDIDO no navegador, na tela do player:
// 66 elementos, e **0,29ms por layout forçado — 0,3% do orçamento de 100ms**.
// O karaokê já roda a 100ms desde que o relógio de 1 Hz foi diagnosticado como
// o erro dominante dele (`decisoes-medidas §4.77`).
export const POLL_MS = 100;

// How long to wait for a `playVideo()` to visibly start before giving it the
// benefit of the doubt. Long enough to cover a slow first segment, short
// enough that a genuinely blocked autoplay surfaces while the user is still
// looking at the screen.
const PLAY_CONFIRM_MS = 4000;

interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(v: number): void;
  mute(): void;
  unMute(): void;
  getCurrentTime(): number;
  /** The player's current state — the only way to tell a refused autoplay
   *  (UNSTARTED/CUED) from a real one, since `playVideo()` returns void. */
  getPlayerState(): number;
  getDuration(): number;
  setPlaybackRate(rate: number): void;
  destroy(): void;
}

interface YTNamespace {
  Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer;
  PlayerState: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    /** -1. Where a BLOCKED autoplay lands: the player accepted the video but
     *  the browser refused to start it without a user gesture. */
    UNSTARTED: number;
    /** 5. The other resting state after a refused `playVideo()`. */
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTNamespace> | null = null;

/** Load the IFrame API once, lazily. Concurrent callers join one load. */
function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;

  apiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      apiPromise = null;
      reject(new Error('YouTube player took too long to load'));
    }, 10_000);

    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      window.clearTimeout(timeout);
      if (window.YT?.Player) resolve(window.YT);
      else reject(new Error('YouTube player failed to load'));
    };

    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      window.clearTimeout(timeout);
      apiPromise = null;
      reject(new Error('YouTube player failed to load'));
    };
    document.head.appendChild(script);
  });

  return apiPromise;
}

/**
 * The mount point the iframe replaces — DELIBERATELY OFF-SCREEN.
 *
 * THE BUG THIS FIXES, present since the app's first commit: this used to be
 * `position:absolute;inset:0;width:100%;height:100%` on the reasoning that
 * "the UI layer positions it via CSS". No such container was ever built. The
 * mount is appended as a sibling of the hidden `<audio>` element, which lives
 * on `document.body` — so with no positioned ancestor, `inset:0` resolved
 * against the VIEWPORT.
 *
 * Measured on production: a 1146x749 YouTube iframe covering the entire
 * screen, `document.querySelectorAll('nav')` returning EMPTY, and exactly one
 * app button left in the DOM. The moment anything played, the app disappeared
 * behind YouTube's player with no tab bar and no way back. Every subsequent
 * tap went to the iframe, which is why the app looked dead rather than busy.
 *
 * THIS IS A MUSIC APP. The video is a delivery mechanism, never the content:
 * `NowPlayingScreen` renders `Artwork`, and there is no video surface anywhere
 * in the UI to put this in. So the correct size is "invisible" — 1x1 rather
 * than `display:none` or `width:0`, because YouTube's player pauses or refuses
 * to start when its iframe has no layout box at all, and a zero-size element
 * is exactly that.
 *
 * `pointer-events:none` matters independently: even at 1x1 in a corner, a
 * clickable YouTube surface floating over the app is a tap that does something
 * unexpected.
 */
function createMount(): HTMLDivElement {
  const host = document.createElement('div');
  host.setAttribute('data-hearqa-yt', '');
  host.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    'width:1px',
    'height:1px',
    'opacity:0',
    'pointer-events:none',
    // Below every app surface. Belt and braces: the size alone should make
    // this unreachable, but a stacking-context change elsewhere must not be
    // able to bring it back over the UI.
    'z-index:-1',
  ].join(';');
  return host;
}

/** Quão perto do fim um ENDED tem de chegar para ser um fim de verdade.
 *
 * Dois segundos: o YouTube costuma emitir ENDED uma fração antes da duração
 * declarada, e um recarregamento emite com a posição em ~0 — a distância entre
 * os dois casos é a duração inteira da faixa, então a margem não precisa ser
 * ajustada e não depende do repertório. */
const ENDED_SLACK_S = 2;

/**
 * Um ENDED do YouTube significa "a faixa acabou"?
 *
 * PURA E EXPORTADA de propósito: é a única parte desta decisão que se pode
 * testar sem um iframe, e um teste que leia o texto-fonte não veria a
 * aritmética errada. `posicao`/`duracao` vêm de `getCurrentTime`/`getDuration`.
 *
 * Sem duração conhecida (0, o que o player devolve antes de ler o vídeo) a
 * resposta é `true`: falhar para "acabou" mantém a fila andando, que era o
 * comportamento anterior e é o padrão seguro.
 */
export function endedEhFimDeVerdade(posicao: number, duracao: number): boolean {
  if (!(duracao > 0)) return true;
  return posicao >= duracao - ENDED_SLACK_S;
}

/** The off-screen geometry — the safe default, and what a release returns to. */
const HIDDEN_CSS = [
  'position:fixed',
  'left:0',
  'top:0',
  'width:1px',
  'height:1px',
  'opacity:0',
  'pointer-events:none',
  'z-index:-1',
].join(';');

/**
 * Keep `mount` filling whatever container currently claims the video stage,
 * and put it back off-screen whenever nothing does.
 *
 * MOVED, NEVER `display:none`. YouTube's player pauses or refuses to start when
 * its iframe has no layout box, so hiding it that way stops the music — the 1x1
 * mount exists for exactly that reason. Releasing therefore restores the 1x1
 * geometry rather than removing the element.
 *
 * `pointer-events` are re-enabled ONLY while the stage is claimed, so the
 * invisible default can never take a tap.
 */
function followVideoStage(
  mount: HTMLDivElement,
  /** ⚠️ MOVER UM IFRAME O RECARREGA, e o recarregamento volta a faixa para
   *  0:00. Isto é chamado toda vez que o mount muda de pai, para que a
   *  retomada aconteça no único lugar que sabe que houve mudança. */
  aoReparentar?: () => void,
): () => void {
  const parent = mount.parentElement;
  const apply = (slot: { el: HTMLElement } | null) => {
    if (!slot) {
      mount.style.cssText = HIDDEN_CSS;
      if (parent && mount.parentElement !== parent) {
        parent.appendChild(mount);
        aoReparentar?.();
      }
      return;
    }
    // Inside the slot and filling it — no `inset:0` against an unpositioned
    // ancestor, which is how this once covered the entire viewport.
    if (mount.parentElement !== slot.el) {
      slot.el.appendChild(mount);
      aoReparentar?.();
    }
    mount.style.cssText = [
      'position:absolute',
      'inset:0',
      'width:100%',
      'height:100%',
      'opacity:1',
      // The video is a surface to LOOK at, not to operate: transport lives in
      // the app's own controls, and YouTube's overlay would be a second set.
      'pointer-events:none',
      'z-index:0',
    ].join(';');
  };
  apply(currentVideoStage());
  const off = onVideoStageChange(apply);
  return () => {
    off();
    apply(null);
  };
}

export const YouTubeAdapter: AdapterFactory = async ({
  media,
  envelope,
  onError,
  startAt,
}) => {
  const YT = await loadYouTubeApi();

  // The iframe needs a real element in the document. We mount it as a sibling
  // of the host element so the UI can position one container and not care
  // which engine is running inside it.
  const mount = createMount();
  media.parentElement?.appendChild(mount);

  // SEGUE O PALCO SEMPRE, porque este adapter SÓ existe quando há um iframe.
  //
  // Era `envelope.version === 'official_video'` — a TERCEIRA cópia do mesmo
  // rótulo, e a que sobrou depois de eu trocar as duas da UI. O resultado foi
  // pior que o bug original: a tela pedia o palco, o adapter não escutava, e a
  // moldura 16:9 ficava PRETA com a música tocando.
  //
  // O número que justificava o rótulo não existe: medido na tabela, `version`
  // estava ausente em 6.102 de 6.102 linhas e 87% dos títulos classificam como
  // `unknown`. E o "melhor" que a capa oferecia também não: `artwork` estava
  // ausente nas mesmas 6.102 linhas, então a alternativa era um gradiente de
  // placeholder, nunca uma capa de álbum.
  //
  // Quem decide se há palco é a UI (`VideoOrArtwork`), um lugar só. Aqui a
  // regra é: se existe iframe, ele segue o palco que houver — e quando não há,
  // `apply(null)` já o devolve ao 1x1 fora da tela.
  // ⚠️ SÓ A VARIÁVEL AQUI — o corpo precisa de `player` e `destroyed`, que
  // nascem abaixo. `followVideoStage` chama `apply()` SINCRONAMENTE, então
  // passar o corpo direto disparava `retomar()` antes de `player` existir:
  // um ReferenceError de TDZ, e justamente no caso em que já havia vídeo na
  // tela. O wrapper adia a leitura para o momento da chamada.
  let retomar: (() => void) | undefined;
  const releaseStage = followVideoStage(mount, () => retomar?.());

  let endedCb: (() => void) | undefined;
  let timeCb: ((t: number, d: number) => void) | undefined;
  let playingCb: ((playing: boolean) => void) | undefined;
  let bufferingCb: ((buffering: boolean) => void) | undefined;
  let pollTimer: number | undefined;
  let destroyed = false;
  //: O som estava a sair antes do recarregamento?
  //
  // ⚠️ UM IFRAME RECARREGADO NASCE CUED (estado 5), nunca PLAYING — medido.
  // Então a retomada precisa saber se deve mandar tocar ou deixar pausado: dar
  // play numa faixa que a pessoa tinha pausado é tão errado quanto deixar
  // parada uma que estava a tocar.
  let deviaTocar = false;

  // O PLAYER RECEBE UM FILHO DESCARTÁVEL, NUNCA O PRÓPRIO MOUNT.
  //
  // `new YT.Player(el)` SUBSTITUI o elemento passado por um `<iframe>`. Passando
  // `mount`, ele deixava de existir no DOM assim que o player subia — e então
  // `mount.remove()`, no `destroy()`, virava um no-op sobre um nó já órfão.
  //
  // MEDIDO no celular, depois de tocar e apertar BACK: `iframes: 1` com
  // cadeia `IFRAME < BODY` a 1x1, e ZERO elementos `[data-hearqa-yt]`. Um
  // iframe solto no body continuava carregado enquanto o app não tinha mais
  // onde montar o próximo — a música parava e não havia como retomar, que é o
  // relato do fundador: "the playing stopped and there is no way to resume".
  //
  // Com um alvo interno, o iframe nasce DENTRO do mount: a geometria do
  // `videoStage` continua valendo, `destroy()` remove os dois, e o próximo
  // track encontra o container onde espera.
  const target = document.createElement('div');
  mount.appendChild(target);

  // O IFRAME PRECISA PREENCHER A CAIXA, EM QUALQUER TAMANHO DE TELA.
  //
  // `new YT.Player` cria o iframe com `width="640" height="360"` embutidos como
  // ATRIBUTOS HTML, e ignora o que o pai mede. Medido no celular: caixa de
  // 336x189 (16:9 correto) com um iframe de 640x360 dentro e `overflow:hidden`
  // no pai — ou seja, o usuário via a faixa central-esquerda de um vídeo com
  // quase o dobro da largura da janela. Era isto o "video still cutting inside
  // its space", e não a proporção da moldura, que já estava certa.
  //
  // ⚠️ NADA DE PIXELS AQUI. Passar `width`/`height` ao `YT.Player` só trocaria
  // 640x360 por outro número fixo, e este app é responsivo: a mesma moldura tem
  // 336px de largura em retrato, 466px em paisagem, e outra coisa em cada
  // tablet. `100%` das duas dimensões deixa a CAIXA mandar — quem decide o
  // tamanho é o layout, e o iframe obedece.
  //
  // `object-fit` não serve: é uma propriedade de mídia substituída (img/video),
  // e um iframe é um documento embutido. O `<video>` de dentro já faz o
  // "contain" sozinho quando o iframe tem a proporção certa.
  const preencherCaixa = new MutationObserver(() => {
    const frame = mount.querySelector('iframe');
    if (!frame) return;
    frame.setAttribute('width', '100%');
    frame.setAttribute('height', '100%');
    frame.style.cssText = 'width:100%;height:100%;border:0;display:block';
  });
  preencherCaixa.observe(mount, { childList: true, subtree: true });

  let readyTimer: number | undefined;
  const player: YTPlayer = await new Promise<YTPlayer>((resolve, reject) => {
    const instance = new YT.Player(target, {
      videoId: envelope.src,
      playerVars: {
        autoplay: 1,
        controls: 0,
        modestbranding: 1,
        rel: 0,
        playsinline: 1,
        iv_load_policy: 3,
        ...(startAt && startAt > 0 ? { start: Math.floor(startAt) } : {}),
      },
      events: {
        onReady: () => resolve(instance),
        onStateChange: (e: { data: number }) => {
          if (destroyed) return;
          if (e.data === YT.PlayerState.ENDED) {
            // ⚠️ UM IFRAME RECARREGADO TAMBÉM DIZ "ENDED", E ELE NÃO ACABOU.
            //
            // MEDIDO no celular do fundador: tocando "This Must Be the Place"
            // em 2:04, um toque no chevron de minimizar e o `dumpsys audio`
            // ia de `state:started` para `state:stopped` — e a fila PULAVA
            // para a próxima faixa. A tela mostrava o YouTube pausado com o
            // botão de compartilhar, ou seja, a UI crua do player, não a
            // nossa.
            //
            // A causa é uma propriedade do navegador que este arquivo já
            // documenta em `followVideoStage`: MOVER UM IFRAME O RECARREGA.
            // Um player que recarrega passa por ENDED antes de voltar a
            // UNSTARTED — e aqui isso era indistinguível de uma faixa que
            // terminou de verdade, então `endedCb` avançava a fila.
            //
            // O SINAL É A POSIÇÃO, e ela vale para qualquer faixa de qualquer
            // duração: um fim real chega no fim. Sem duração conhecida
            // (`getDuration()` devolve 0 enquanto o player não leu o vídeo)
            // não há como julgar, e aí o comportamento antigo é o certo —
            // falhar para "acabou" mantém a fila andando, que é o padrão
            // seguro.
            let terminouDeVerdade = true;
            try {
              terminouDeVerdade = endedEhFimDeVerdade(
                player.getCurrentTime(),
                player.getDuration(),
              );
            } catch {
              // player já destruído: trate como fim, como antes.
            }
            if (terminouDeVerdade) {
              playingCb?.(false);
              endedCb?.();
            }
            return;
          }
          bufferingCb?.(e.data === YT.PlayerState.BUFFERING);
          if (e.data === YT.PlayerState.PLAYING) { deviaTocar = true; playingCb?.(true); }
          if (e.data === YT.PlayerState.PAUSED) { deviaTocar = false; playingCb?.(false); }
          // A REFUSED AUTOPLAY IS NOT "PLAYING".
          //
          // `play()` below calls `playVideo()`, which returns void and NEVER
          // throws — so the `catch` in `playEnvelope`/`toggle` that exists for
          // exactly this case can never fire on YouTube, and every track uses
          // this adapter. When the browser refuses to start without a gesture,
          // the player settles in UNSTARTED (-1) or CUED (5) and the app went
          // on claiming `playing: true` over silence.
          //
          // This is the same defect `toggle`'s comment already describes ("a
          // pause button over silence, the UI claiming the opposite of what
          // the user can hear") — the fix there just assumed a rejecting
          // promise, which this adapter does not provide.
          if (e.data === YT.PlayerState.UNSTARTED || e.data === YT.PlayerState.CUED) {
            playingCb?.(false);
          }
        },
        onError: (e: { data: number }) => {
          if (destroyed) return;
          onError?.(fromYouTubeErrorCode(e.data));
        },
      },
    });
    // If onReady never fires the outer loadYouTubeApi timeout has already
    // passed; guard anyway so a wedged embed can't hang the queue forever.
    readyTimer = window.setTimeout(
      () => reject(new Error('YouTube player did not become ready')),
      15_000,
    );
  }).finally(() => {
    // CLEAR IT. The promise ignores a late settle, so leaving this running
    // never broke playback — but the timer and its closure over `instance`
    // stayed alive for 15s after EVERY track, pinning a YT.Player from GC.
    // On a station that skips every few seconds those overlap.
    if (readyTimer !== undefined) window.clearTimeout(readyTimer);
  });

  // ⚠️ A POSIÇÃO TEM DE SOBREVIVER À NAVEGAÇÃO — este é o terceiro conserto
  // do mesmo bug, e os dois anteriores pararam antes do fim.
  //
  // RELATO: "cliquei no chevron pra baixo pra minimizar e a musica que estava
  // na metade saiu e voltou para o inicio".
  //
  // A cadeia, e as TRÊS navegações passam por ela: chevron (`onCollapse`),
  // Back do navegador (`popstate`) e troca de rota (`App.tsx:198`) desmontam
  // `NowPlayingScreen` -> `VideoOrArtwork` -> solta o palco -> `apply(null)`
  // re-parenta o mount -> o navegador RECARREGA o iframe -> 0:00.
  //
  // ⚠️ SOLTAR O PALCO É OBRIGATÓRIO e não vai mudar: sem soltar, o React leva
  // o iframe junto ao desmontar o `<div>`, e sair do documento DESTRÓI o
  // browsing context — a música para de vez. Ver `minimizeKeepsPlaying`. O
  // recarregamento é o preço; perder a posição é que não era.
  //
  // ⚠️ E O "CAMINHO DE RETOMADA JÁ EXISTENTE" QUE DOIS COMENTÁRIOS CITAVAM
  // NUNCA EXISTIU. `startAt` só é honrado na CONSTRUÇÃO do player
  // (`playerVars.start`), e um recarregamento não constrói nada — o
  // `PlayerHandle` continua o mesmo, nada em JS é notificado. Era um comentário
  // descrevendo código que não está lá.
  //
  // A posição vem do poll que já roda: `getCurrentTime` a cada tique.
  let ultimaPosicao = 0;
  //: ENQUANTO ISTO É `true`, O POLL NÃO PUBLICA POSIÇÃO.
  //
  // ⚠️ SEM ISTO A RETOMADA PERDE A CORRIDA, e foi o defeito relatado:
  // *"maximizei quando estava minimizada tocando pra abrir o player e
  // recomeçou ao invés de continuar"*.
  //
  // MEDIDO no navegador, movendo o mount entre pais como o claim/release faz:
  // o iframe recarrega e o player passa a reportar **`t=0` com `d=236`** —
  // estado 5 (CUED). O poll vê `d > 0`, publica `t = 0`, e a barra salta para
  // o início antes de `retomar()` conseguir fazer o seek. A posição que a
  // retomada precisa é a de ANTES; publicá-la como 0 no meio é o que a tela
  // mostra (`decisoes-medidas §4.82`).
  let retomando = false;
  retomar = () => {
    // O iframe recarregado precisa ficar pronto antes de aceitar um seek.
    // `playerVars.start` não serve aqui (é da construção), e um `seekTo` cedo
    // demais é engolido em silêncio — por isso a espera é pelo PLAYING.
    if (ultimaPosicao < 1) return;
    const alvo = ultimaPosicao;
    retomando = true;
    let tentativas = 0;
    const tentar = window.setInterval(() => {
      if (destroyed || ++tentativas > 40) {
        window.clearInterval(tentar);
        retomando = false;
        return;
      }
      try {
        if (player.getCurrentTime() >= alvo - 1) {
          window.clearInterval(tentar);
          retomando = false;
          return;
        }
        if (player.getDuration() > 0) {
          player.seekTo(alvo, true);
          // ⚠️ E MANDA TOCAR, porque um iframe recarregado fica CUED, não
          // PLAYING. MEDIDO: `getPlayerState()` devolve 5 depois do reload —
          // o seek sozinho recolocava a agulha no lugar certo e deixava o som
          // parado, que para quem ouve é a mesma falha de outra forma.
          if (deviaTocar) player.playVideo();
          window.clearInterval(tentar);
          retomando = false;
        }
      } catch {
        /* player ainda subindo */
      }
    }, 250);
  };
  const startPolling = () => {
    if (pollTimer !== undefined) return;
    pollTimer = window.setInterval(() => {
      if (destroyed) return;
      try {
        const t = player.getCurrentTime();
        const d = player.getDuration();
        // A posição que a retomada vai usar se a navegação recarregar o iframe.
        if (t > 0) ultimaPosicao = t;
        // Duration is 0 until metadata lands; reporting it would make the
        // scrubber jump to the end.
        //
        // ⚠️ E NÃO PUBLICA NADA ENQUANTO A RETOMADA ESTÁ A DECORRER. Um iframe
        // recarregado reporta `t = 0` com `d` já válido (medido: t=0, d=236,
        // estado CUED), então esta linha empurrava um ZERO para a tela antes
        // de o seek acontecer — a barra voltava ao início e a letra com ela,
        // que é o defeito relatado. A posição verdadeira é `ultimaPosicao`, e
        // ela volta a fluir assim que o seek aterra.
        if (d > 0 && !retomando) timeCb?.(t, d);
      } catch {
        /* player torn down mid-poll */
      }
    }, POLL_MS);
  };

  startPolling();

  const handle: PlayerHandle = {
    envelope,
    media,
    tier: 'embed',
    ownsMediaSession: false,
    play: async () => {
      player.playVideo();
      // REPORT WHETHER IT ACTUALLY STARTED.
      //
      // `playVideo()` is fire-and-forget: it returns void and never throws, so
      // an autoplay the browser refuses looked identical to a successful one.
      // Callers (`playEnvelope`, `toggle`) are already written around a play()
      // that REJECTS when playback does not begin — `DirectFileAdapter` gets
      // that for free from `media.play()`; this adapter has to derive it.
      //
      // Settle on the first state that answers the question, or resolve on
      // timeout. Resolving rather than rejecting on timeout is deliberate: a
      // slow network is not a refusal, and turning it into one would show a
      // false error on a track that is merely still buffering.
      await new Promise<void>((resolve, reject) => {
        if (destroyed) return resolve();
        let settled = false;
        const done = (fn: () => void) => {
          if (settled) return;
          settled = true;
          window.clearInterval(watch);
          window.clearTimeout(bail);
          fn();
        };
        const watch = window.setInterval(() => {
          if (destroyed) return done(resolve);
          let s: number;
          try {
            s = player.getPlayerState();
          } catch {
            return done(resolve); // torn down mid-check
          }
          if (s === YT.PlayerState.PLAYING || s === YT.PlayerState.BUFFERING) {
            return done(resolve);
          }
          if (s === YT.PlayerState.UNSTARTED || s === YT.PlayerState.CUED) {
            return done(() => reject(new Error('autoplay-blocked')));
          }
        }, 100);
        const bail = window.setTimeout(() => done(resolve), PLAY_CONFIRM_MS);
      });
    },
    pause: () => player.pauseVideo(),
    seek: (seconds) => player.seekTo(seconds, true),
    setVolume: (level) => player.setVolume(Math.round(clamp01(level) * 100)),
    setMuted: (muted) => (muted ? player.mute() : player.unMute()),
    setPlaybackRate: (rate) => {
      try {
        player.setPlaybackRate(rate);
      } catch {
        /* not all videos allow every rate */
      }
    },
    destroy: () => {
      destroyed = true;
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
      pollTimer = undefined;
      // BEFORE the element goes: unsubscribing after removal would leave a
      // listener holding a detached node for the life of the page. Vale o
      // mesmo para o observer — ele guarda o `mount`, e uma faixa nova nasce a
      // cada troca de música.
      preencherCaixa.disconnect();
      releaseStage?.();
      try {
        player.destroy();
      } catch {
        /* already gone */
      }
      mount.remove();
    },
    onEnded: (cb) => {
      endedCb = cb;
    },
    onTimeUpdate: (cb) => {
      timeCb = cb;
    },
    onPlayingChange: (cb) => {
      playingCb = cb;
      // ⚠️ LÊ O ESTADO AGORA, não só o PRÓXIMO evento — e sem isto o botão
      // mostrava ▶ com a música tocando. Relatado pelo fundador: *"esta
      // aparecendo o botao com icone de play, mas já esta reproduzindo"*, e
      // reproduzido na tela: Mariza tocando em 0:21 de 4:15, letra
      // acompanhando, botão dizendo Play.
      //
      // A CAUSA: `onStateChange` só dispara em MUDANÇAS. Quando o vídeo já
      // está em PLAYING no instante em que o callback é registrado — o
      // iframe recarregado por uma re-parentagem, ou um play que venceu a
      // corrida da montagem — o evento que diria "está tocando" já passou, e
      // nada mais o emite.
      //
      // É a mesma família do spinner eterno (`decisoes-medidas §4.55`):
      // estado que depende de um evento que pode ter acontecido antes de
      // alguém escutar.
      try {
        const agora = player.getPlayerState();
        if (agora === YT.PlayerState.PLAYING) cb(true);
        else if (agora === YT.PlayerState.PAUSED) cb(false);
      } catch {
        /* player ainda não montado: o próximo evento resolve */
      }
    },
    onBufferingChange: (cb) => {
      bufferingCb = cb;
    },
  };

  return handle;
};

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}
