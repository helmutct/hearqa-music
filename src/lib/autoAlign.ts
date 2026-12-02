/**
 * O único deslocamento de letra que se PROVA, em vez de se adivinhar.
 *
 * O PROBLEMA GERAL
 * ================
 * Os cues de um `.lrc` estão ancorados a UMA gravação-mestre. Uploads do
 * YouTube dessa mesma gravação cortam ou enchem a entrada de forma diferente —
 * medido no karaokê, as durações de um mesmo título espalham-se por 40s a 198s.
 * Toda música está exposta, então um conserto para uma música é inútil: a
 * regra tem de ser geral ou é overfit.
 *
 * O QUE NÃO SE DETECTA, E NÃO SE PODE ADIVINHAR
 * =============================================
 * Quando os cues acabam ANTES do vídeo, os segundos sobrando são ou um outro
 * (correto — não mexer) ou enchimento na frente (errado — deslocar). Nem a API
 * do YouTube nem o LRCLIB dizem qual, e a duração total não distingue:
 * enchimento na frente e no fim somam igual. Qualquer fórmula aqui seria chute
 * em cima das músicas que já funcionam.
 *
 * O QUE SE DETECTA
 * ================
 * Se o último cue cai DEPOIS de o áudio acabar, as palavras provadamente duram
 * mais que a gravação que as contém. A única correção é puxá-las para trás, no
 * mínimo pelo excedente. É aritmética, e não pode disparar num par correto.
 *
 * MEDIDO NESTE BANCO, com zero cota do YouTube (as 1.770 faixas de
 * `HOME#SONG`, que guardam título e duração juntos). De 27 faixas com letra
 * sincronizada: **24 cabem (89%), 2 são arrumáveis por esta regra, 1 é de outra
 * gravação**. As duas arrumáveis, por nome:
 *
 *     Romeo and Juliet | Radio 2 Piano Room   vídeo 215s, cues até 288s
 *     Biquini Cavadão - Me chama              vídeo 135s, cues até 185s
 *
 * ⚠️ PORTADO DE `hearqa-karaoke/src/lib/autoAlign.ts`, e não importado: são
 * três pacotes npm independentes sem workspace, uma duplicação já autorizada
 * por `check-shared-drift.mjs`. As cópias são permitidas; um SINAL divergente
 * não é — foi exactamente esse o defeito de `decisoes-medidas §4.71`.
 */

/** Um excedente pequeno é arredondamento normal da duração que nos deram. */
const ROUNDING_TOLERANCE_SECONDS = 1;

/**
 * Além disto, o excedente não é desalinhamento — é OUTRA GRAVAÇÃO.
 *
 * ⚠️ ISTO NÃO É UM NÚMERO QUE EU ESCOLHI: é o mesmo limite que `syncOffset.ts`
 * e `sync_store._clamp` já aplicam, com a razão escrita lá — *"a cue sheet off
 * by more than half a minute is the WRONG cue sheet, not a nudge-able one"*.
 *
 * E foi um TESTE que me obrigou a reconhecê-lo: eu havia classificado as duas
 * faixas medidas (excedentes de 50s e 73s) como "arrumáveis por aritmética", e
 * a asserção do efeito ficou vermelha porque `correctedPosition` truncava o
 * −50 para −30 — o último verso continuava fora do vídeo. Devolver um valor
 * que o clamp vai cortar em silêncio é pior que devolver 0: finge conserto.
 *
 * Então acima do limite esta regra ABSTÉM-SE, e o caso passa a ser o de
 * esconder (o passo 3), que é a regra que o fundador deu para ele.
 */
const WRONG_SHEET_SECONDS = 30;

/**
 * O offset a aplicar, em segundos, na convenção da plataforma: **positivo
 * atrasa as palavras, negativo adianta** — o sinal que `sync_store.py` define e
 * que `correctedPosition` implementa.
 *
 * Aqui é sempre ≤ 0 (esta regra só sabe adiantar, nunca atrasar) e exactamente
 * 0 quando nada é provável.
 *
 * @param lastCueSeconds       o instante do último cue sincronizado
 * @param videoDurationSeconds a duração do upload que está realmente a tocar
 */
export function autoOffset(lastCueSeconds: number, videoDurationSeconds: number): number {
  if (!(videoDurationSeconds > 0)) return 0;
  const overrun = lastCueSeconds - videoDurationSeconds;
  if (overrun <= ROUNDING_TOLERANCE_SECONDS) return 0;
  // Acima de meio minuto a folha é de outra gravação: abster-se, não fingir.
  if (overrun > WRONG_SHEET_SECONDS) return 0;
  // Duas decimais: o relógio de posição anda a 250ms, então mais fino é ruído.
  return -Math.round(overrun * 100) / 100;
}

/**
 * A folha de cues é de OUTRA gravação, por prova e não por suspeita?
 *
 * Separado de `autoOffset` porque são duas perguntas: *"quanto deslocar?"* e
 * *"vale a pena deslocar?"*. Esta é a que o desvio para texto consome, e cobre
 * só o caso PROVADO — os cues ultrapassam o vídeo por mais do que um
 * deslocamento pode corrigir.
 *
 * ⚠️ E O CASO OPOSTO — letra CURTA demais para o vídeo — NÃO ESTÁ AQUI, E NÃO
 * VAI ESTAR. Era o passo que faltava do plano, e a medição matou-o.
 *
 * Medidas 222 faixas com letra sincronizada E duração do vídeo (pareadas sem
 * uma única chamada de rede, recalculando a chave do cache), a cobertura
 * mediana é **0,92**. As de cobertura mais baixa, por nome:
 *
 *     0,31  Layla (423s)                  o coda de piano de 3 minutos
 *     0,45  Haja O Que Houver             intro/outro longos
 *     0,65  Romeo and Juliet (ao vivo)    idem
 *     0,65  Táxi Lunar | Uma Geral do Azevedo   <- o único vídeo ERRADO
 *
 * **Cobertura baixa não quer dizer letra errada** — quer dizer instrumental, e
 * esse é precisamente o caso que `autoOffset` já se recusa a adivinhar. Testados
 * os cortes 0,30 / 0,40 / 0,50 / 0,65, **todos escondem Layla primeiro**, cuja
 * letra está perfeitamente certa. Não existe corte que apanhe a entrevista sem
 * esconder a Layla, então o sinal não existe e o degrau não se constrói.
 * (`decisoes-medidas §4.76`.)
 */
export function folhaDeOutraGravacao(
  lastCueSeconds: number,
  videoDurationSeconds: number,
): boolean {
  if (!(videoDurationSeconds > 0)) return false;
  return lastCueSeconds - videoDurationSeconds > WRONG_SHEET_SECONDS;
}

/**
 * O offset provável para uma folha de cues inteira, ou 0.
 *
 * Existe para que o painel não tenha de saber que o último cue é o que importa:
 * ele tem a lista, esta função tem a regra. `synced` pode vir vazia (letra só
 * em texto corrido) ou desordenada — o LRCLIB devolve ordenado, mas o
 * `_parse_lrc` do servidor é que garante isso, e um painel não deve depender de
 * um detalhe de outro processo.
 */
export function autoOffsetParaCues(
  synced: readonly { time: number }[],
  videoDurationSeconds: number,
): number {
  if (!synced.length) return 0;
  let ultimo = -Infinity;
  for (const cue of synced) {
    if (Number.isFinite(cue.time) && cue.time > ultimo) ultimo = cue.time;
  }
  if (!Number.isFinite(ultimo)) return 0;
  return autoOffset(ultimo, videoDurationSeconds);
}
