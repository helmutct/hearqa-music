'use client';

/**
 * The square under the player: a real music video when there is one, the
 * artwork card otherwise.
 *
 * THE ASK: "some videos (not all, the smaller part) has official video (some
 * official clipe). i guess would be nice if we could identify them to show the
 * video instead of the photo card (poster) for these videos."
 *
 * Exactly the smaller part, and it is now identifiable: the backend already
 * classified every result to RANK it (a real clip outranks a frozen-image
 * upload) and threw the verdict away. Measured over the stored catalogue, ~7%
 * are `official_video` once the classifier reads Portuguese and Spanish title
 * conventions as well as English.
 *
 * WHY NOT ALWAYS SHOW THE IFRAME. For the other ~93% the "video" is a single
 * still image encoded for four minutes. Stretching that into a video frame is
 * strictly worse than the artwork card: same picture, lower resolution, letter-
 * boxed, and it costs a visible loading flash. So the artwork stays the default
 * and the video is the exception, which is also the founder's framing.
 *
 * The iframe itself belongs to `YouTubeAdapter` — it outlives this component,
 * survives navigation, and must never be unmounted to hide it (YouTube stops
 * playback when its iframe has no layout box). This only OFFERS a slot; see
 * `videoStage.ts`.
 */

import { useEffect, useRef } from 'react';

import { mountsVideoFrame, type MediaEnvelope } from '../lib/types';
import { claimVideoStage } from '../player/videoStage';
import { Artwork } from './Artwork';

export function VideoOrArtwork({
  envelope,
  className,
  frameAspect,
}: {
  envelope: MediaEnvelope;
  className?: string;
  /** A PROPORÇÃO DO QUADRO, decidida por `playerLayout` e aplicada nos DOIS
   *  ramos: 16:9 num vídeo, 1:1 numa capa. Antes só o vídeo a recebia, e a
   *  capa quadrada aparecia dentro de um quadro widescreen com tarjas. */
  frameAspect?: string;
}) {
  const slotRef = useRef<HTMLDivElement>(null);
  // MOSTRA O VÍDEO SEMPRE QUE HOUVER UM, e não só quando o rótulo disser.
  //
  // Era `isOfficialVideo`, e a régua de 7% que justificava isso não existe:
  // medido na tabela, `version` estava ausente em 6.102 de 6.102 linhas e
  // `artwork` em 6.102 de 6.102. Ou seja, a alternativa nunca foi "capa do
  // álbum" — era o gradiente de placeholder do `Artwork`, com o clipe de
  // verdade escondido atrás dele.
  const showVideo = mountsVideoFrame(envelope);

  useEffect(() => {
    if (!showVideo) return;
    const el = slotRef.current;
    if (!el) return;
    const soltar = claimVideoStage(el);
    // ⚠️ SOLTAR AQUI É OBRIGATÓRIO, e a versão anterior deste comentário dizia
    // o contrário — por um motivo que era metade da verdade.
    //
    // É certo que MOVER UM IFRAME NO DOM FAZ O NAVEGADOR RECARREGÁ-LO. Mas o
    // `mount` do YouTube fica DENTRO deste `<div>`, que é do React: quando a
    // tela fecha, o React remove o `<div>` e o iframe vai junto. E sair do
    // documento não recarrega o iframe — DESTRÓI o browsing context dele, o
    // que para a música de vez.
    //
    // MEDIDO no aparelho do fundador com este efeito SEM limpeza: tocando
    // "Greedy", um toque no chevron e o `dumpsys audio` do processo ia de
    // `state:started` para `state:stopped`, sem voltar.
    //
    // Soltar devolve o mount ao `document.body` ANTES de o React desmontar
    // este `<div>`: o iframe continua no documento, encolhido a 1x1 pelo
    // `HIDDEN_CSS`. Um recarregamento seria ruim; ser destruído é pior, e é o
    // que acontecia. A posição tocada continua em `positionSeconds`, então o
    // caminho de retomada já existente cobre o resto.
    return soltar;
  }, [showVideo, envelope.id]);

  if (!showVideo) {
    // A PROPORÇÃO NÃO VAI PARA A CAPA, de propósito: `Artwork` já usa `style`
    // para o gradiente do placeholder, e sobrescrever apagaria o fundo de toda
    // faixa sem imagem. A capa é quadrada pela classe que o chamador passa —
    // `frameAspect('square')` devolve `1 / 1`, que é o que o Tailwind já fazia.
    return (
      <Artwork
        src={envelope.artwork}
        seed={envelope.id}
        alt={envelope.title}
        // A CAPA É QUADRADA, e a classe diz isso ao layout. `Artwork` já usa
        // `style` para o gradiente do placeholder, então a proporção vai pela
        // className — sobrescrever `style` apagaria o fundo de toda faixa sem
        // imagem.
        className={`aspect-square ${className ?? ''}`}
      />
    );
  }

  return (
    // `relative` is what keeps the iframe's `inset:0` resolving against THIS
    // box. Without a positioned ancestor it resolves against the viewport,
    // which is how a 1x1 mount once became a full-screen iframe over the app.
    <div
      ref={slotRef}
        style={frameAspect ? { aspectRatio: frameAspect } : undefined}
      className={`relative overflow-hidden bg-black ${className ?? ''}`}
      // The artwork it replaces carries the title; the video is decorative here
      // because the same information is in the heading below it.
      aria-hidden="true"
    />
  );
}
