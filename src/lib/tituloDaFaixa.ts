/**
 * O nome da música, sem a papelada do upload.
 *
 * O RELATO, do fundador: *"na playlist o nome da musica nao cabe"*.
 *
 * MEDIDO em 95 faixas reais de "anos 80", na fonte da lista:
 *
 *     largura necessária   p25 252px · mediana 303px · p90 444px · máx 608px
 *     cabem numa linha de 189px        **7 de 95 (7%)**
 *
 * ⚠️ MAS A PRIMEIRA PERGUNTA NÃO É "QUANTAS LINHAS", É "QUANTO DISSO É NOME".
 * Dos 94 parênteses no mesmo lote, **88 são proveniência** — `(Official Video)`,
 * `(Official HD Music Video)`, `(Remastered 2011)` — e só 6 carregam nome de
 * música. Tirando o ruído a mediana cai de **303px para 200px**, e aí 91 das 95
 * cabem em duas linhas (`decisoes-medidas §4.84`).
 *
 * ⚠️ E É POR ISSO QUE A REGRA OLHA O CONTEÚDO, NÃO O PARÊNTESE. Apagar todo
 * `( … )` — que é o que o `_clean_title` do servidor faz, e corretamente, por
 * ser uma QUERY de busca — transformaria "Simple Minds - Don't You (Forget
 * About Me)" em "Don't You", perdendo o nome real da canção. Aqui o texto é
 * para uma PESSOA ler, então o critério é outro: só sai o que se parece com
 * proveniência.
 */

/**
 * O que, dentro de um parêntese, é papelada e não nome.
 *
 * Palavras-chave e não uma lista de títulos: é proveniência de upload, que é
 * estável entre canais e idiomas, ao contrário de um catálogo que envelhece.
 * Ancorado no INÍCIO do conteúdo — "(Forget About Me)" não começa com nenhuma
 * delas, e é exatamente o caso que não pode sumir.
 */
const PROVENIENCIA_RX =
  /^(official|oficial|officiel|hd|hq|4k|8k|audio|áudio|video|vídeo|videoclipe|music\s*video|lyrics?|letra|legendado|remaster\w*|remasterizado|clipe|clip|full\s*(album|version)?|original|extended|single|album|version|versão|visualizer|mv|m\/v|pseudo\s*video|live\s*(at|in|from)?|ao\s*vivo|audio\s*oficial)\b/i;

/** Um ano solto entre parênteses — "(1985)", "(2011)" — é edição, não nome. */
const SO_UM_ANO_RX = /^\d{4}$/;

/** Tudo depois de uma barra vertical é marca de canal: "… | Karaoke | KaraFun". */
const CAUDA_DE_PIPE_RX = /\s*[|｜].*$/;

/**
 * O título como uma pessoa deve lê-lo.
 *
 * Devolve o ORIGINAL quando a limpeza esvaziaria o texto — um título que é só
 * papelada é melhor mostrado como veio do que como nada.
 */
export function tituloDaFaixa(bruto: string | null | undefined): string {
  const original = (bruto ?? '').trim();
  if (!original) return '';

  const limpo = original
    .replace(/[([]([^)\]]*)[)\]]/g, (inteiro, dentro: string) => {
      const texto = dentro.trim();
      return PROVENIENCIA_RX.test(texto) || SO_UM_ANO_RX.test(texto) ? ' ' : inteiro;
    })
    .replace(CAUDA_DE_PIPE_RX, '')
    // Sobras da remoção: um hífen ou travessão solto no fim.
    .replace(/\s*[-–—]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  return limpo || original;
}
