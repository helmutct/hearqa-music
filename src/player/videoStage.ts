/**
 * Where the YouTube iframe is allowed to be VISIBLE.
 *
 * WHY THIS IS A MODULE AND NOT A PROP
 * ===================================
 * The iframe is created by `YouTubeAdapter` outside React, lives as long as the
 * track does, and survives navigation. A React component cannot own it — but a
 * component IS the only thing that knows where the artwork card currently is.
 * So the adapter keeps ownership of the element and this module brokers the one
 * question between them: is there a slot on screen right now, and where.
 *
 * WHY VISIBILITY IS OPT-IN, PER TRACK
 * ===================================
 * Measured over the stored catalogue, ~7% of results are real music videos
 * (`version === 'official_video'`); the rest are a still image with sound, and
 * showing a 384px frozen JPEG stretched into a video frame is worse than the
 * artwork card it replaced. So the default stays exactly as it was — a 1x1
 * off-screen mount — and the stage is claimed only for the minority that have
 * something to show.
 *
 * THE BUG THIS MUST NOT REINTRODUCE, and it is why the geometry is written
 * defensively. `createMount` used to be `position:absolute;inset:0;100%x100%`
 * on the reasoning that "the UI layer positions it via CSS" — a container that
 * was never built. With no positioned ancestor, `inset:0` resolved against the
 * VIEWPORT: measured on production, a 1146x749 iframe covering the whole app,
 * every `nav` gone, and every tap landing on YouTube. Here the mount is only
 * ever sized to a slot that is measurably ON SCREEN, and releasing the stage
 * restores the 1x1 geometry rather than merely hiding it.
 */

type Slot = { el: HTMLElement } | null;

let slot: Slot = null;
const listeners = new Set<(slot: Slot) => void>();

/**
 * Offer a container as the video stage. Returns a release function.
 *
 * The LAST claim wins, and releasing a stale claim is a no-op — two surfaces
 * can be mounted mid-transition (the full player opening over the mini bar) and
 * the loser must not tear down the winner's slot on unmount.
 */
export function claimVideoStage(el: HTMLElement): () => void {
  const mine = { el };
  slot = mine;
  listeners.forEach((fn) => fn(slot));
  return () => {
    if (slot !== mine) return;
    slot = null;
    listeners.forEach((fn) => fn(null));
  };
}

export function currentVideoStage(): Slot {
  // UM PALCO CUJO ELEMENTO SAIU DO DOM NÃO É UM PALCO.
  //
  // ⚠️ ESTE COMENTÁRIO DIZIA O CONTRÁRIO DO CÓDIGO, e a contradição custou um
  // defeito. Ele afirmava que `VideoOrArtwork` "deliberadamente NÃO solta o
  // palco ao desmontar" — e `VideoOrArtwork` solta (`return soltar`), desde o
  // commit "minimizar nao para nem pula a musica". Os dois consertos brigam:
  //
  //     bddb0c0f  parou de soltar   (consertou o RECOMEÇO)
  //     1a6b80ee  voltou a soltar   (consertou a MÚSICA MORRER, e o recomeço
  //                                  voltou — "ser destruído é pior que
  //                                  recarregar")
  //
  // Soltar continua certo: sem isso o React remove o `<div>` com o iframe
  // dentro e o browsing context é DESTRUÍDO, o que não tem retomada possível.
  // O recarregamento tem — e quem a faz é `retomar()` no adaptador, agora sem
  // perder a corrida contra o próprio poll (`decisoes-medidas §4.82`).
  //
  // O custo que fica é este: quando a tela fecha, o `slot` fica apontando para
  // um `<div>` fora da página.
  //
  // Resolvido AQUI e não no componente: quem pergunta "onde é o palco?"
  // precisa de uma resposta verdadeira agora. Um elemento destacado devolve
  // `null` — o mesmo caminho de "não há palco" — e o mount volta ao seu 1x1
  // fora da tela em vez de ficar preso num nó órfão.
  //
  // `typeof document` porque os testes rodam em `node --test`, sem DOM.
  if (slot && typeof document !== 'undefined' && !document.contains(slot.el)) {
    slot = null;
  }
  return slot;
}

/** Told whenever the stage is claimed or released. Returns an unsubscribe. */
export function onVideoStageChange(fn: (slot: Slot) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
