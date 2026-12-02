/**
 * O que um clique na moldura do vídeo significa.
 *
 * ⚠️ O DEFEITO, relatado pelo fundador: *"cliquei na tela com o mouse e nao
 * pausou"*. Tinha razão e a causa não era a que eu tinha suposto — não havia
 * atalho partido nenhum. **Clicar no vídeo nunca pausou**: `VideoOrArtwork`
 * não tem `onClick`, e a única coisa ligada à moldura era `alternar()`, que
 * mostra e esconde os controlos.
 *
 * ⚠️ E É POR ISSO QUE ISTO É UMA DECISÃO E NÃO UM `onClick`. O toque já estava
 * ocupado. Pôr pausar por cima dele trocaria um defeito por outro: no
 * telemóvel, onde não há rato para passar por cima, esse toque é a ÚNICA forma
 * de chamar os controlos de volta.
 *
 * A REGRA, escolhida pelo fundador: **cada superfície fica com o gesto nativo
 * dela.**
 *
 *   rato      mover já mostra os controlos, então o clique fica livre
 *             1 clique  -> pausa      2 cliques -> expande
 *   toque     não há hover: o toque tem de continuar a chamar os controlos
 *             1 toque   -> controlos  2 toques  -> pausa
 *
 * É o que as duas versões do YouTube fazem, cada uma no seu sítio — e a razão
 * de elas diferirem é esta mesma.
 *
 * Puro, como `shortcuts.ts` e `swipe.ts`: a tabela inteira é testável sem DOM
 * e sem player.
 */

import type { InputMode } from '../lib/nav/inputMode';

export type AccaoDoClique = 'pausar' | 'controlos' | 'expandir' | null;

/**
 * @param cliques  1 para um clique, 2 para o segundo de um duplo
 * @param modo     o `inputMode` vivo — quem decide qual das duas tabelas vale
 * @param noQuadro `false` quando o clique caiu num CONTROLO sobre o vídeo
 */
export function accaoDoCliqueNoVideo(
  cliques: number,
  modo: InputMode,
  noQuadro: boolean,
): AccaoDoClique {
  // ⚠️ UM CLIQUE NUM CONTROLO NÃO É UM CLIQUE NO VÍDEO, e esta guarda é a
  // mesma lição que `propsDoQuadro` já carrega, paga por um defeito no
  // `hearqa-tv`: um toque num botão da barra borbulha até à moldura, e sem
  // isto **cada acção da barra pausaria a música**.
  if (!noQuadro) return null;

  // O TOQUE E O D-PAD PARTILHAM A TABELA, e não por economia: num televisor
  // também não há hover, então o problema é o mesmo e a resposta também.
  const semHover = modo === 'touch' || modo === 'remote';

  if (semHover) {
    // Sem hover o primeiro toque TEM de chamar os controlos — é a única porta.
    return cliques >= 2 ? 'pausar' : 'controlos';
  }
  // Com rato, mover já acorda os controlos (`onPointerMove` -> `acordar`), e o
  // clique fica livre para a acção que o ouvinte espera dele.
  return cliques >= 2 ? 'expandir' : 'pausar';
}
