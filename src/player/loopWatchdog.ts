/**
 * Uma faixa que REBOBINA sozinha está em loop — e a fila tem de sair dela.
 *
 * O RELATO DO FUNDADOR
 * ====================
 *   "cliquei em sertanejo, abriu um short do youtube, nao um video normal,
 *    (telefone mudo), comecou a tocar o tal short, mas nao saiu dele, entrou
 *    em repeat infinito"
 *
 * O QUE É UM SHORT, e por que ele escapa de tudo que já existe: é um formato
 * próprio do YouTube — vertical, até 3 minutos — e o player o faz RECOMEÇAR
 * ao chegar no fim, em vez de parar. O ouvinte fica preso na mesma faixa para
 * sempre.
 *
 * ⚠️ AS GUARDAS QUE JÁ EXISTEM NÃO PEGAM ISSO, e é por isso que este arquivo
 * é novo em vez de uma linha em outro:
 *
 *   `bufferWatchdog`        vigia quem não CARREGA. O Short carrega bem.
 *   `endedEhFimDeVerdade`   julga um ENDED que chegou. Aqui não chega —
 *                           `endedEhFimDeVerdade(61, 61)` devolveria `true` e
 *                           a fila teria avançado, e ela não avançou.
 *
 * ⚠️ O SINAL É A REBOBINADA, NÃO A DURAÇÃO. Um piso de duração seria a régua
 * que este projeto passou a sessão removendo: um Short vai até 3 minutos e
 * "Her Majesty" dos Beatles tem 23 segundos legítimos. Nenhum número separa
 * os dois. Já "a posição voltou sozinha" é um FATO sobre esta reprodução, não
 * uma opinião sobre o repertório — vale para punk de 90s e para khyal de 45
 * minutos sem número nenhum.
 *
 * ⚠️ E TRÊS COISAS REBOBINAM LEGITIMAMENTE, todas excluídas:
 *
 *   o ouvinte arrastou a barra      -> `seek` carimba o relógio
 *   `repeatMode === 'one'`          -> ele PEDIU para repetir
 *   o iframe recarregou             -> volta perto de zero E passa por
 *                                      UNSTARTED; ver `minimizeDoesNotSkip`
 */

/** Quanto a posição precisa voltar para ser rebobinada, e não jitter. */
const RECUO_MINIMO_S = 3;

/** Janela após um `seek` em que uma rebobinada é do OUVINTE, não do player. */
export const APOS_SEEK_MS = 1500;

export interface EstadoDoLoop {
  /** A maior posição vista nesta reprodução. */
  pico: number;
  /** `Date.now()` do último `seek` deliberado. */
  seekEm: number;
}

export function novoEstado(): EstadoDoLoop {
  return { pico: 0, seekEm: 0 };
}

/**
 * `true` quando esta atualização de tempo é uma faixa recomeçando sozinha.
 *
 * Muta `estado.pico`, porque o pico é justamente o que torna a rebobinada
 * detectável: sem ele, cada tique é só um número solto.
 */
export function ehLoop(
  estado: EstadoDoLoop,
  posicao: number,
  duracao: number,
  opcoes: { repeatOne: boolean; agora: number },
): boolean {
  if (!Number.isFinite(posicao) || posicao < 0) return false;

  const recuou = posicao <= estado.pico - RECUO_MINIMO_S;
  estado.pico = Math.max(estado.pico, posicao);

  if (!recuou) return false;
  // O ouvinte pediu para repetir — não é defeito, é a função.
  if (opcoes.repeatOne) return false;
  // O ouvinte arrastou a barra.
  if (opcoes.agora - estado.seekEm < APOS_SEEK_MS) return false;
  // ⚠️ SÓ CONTA COMO LOOP SE CHEGOU PERTO DO FIM ANTES DE VOLTAR. Um
  // recarregamento de iframe no MEIO da faixa também volta a zero, e aquele
  // caso já tem dono (`endedEhFimDeVerdade`); tratá-lo aqui daria dois
  // remédios para o mesmo sintoma, que é como este projeto já criou duas
  // regras divergentes para a mesma pergunta.
  if (duracao > 0 && estado.pico < duracao - RECUO_MINIMO_S) return false;

  return true;
}
