import { useEffect, useRef, useState } from 'react';
import { fetchLyrics } from '../lib/api';
import { autoOffsetParaCues, folhaDeOutraGravacao } from '../lib/autoAlign';
import { indiceDaLinhaAtiva } from '../lib/lyricProgress';
import type { LyricsResponse, MediaEnvelope } from '../lib/types';
import { artistOf } from '../lib/types';
import { correctedPosition, fetchSyncOffset } from '../lib/syncOffset';
import { lyricWindow } from './lyricWindow';
import { useT } from '../lib/useT';

interface Props {
  envelope: MediaEnvelope;
  positionSeconds: number;
  /** How many lines to show at once, karaoke-style, when the screen cannot
   *  hold the whole song (a phone). `undefined`/`null` renders the full
   *  scrolling sheet — see `playerLayout.lyricLineWindow`. */
  lineWindow?: number | null;
  /**
   * Told whether this track actually HAS lyrics, once the lookup settles.
   *
   * The player shows the lyric strip by default, and "by default" has to mean
   * "when there are words" — a 24-hour jazz mix or a radio stream would
   * otherwise open on a permanent "No lyrics for this one", which reads as
   * broken. Reported from here rather than fetched again by the screen: this
   * component already owns the request, and a second one would double the
   * calls and could disagree with what is rendered.
   */
  onAvailability?: (hasLyrics: boolean) => void;
}

/**
 * Real synced lyrics from LRCLib (free, keyless, cached server-side).
 *
 * The old app's "Karaokê" view had the actual lyrics of "Piano Man" and "Hotel
 * California" HARDCODED — matched by substring — and for anything else showed
 * the track's own metadata as fake lyric lines. Its "sync" was
 * `(currentTime / duration) * lineCount`, pure linear interpolation with no
 * timing data at all.
 *
 * These are real timestamps, so the active line is genuinely the line being
 * sung.
 */
/**
 * Quem pedir ao LRCLIB como "artista" — e às vezes a resposta é NINGUÉM.
 *
 * ⚠️ `artistOf` devolve `subtitle`, que numa faixa do YouTube é o NOME DO
 * CANAL. Medido nas cenas reais: `Piccologollum` para Pink Floyd, `catman916`
 * para "The Girl from Ipanema", `ByeBabyBlues` para João Gilberto, mais os
 * `acdcVEVO`/`AnaMouraVEVO` que são o nome com um sufixo colado.
 *
 * O servidor já salva a maioria: `lrclib._title_credits_other_artist` ignora o
 * canal quando o TÍTULO se autodescreve ("pink floyd - another brick in the
 * wall"). Medido — `Piccologollum` e `ByeBabyBlues` acham a letra assim.
 *
 * ⚠️ O QUE ELE NÃO SALVA É O TÍTULO NU. Sem ` - ` no título o canal é a única
 * atribuição que existe, então o servidor confia nele por desenho — e
 * `catman916` não é ninguém. Medido:
 *
 *     artist=catman916  title="The Girl from Ipanema"   found=false
 *     artist=(vazio)    title="The Girl from Ipanema"   found=true, 54 linhas
 *
 * Então num título nu mandamos VAZIO, que a rota documenta como legítimo
 * ("num vídeo de karaokê o 'artista' é o canal, não quem canta"). Num título
 * que se descreve, o canal vai junto: ele ainda é a prova que o servidor usa
 * para decidir se a atribuição do título é real.
 */
export function artistaParaLetra(envelope: MediaEnvelope): string {
  const seDescreve = /\s[-–—]\s/.test(envelope.title ?? '');
  return seDescreve ? artistOf(envelope) : '';
}

/**
 * Qual frase o painel mostra quando não há linhas para pintar.
 *
 * ⚠️ DOIS FATOS, DOIS TEXTOS. "Esta música não tem letra" é definitivo e a
 * pessoa para de esperar; "não deu para buscar agora" convida a tentar de novo.
 * Dizer o primeiro quando o LRCLIB só não respondeu é mentir sobre a música —
 * medido, faixas marcadas assim tinham **51 e 22 linhas** sincronizadas
 * (`hearqa-ai/docs/decisoes-medidas.md §4.70`).
 *
 * ⚠️ `undefined` CONTA COMO "respondeu que não há": uma resposta antiga ou de
 * cache não traz o campo, e tratá-la como falha convidaria a pessoa a tentar
 * de novo para sempre numa música que de fato não tem letra.
 *
 * Exportada para que o teste exerça ESTA decisão em vez de reimplementá-la —
 * uma cópia no teste passaria com o painel dizendo qualquer coisa.
 */
export function chaveDoVazio(disponivel: boolean | undefined): string {
  return disponivel === false ? 'player.lyricsUnavailable' : 'player.lyricsEmpty';
}

export function LyricsPanel({ envelope, positionSeconds, lineWindow, onAvailability }: Props) {
  // HELD IN A REF so it is not a dependency of the fetch.
  //
  // The effect below depends on exactly three fields on purpose — see its own
  // comment — and adding the callback to that array would refetch the lyrics
  // every time the parent re-rendered with a new arrow function. Today the
  // caller happens to pass a stable `setState` setter, but a component that
  // relied on that would break silently the moment someone passed an inline
  // closure, which is the normal thing to write.
  const availabilityRef = useRef(onAvailability);
  availabilityRef.current = onAvailability;
  const t = useT();
  const [lyrics, setLyrics] = useState<LyricsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [offset, setOffset] = useState(0);
  const activeRef = useRef<HTMLParagraphElement>(null);

  // The learned offset for THIS upload, keyed the same way the karaoke stage
  // reports its corrections — so a fix made at a party applies here without
  // anyone nudging twice. Kept separate from the lyric fetch: the offset is
  // per-RECORDING while the cue sheet is per-song, and a missing offset must
  // never delay words that are already available.
  //
  // ⚠️ APRENDIDO VENCE ARITMÉTICA, e é por isso que isto vive num ref em vez de
  // só em estado: o valor aprendido vem da rede e o provável vem dos cues, que
  // chegam noutro momento. Sem registar QUAL dos dois está aplicado, o que
  // chegasse por último ganharia — e um conserto que uma pessoa ouviu tem de
  // vencer uma conta que só viu a duração.
  const aprendidoRef = useRef(false);
  useEffect(() => {
    let cancelled = false;
    setOffset(0);
    aprendidoRef.current = false;
    const id = (envelope.src ?? '').trim();
    if (!id) return;
    // `fetchSyncOffset` never rejects (it degrades to 0), so there is no
    // rejection path to handle — `void` marks the fire-and-forget deliberately.
    void fetchSyncOffset(id).then((seconds) => {
      if (cancelled || seconds === 0) return;
      aprendidoRef.current = true;
      setOffset(seconds);
    });
    return () => {
      cancelled = true;
    };
  }, [envelope.src]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLyrics(null);

    /**
     * ⚠️ "NÃO DEU PARA PERGUNTAR" NÃO É "NÃO TEM LETRA" — e o conserto NÃO
     * mora aqui. Primeiro reenviei a chamada daqui, com 400ms de recuo, e
     * MEDIDO a frio isso recuperou **ZERO**: o corte é um 429 do lrclib.net
     * contra o NOSSO servidor, então repetir de cima só reproduz a mesma
     * recusa. Quem espera o `Retry-After` é `_TransporteQueEspera`, no
     * provider (`decisoes-medidas §4.70`).
     *
     * O que sobra aqui é a classe que o servidor não pode resolver: a rede
     * entre este navegador e ele. `disponivel === false` já chega consertado,
     * então reenviar por causa dele seria dobrar uma espera que já aconteceu.
     *
     * ⚠️ E O RECUO É CURTO DE PROPÓSITO: a pessoa está ouvindo a música
     * AGORA. Uma letra que chega em 4 segundos ainda acompanha o segundo
     * verso; uma que chega em 30 já não serve para nada. Duas tentativas, não
     * um laço — se o servidor está fora, insistir não o traz de volta.
     */
    const buscar = async (tentativa = 0): Promise<void> => {
      try {
        const res = await fetchLyrics(
          artistaParaLetra(envelope), envelope.title, envelope.durationSeconds ?? 0,
        );
        if (cancelled) return;
        setLyrics(res);
        // ⚠️ O OFFSET QUE SE PROVA, aplicado sem ninguém pedir — é o passo que
        // o fundador autorizou: *"prefiro esconder, mas só se não for possível
        // arrumar"*. Quando os cues duram mais que o vídeo, as palavras
        // provadamente não são desta gravação e só resta puxá-las para trás.
        //
        // Só semeia se NADA foi aprendido: uma correção que uma pessoa ouviu
        // vale mais que uma conta que só viu a duração. E só se o estado ainda
        // é 0, para não sobrepor um valor aprendido que chegou primeiro.
        if (!aprendidoRef.current) {
          const provavel = autoOffsetParaCues(res.synced, envelope.durationSeconds ?? 0);
          if (provavel !== 0) setOffset((prev) => (prev === 0 ? provavel : prev));
        }
        availabilityRef.current?.(Boolean(res.found && (res.synced.length || res.plain)));
      } catch {
        if (cancelled) return;
        // Uma falha de REDE é a mesma classe: tente de novo antes de desistir.
        if (tentativa < 2) {
          await new Promise((r) => setTimeout(r, 400 * (tentativa + 1)));
          if (cancelled) return;
          return buscar(tentativa + 1);
        }
        setLyrics({ found: false, synced: [], plain: '' });
        availabilityRef.current?.(false);
      }
    };

    // O spinner para quando a ÚLTIMA tentativa termina, não na primeira: a
    // recursão fica dentro desta promessa, então um único `finally` cobre as
    // duas tentativas sem precisar contar em dois lugares.
    void buscar().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
    // `durationSeconds` belongs here even though `id` usually implies it: the
    // envelope's duration is filled in by a later enrichment, so the first
    // render can carry 0 and the real length arrives without `id` changing.
    // Lyrics matching is duration-sensitive — LRCLIB returns per-RECORDING
    // timings, and two versions of one song can differ by tens of seconds — so
    // fetching on a stale 0 silently pins the wrong version's cues.
    //
    // THREE FIELDS, NOT THE WHOLE ENVELOPE — the lint rule wants `envelope`
    // and that would be wrong: the object identity changes on every enrichment
    // (artwork, provider config, resolved artist), and each new identity would
    // refetch lyrics that have not changed. Suppressed deliberately rather than
    // left as a standing warning, because a warning nobody can action is one
    // more line of noise between a real one and the person reading it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envelope.id, envelope.title, envelope.durationSeconds]);

  // The last line whose timestamp has passed is the one being sung.
  //
  // ⚠️ VIA A FUNÇÃO COMPARTILHADA, e não um `reduce` aqui: a mesma pergunta
  // era respondida em dois lugares (aqui e no karaokê) e a daqui não sabia
  // parar num cue corrompido. `indiceDaLinhaAtiva` devolve −1 na introdução,
  // que é resposta e não falha — ninguém está cantando antes do primeiro verso.
  const posCorrigida = correctedPosition(positionSeconds, offset);
  const activeIndex = lyrics?.synced.length
    ? indiceDaLinhaAtiva(lyrics.synced, posCorrigida)
    : -1;

  useEffect(() => {
    // ONLY THE SCROLLING SHEET SCROLLS.
    //
    // In windowed mode the strip is already showing the active line — the
    // slice does the work — and `scrollIntoView({block:'center'})` would
    // instead scroll the nearest scrollable ANCESTOR to centre it, dragging
    // the whole player up on every lyric line. Advancing text that yanks the
    // page under your thumb is worse than no lyrics at all.
    if (lineWindow) return;
    activeRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [activeIndex, lineWindow]);

  if (loading) return <p className="py-8 text-center text-sm text-zinc-500">{t('common.loading')}</p>;

  if (!lyrics?.found || (!lyrics.synced.length && !lyrics.plain)) {
    return (
      <p className="py-8 text-center text-sm text-zinc-500">
        {t(chaveDoVazio(lyrics?.disponivel))}
      </p>
    );
  }

  // ⚠️ A FOLHA É DE OUTRA GRAVAÇÃO? Então não sincroniza — mostra o texto.
  //
  // A REGRA É DO FUNDADOR: *"prefiro esconder, mas só se não for possível
  // arrumar"*. Quando os cues ultrapassam o vídeo por mais do que um
  // deslocamento pode corrigir (meio minuto, o limite que `syncOffset.ts` e
  // `sync_store._clamp` já aplicam), o `.lrc` não é desta gravação e
  // `autoOffset` ABSTÉM-SE de propósito.
  //
  // MEDIDO, os casos por nome: "Deuces Are Wild" (vídeo 152s, letra até 202s),
  // "Biquini Cavadão - Me chama" (135s / 185s), "Romeo and Juliet | Radio 2
  // Piano Room" (215s / 288s).
  //
  // ⚠️ DEGRADA, NÃO ESCONDE. O texto corrido sem tempo ainda serve para ler e
  // é honesto; esconder letra que existe seria pior. Pintar uma palavra na hora
  // errada é o único resultado que não se aceita, e é só esse que isto remove.
  //
  // ⚠️ E NÃO HÁ LIMIAR NOVO AQUI, de propósito: reaproveita o que a plataforma
  // já decidiu. O degrau de esconder de verdade (letra curta demais para o
  // vídeo — um programa de entrevista com uma faixa dentro) precisa de um corte
  // que a amostra medida ainda não calibra, e fixar um número em 3 casos seria
  // overfit (`decisoes-medidas §4.74`).
  const deOutraGravacao =
    lyrics.synced.length > 0 &&
    folhaDeOutraGravacao(
      Math.max(...lyrics.synced.map((l) => l.time).filter(Number.isFinite)),
      envelope.durationSeconds ?? 0,
    );

  if (lyrics.synced.length && !deOutraGravacao) {
    // A PHONE GETS A FIXED STRIP, not the whole sheet. Slicing here rather
    // than hiding lines with CSS keeps the DOM small and, more importantly,
    // keeps the strip a constant height so the transport controls beneath it
    // never move while the song plays.
    const win = lineWindow
      ? lyricWindow(lyrics.synced.length, activeIndex, lineWindow)
      : { start: 0, end: lyrics.synced.length };
    const lines = lyrics.synced.slice(win.start, win.end);
    return (
        // ⚠️ AS BORDAS NÃO SE DISSOLVEM MAIS — pedido directo do fundador:
        // *"remova o gradiente escuro que tem na primeira e ultima palavra das
        // lyrics"*.
        //
        // Havia aqui um `mask-image` que desvanecia a primeira e a última
        // linha da janela, com o argumento de que um corte duro faz o texto
        // "pular" a cada verso. O desvanecer resolvia isso escurecendo texto
        // LEGÍVEL — e numa janela de 3 linhas num telefone, duas das três
        // ficavam meio apagadas. A legibilidade ganha do efeito.
        //
        // Apagado, e não comentado: estilo morto num `style` inline é a
        // primeira coisa que alguém volta a ligar "para ver se melhora".
        <div
          className={
            lineWindow ? 'space-y-2 py-2 text-center' : 'space-y-3 py-4 text-center'
          }
        >
        {lines.map((line, offsetIndex) => {
          const i = win.start + offsetIndex;
          return (
            <p
              key={`${line.time}-${i}`}
              ref={i === activeIndex ? activeRef : undefined}
              className={
                i === activeIndex
                    ? // A LINHA ATUAL É O CENTRO DE GRAVIDADE, e o âmbar é o que a
                      // separa das vizinhas sem precisar de caixa nem de barra:
                      // a cor do letreiro de Star Wars, pedida por nome. Sobre
                      // o fundo zinc-950 passa de 4.5:1 de contraste.
                    // the only one a singer can read at a glance.
                    lineWindow
                      ? 'text-lg font-semibold leading-snug text-amber-300'
                      : 'text-lg font-semibold text-amber-300'
                  : lineWindow
                    ? 'text-sm leading-snug text-zinc-500'
                    : 'text-base text-zinc-500'
              }
              // ⚠️ A LINHA INTEIRA ACENDE DE UMA VEZ — sem varredura.
              //
              // PEDIDO DIRETO DO FUNDADOR: *"quando as letras estao sendo
              // exibidas elas vao sendo coloridas aos poucos, eu quero que a
              // frase atual seja colorida, mas nao quero letras graduais"*.
              //
              // O que havia aqui era um gradiente preso ao `background-size`
              // que percorria as palavras conforme a posição andava. A medição
              // que o motivou continua verdadeira — um `.lrc` marca onde a
              // LINHA começa, e ela dura 3,55s de mediana — mas a conclusão
              // era minha, não dele: a resposta para "a letra fica parada" não
              // precisava ser pintar palavra por palavra.
              //
              // O âmbar da linha ativa vem do `className` acima
              // (`text-amber-300`), que é a mesma decisão de cor de sempre e
              // não depende de `background-clip: text` — então some junto a
              // armadilha do texto invisível num WebView que ignore o clip
              // (`decisoes-medidas §4.85`).
            >
              {line.text || '♪'}
            </p>
          );
        })}
      </div>
    );
  }

  // PLAIN LYRICS — no timing, so no active line to follow.
  //
  // THE REPORTED BUG was the HEIGHT, not the words. "Você Roubou Meu Vídeo
  // Cassete" has `synced=0, plain=true`, and this branch ignored `lineWindow`
  // and returned one unbounded `<p>`. In the phone strip's slot — no `max-h`,
  // no scroller — that dumped the whole sheet down the page and pushed the
  // transport controls off the bottom.
  //
  // THE FIRST FIX WENT TOO FAR and was reported straight back: it replaced the
  // words with a "tap to read" line, so a song whose lyrics we plainly have
  // showed none. That reasoning — "without timestamps we cannot say which line
  // is being sung" — argues against HIGHLIGHTING a line, not against showing
  // the words. It also made this app the odd one out: `hearqa-karaoke`'s
  // `LyricsStage` falls back to `lyrics.plain`, and `hearqa-website`'s own
  // `LyricsPanel` renders it directly. Three apps, one rule again.
  //
  // So: the words, in a box the size of the synced strip (measured ~84px for
  // three lines; `max-h-24` is 96px), scrolling inside itself. The controls
  // cannot move whether or not a song has timing, which is the property the
  // original report was really about.
  // ⚠️ O TEXTO PODE VIR DOS CUES, quando não há `plain`.
  //
  // Uma folha de outra gravação cai aqui, e algumas delas têm tempo mas NÃO
  // têm texto corrido — então renderizar `lyrics.plain` deixaria a caixa
  // vazia, que é o pior dos três degraus: a pessoa vê um espaço em branco onde
  // havia letra. As palavras dos cues são as mesmas; só os tempos não servem.
  const corrido = lyrics.plain || lyrics.synced.map((l) => l.text ?? '').join('\n');

  if (lineWindow) {
    return (
      <div className="max-h-24 overflow-y-auto py-2">
        <p className="whitespace-pre-wrap text-center text-sm leading-snug text-zinc-400">
          {corrido}
        </p>
      </div>
    );
  }

  return (
    <p className="whitespace-pre-wrap py-4 text-center text-base leading-relaxed text-zinc-400">
      {corrido}
    </p>
  );
}
