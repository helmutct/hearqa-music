/**
 * O rótulo de um botão de ícone, para o leitor de ecrã E para o rato.
 *
 * ⚠️ O DEFEITO, apontado pelo fundador sobre o player: *"os botões precisam de
 * hints (tooltip) pra serem mais intuitivos"*. Estava certo — o cabeçalho do
 * player tem seis botões e TODOS são glifos de 20px sem uma palavra: fechar,
 * voz, coração, guardar, letra, fila, expandir. Cada um já tinha um
 * `aria-label` com o texto exacto, nas 3 línguas — só que um `aria-label` é
 * invisível para quem vê o ecrã. A informação existia e não chegava a ninguém
 * com olhos.
 *
 * ⚠️ `title` NATIVO, E NÃO UM COMPONENTE DE TOOLTIP, e a escolha é deliberada:
 *
 *   - o texto JÁ EXISTE e já está traduzido — um tooltip próprio não
 *     acrescentaria uma palavra, só posicionamento;
 *   - esta tela tem `backdrop-filter`, que torna um ancestral o bloco
 *     contentor de qualquer `position:fixed` descendente e RECORTA camadas —
 *     é a armadilha que obrigou o `TrackMenu` e o `AddToPlaylistSheet` a
 *     serem portalados. Um tooltip posicionado à mão cairia nela;
 *   - no telefone não há hover, e um tooltip ali é peso morto.
 *
 * O que o nativo não faz é aparecer no foco do teclado nem ser estilizável.
 * Se um dia for preciso, o sítio de mudar é este — e todos os botões mudam
 * juntos, que é a razão de isto ser uma função e não um atributo copiado.
 *
 * ⚠️ E O PONTO É OS DOIS SAÍREM DA MESMA STRING. Escrever `aria-label` e
 * `title` à mão em cada botão é a lista que se edita em dois sítios: um
 * rótulo muda, o outro fica, e a dica passa a mentir sobre o que o botão faz.
 */
export function hint(label: string): { 'aria-label': string; title: string } {
  return { 'aria-label': label, title: label };
}
