/**
 * O que ESTA fila é, dito no topo dela.
 *
 * O PEDIDO, do fundador: *"na lista de musicas do playlist eu gostaria de ter
 * titulo da playlist, que foi o que eu pedi: se pedi 'toca raul seixas'
 * deveria ser 'raul seixas e similares' ou algo assim"*.
 *
 * A folha dizia só "Fila", que é o NOME DA GAVETA e não do conteúdo. Depois de
 * rolar três telas de faixas ninguém lembra se aquilo veio de uma busca, de uma
 * estação ou de um álbum — e a informação existia o tempo todo em
 * `state.station.seed`.
 *
 * A PRÁTICA DOS APPS GRANDES é nomear pela FONTE, não pela primeira faixa:
 * Spotify escreve "Rádio de <artista>", o YouTube Music "Estação de <artista>",
 * a Apple "<artista> Station". Todos põem a semente no título e deixam claro
 * que o resto é parecido. Seguimos a mesma forma — `Estação · Raul Seixas` —
 * em vez de inventar uma terceira.
 *
 * ⚠️ NÃO É `envelope.title`. A faixa que toca muda a cada 3 minutos; o título
 * da fila não pode mudar junto, senão ele deixa de responder "de onde veio
 * isto?" — que é a única pergunta que ele existe para responder.
 *
 * ⚠️ E NÃO É `envelope.subtitle`. Num upload do YouTube esse campo é o CANAL, e
 * já custou caro: uma estação semeada com o canal "Vintage Club" encheu a fila
 * de vallenato colombiano. O `seed` é o que a PESSOA pediu.
 *
 * Puro e sem React, como o resto das decisões deste app — testável quadro a
 * quadro sem DOM (`node --test`, sem harness).
 */

export interface QueueTitle {
  /** Chave i18n a renderizar, ou `null` para o rótulo genérico da gaveta. */
  key: 'player.stationOf' | null;
  /** O nome que entra em `{name}`. Vazio quando `key` é `null`. */
  name: string;
}

/** O rótulo genérico, quando não há de onde derivar nada melhor. */
const GENERICO: QueueTitle = { key: null, name: '' };

/**
 * Um limite de comprimento, porque uma semente pode ser uma frase inteira.
 *
 * Uma busca por voz vira `seed` sem passar por nenhum campo de tamanho fixo, e
 * "toca aquela música do filme que a gente viu ontem" caberia aqui. Cortar no
 * título é melhor que empurrar o botão de fechar para fora da tela — e o corte
 * é por PALAVRA, não no meio de uma, para não gerar "Raul Sei…".
 */
const MAX_CHARS = 40;

function encurta(texto: string): string {
  const limpo = texto.trim().replace(/\s+/g, ' ');
  if (limpo.length <= MAX_CHARS) return limpo;
  const corte = limpo.slice(0, MAX_CHARS);
  const ultimoEspaco = corte.lastIndexOf(' ');
  // Sem espaço nenhum nos primeiros 40 caracteres é uma palavra só gigante:
  // aí cortar no meio dela é a única opção honesta.
  return (ultimoEspaco > 12 ? corte.slice(0, ultimoEspaco) : corte) + '…';
}

/**
 * O título desta fila, a partir do que o player sabe.
 *
 * `station` é `null` para uma lista que a pessoa montou (um álbum, uma
 * playlist salva, uma seleção manual) — e aí o genérico está certo: aquilo não
 * é uma estação e chamá-la de "Estação · X" seria mentira.
 */
export function queueTitleFor(
  station: { seed: string; genre: boolean } | null | undefined,
): QueueTitle {
  const seed = (station?.seed ?? '').trim();
  if (!seed) return GENERICO;
  return { key: 'player.stationOf', name: encurta(seed) };
}
