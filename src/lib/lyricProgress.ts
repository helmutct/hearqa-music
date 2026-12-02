/**
 * Qual linha da letra está a ser cantada.
 *
 * ⚠️ ESTE MÓDULO JÁ TEVE A VARREDURA, e ela foi REMOVIDA a pedido do fundador:
 * *"quando as letras estao sendo exibidas elas vao sendo coloridas aos poucos,
 * eu quero que a frase atual seja colorida, mas nao quero letras graduais"*.
 *
 * Saíram `progressoNaLinha` e `duracaoDaLinha` — com `SECONDS_PER_CHAR`, o
 * teto medido em 494 pausas instrumentais, e os seus oito testes. A medição
 * que as motivou continua no registo (`decisoes-medidas §4.73` e `§4.85`): um
 * `.lrc` marca onde a LINHA começa e ela dura **3,55s de mediana**. O que
 * mudou foi a resposta a esse facto, e ela era minha, não dele.
 *
 * Fica o que o painel usa: qual linha está activa.
 */

/** Uma linha sincronizada, como o servidor a entrega. */
export interface CueDeLetra {
  time: number;
  text?: string;
}

/**
 * A última linha cujo instante já passou, ou −1 na INTRODUÇÃO.
 *
 * ⚠️ O −1 É RESPOSTA, NÃO FALHA: antes do primeiro verso ninguém está cantando,
 * e marcar uma linha como ativa ali seria mentir. Medido no karaokê, a
 * introdução dura **18,7s de mediana** (29,0s em Thunderstruck).
 */
export function indiceDaLinhaAtiva(synced: readonly CueDeLetra[], positionSeconds: number): number {
  let ativa = -1;
  for (let i = 0; i < synced.length; i += 1) {
    const t = synced[i]?.time;
    if (Number.isFinite(t) && t <= positionSeconds) ativa = i;
    else if (Number.isFinite(t)) break;
  }
  return ativa;
}
