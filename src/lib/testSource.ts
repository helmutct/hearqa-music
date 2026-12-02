/**
 * Read a source file with its comments removed, for contract tests.
 *
 * WHY THIS EXISTS AT ALL. Tests here assert things TypeScript cannot see — "no
 * screen renders a TrackRow without a like handler", "the failure path returns
 * before the cache write". Those read the source. But a file's comments EXPLAIN
 * the bug being prevented and therefore quote the very code being banned, so an
 * assertion over raw text matches the prose and passes no matter what the code
 * does. Worse, making such a test fail requires deleting the explanation.
 *
 * WHY THE OBVIOUS REGEX IS WRONG, measured here rather than assumed. Ten test
 * files carried this pair:
 *
 *     .replace(/\/\*[\s\S]*?\*\/&#47;g, '')      // block comments
 *     .replace(/^\s*\/\/.*$/gm, '')         // line comments
 *
 * `App.tsx` has a LINE comment containing "`/v1/home/*` route", and that `/*`
 * opens a block comment as far as the first regex is concerned. It then runs to
 * the next `*&#47;` — 80 lines later, inside a JSX comment — silently deleting the
 * entire popstate handler in between. A test asserting that Back was wired kept
 * failing against code that was correct.
 *
 * So block comments must be removed only AFTER line comments are gone.
 * Order is the whole fix.
 *
 * Still deliberately NOT a parser: strings containing `//` (a URL) lose their
 * tail. That is acceptable for asserting which identifiers and props appear,
 * and a real parser would be a dependency for a lint-shaped job. Do not assert
 * on URL literals with this.
 */

import { readFileSync } from 'node:fs';

import ts from 'typescript';

export function stripComments(src: string): string {
  return (
    src
      // LINE COMMENTS FIRST. One of them contains `/*`, and leaving it in place
      // lets the block-comment pass swallow real code after it.
      .replace(/^[^\n]*?\/\/[^\n]*$/gm, (line) => {
        // Keep `://` (a URL inside a string) — only strip a genuine comment.
        const i = line.indexOf('//');
        return i > 0 && line[i - 1] === ':' ? line : line.slice(0, i);
      })
      .replace(/\/\*[\s\S]*?\*\//g, '')
  );
}

/** Read `path` and strip its comments. */
export function readCode(path: string): string {
  return stripComments(readFileSync(path, 'utf8'));
}

/**
 * As chamadas que existem DENTRO de uma função, pela ÁRVORE e não pelo texto.
 *
 * POR QUE ISTO, DEPOIS DE `stripComments` JÁ EXISTIR
 * ==================================================
 * `stripComments` resolve metade do problema — um nome citado em prosa não
 * conta mais. A outra metade é a FORMA da chamada, e ela quebra a cada
 * refactor legítimo. MEDIDO neste repositório, a mesma asserção quebrou TRÊS
 * vezes seguidas sem o código estar errado:
 *
 *     followVideoStage\(mount\)              quebrou ao ganhar um 2º argumento
 *     followVideoStage\(mount,[^)]*retomar   `[^)]*` nunca alcança: o `()` da
 *                                            arrow `() => retomar?.()` já tem
 *                                            um `)` e a classe para ali
 *     followVideoStage\(mount,[\s\S]{0,40}?retomar   passou, por acaso do limite
 *
 * Cada uma custou uma rodada de suíte vermelha sobre código correto, e a
 * terceira só passou porque 40 caracteres coube. Isso é um teste que mede a
 * formatação, não o contrato.
 *
 * ⚠️ E O RISCO REAL É O OPOSTO: um regex frouxo o bastante para sobreviver ao
 * refactor também sobrevive à REMOÇÃO da chamada. A árvore não tem esse
 * dilema — ou o nó existe, ou não existe.
 *
 * O backend deste mesmo produto já chegou aqui: `tests/ast_helpers.chamadas_em`
 * existe pela mesma razão, e o comentário dele mede o estrago — 82 asserções
 * da forma `assert "nome" in src`, e a prova de que apagar a CHAMADA deixava o
 * nome no comentário e o teste verde.
 *
 * ⚠️ ISTO NÃO SUBSTITUI TESTE DE COMPORTAMENTO. Prender o ponto de chamada
 * responde "a fiação existe?", nunca "ela está certa?". Onde dá para afirmar o
 * resultado, afirme o resultado.
 */
export function chamadasEm(fonte: string, dentroDe?: string): Set<string> {
  const sf = ts.createSourceFile('x.ts', fonte, ts.ScriptTarget.Latest, true);
  const fora = new Set<string>();

  const coletar = (n: ts.Node): void => {
    if (ts.isCallExpression(n)) {
      const alvo = n.expression;
      // `obj.metodo()` entra como `metodo`; `funcao()` como `funcao` — o nome
      // pelo qual quem lê o teste reconhece a correção.
      const nome = ts.isPropertyAccessExpression(alvo)
        ? alvo.name.getText(sf)
        : alvo.getText(sf);
      if (nome) fora.add(nome);
    }
    ts.forEachChild(n, coletar);
  };

  if (!dentroDe) {
    coletar(sf);
    return fora;
  }

  // ⚠️ A JANELA É A DECLARAÇÃO INTEIRA, incluindo closures aninhadas: uma
  // chamada dentro de um callback ainda é uma chamada daquela função, e é
  // exatamente onde a fiação deste player vive (`apply`, `setInterval`).
  let achou = false;
  const procurar = (n: ts.Node): void => {
    const ehAlvo =
      (ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) &&
      n.name?.getText(sf) === dentroDe;
    const ehVariavel =
      ts.isVariableDeclaration(n) && n.name.getText(sf) === dentroDe;
    if (ehAlvo || ehVariavel) {
      achou = true;
      coletar(n);
      return;
    }
    ts.forEachChild(n, procurar);
  };
  procurar(sf);
  if (!achou) {
    throw new Error(`nao achei a declaracao ${dentroDe} — reveja o teste`);
  }
  return fora;
}

/**
 * Quantas vezes cada nome é chamado — a pergunta que um `Set` não responde.
 *
 * ⚠️ ESTE HELPER NASCEU DE UM PONTO CEGO MEDIDO. `chamadasEm` devolve um
 * conjunto, então UMA chamada e DUAS são indistinguíveis:
 *
 *     dois avisos -> has('aoReparentar') === true
 *     UM aviso    -> has('aoReparentar') === true   <- a mutação passaria
 *
 * O contrato de `followVideoStage` é justamente uma CONTAGEM: os dois caminhos
 * que movem o iframe (para o palco e de volta ao body) precisam avisar, e
 * apagar só um deles perde a posição em silêncio por aquele caminho. Trocar o
 * regex que contava por um `Set` que não conta teria enfraquecido o teste —
 * o oposto do motivo de migrar para AST.
 */
export function contaChamadas(
  fonte: string,
  dentroDe?: string,
): Map<string, number> {
  const sf = ts.createSourceFile('x.ts', fonte, ts.ScriptTarget.Latest, true);
  const fora = new Map<string, number>();

  const coletar = (n: ts.Node): void => {
    if (ts.isCallExpression(n)) {
      const alvo = n.expression;
      const nome = ts.isPropertyAccessExpression(alvo)
        ? alvo.name.getText(sf)
        : alvo.getText(sf);
      if (nome) fora.set(nome, (fora.get(nome) ?? 0) + 1);
    }
    ts.forEachChild(n, coletar);
  };

  if (!dentroDe) {
    coletar(sf);
    return fora;
  }

  let achou = false;
  const procurar = (n: ts.Node): void => {
    const ehFuncao =
      (ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) &&
      n.name?.getText(sf) === dentroDe;
    const ehVariavel =
      ts.isVariableDeclaration(n) && n.name.getText(sf) === dentroDe;
    if (ehFuncao || ehVariavel) {
      achou = true;
      coletar(n);
      return;
    }
    ts.forEachChild(n, procurar);
  };
  procurar(sf);
  if (!achou) {
    throw new Error(`nao achei a declaracao ${dentroDe} — reveja o teste`);
  }
  return fora;
}
