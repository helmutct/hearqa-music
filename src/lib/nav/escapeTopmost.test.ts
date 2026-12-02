/**
 * Um Escape fecha UMA camada — a de cima.
 *
 * O DEFEITO MEDIDO, encontrado auditando o próprio trabalho: com a fila aberta
 * dentro do player e a folha de playlist sobre ela, **um Escape fechava as
 * três**. Lido no navegador: `[role=dialog]` ia de 2 para 0 e a URL voltava de
 * `/player` para `/search` no mesmo toque.
 *
 * ⚠️ OS OUVINTES ERAM ANTIGOS, O CONFLITO É NOVO. Cinco superfícies registram
 * `keydown` em `window`, e isso era correto enquanto só uma camada existia por
 * vez. Empilhar passou a ser possível quando a fila ganhou o menu de faixa —
 * ou seja, o defeito nasceu do conserto anterior.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { useEscapeTopmost } from './escapeTopmost';

test('o módulo existe e exporta o hook', () => {
  assert.equal(typeof useEscapeTopmost, 'function');
});

test('USA stopImmediatePropagation, NÃO stopPropagation', async () => {
  // ⚠️ A DIFERENÇA É O CONSERTO INTEIRO, e eu errei isto na primeira tentativa.
  // Os outros ouvintes estão em `window`, o MESMO alvo: `stopPropagation` só
  // impede a subida para alvos SEGUINTES, e não há nenhum acima de `window`.
  // Medido no navegador com a versão errada: um Escape ainda fechava as três.
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const src = readFileSync(
    fileURLToPath(new URL('./escapeTopmost.ts', import.meta.url)), 'utf8',
  );
  const corpo = src.slice(src.indexOf('const onKey'));
  assert.match(corpo, /stopImmediatePropagation/,
    'voltou a `stopPropagation`, que não cala ouvintes irmãos no mesmo alvo');
});

test('escuta na fase de CAPTURA', async () => {
  // Os outros ouvintes já estão registrados em bubbling; só a captura corre
  // antes deles.
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const src = readFileSync(
    fileURLToPath(new URL('./escapeTopmost.ts', import.meta.url)), 'utf8',
  );
  assert.match(src, /addEventListener\('keydown', onKey, true\)/,
    'o ouvinte saiu da fase de captura e passa a correr depois dos outros');
  assert.match(src, /removeEventListener\('keydown', onKey, true\)/,
    'a remoção precisa casar a fase, ou o ouvinte vaza a cada desmontagem');
});

test('o callback é lido de um REF, não das dependências', async () => {
  // ⚠️ TODOS os quatro chamadores passam arrow inline. Com `[onClose]` nas
  // dependências o efeito re-registraria e `++topo` correria a cada render —
  // a pilha viraria um contador e nenhuma camada se reconheceria como a de
  // cima. Encontrado lendo os call sites, antes de testar no navegador.
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const src = readFileSync(
    fileURLToPath(new URL('./escapeTopmost.ts', import.meta.url)), 'utf8',
  );
  assert.match(src, /fechaRef\.current\(\)/, 'o callback deixou de vir do ref');
  const dep = src.slice(src.indexOf('window.addEventListener'));
  assert.ok(!/\}, \[onClose\]\)/.test(dep),
    '`onClose` voltou às dependências — re-registra a cada render');
});

test('TODA superfície empilhável usa o hook', async () => {
  // A guarda em forma de promessa: vale para as que existem, não para uma
  // lista que envelhece.
  //
  // ⚠️ E SEM EXCEÇÕES. A primeira versão isentava `VoiceOverlay` com a
  // justificativa de que "nunca abre sobre outra" — falsa: `AmbientMicButton`
  // é renderizado em `NowPlayingScreen`, então ele abre com o player cheio e a
  // fila possivelmente atrás. Uma exceção numa guarda é o lugar onde o
  // caminho barato se esconde.
  const { readFileSync, readdirSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const ui = fileURLToPath(new URL('../../ui', import.meta.url));
  const faltando: string[] = [];
  for (const nome of readdirSync(ui)) {
    if (!nome.endsWith('.tsx') || /\.test\./.test(nome)) continue;
    const src = readFileSync(`${ui}/${nome}`, 'utf8');
    const ehCamada = /role="dialog"/.test(src) && /onClose/.test(src);
    if (!ehCamada) continue;
    if (!/useEscapeTopmost/.test(src)) faltando.push(nome);
  }
  assert.deepEqual(faltando, [],
    'estas camadas fecham no Escape sem respeitar a pilha — abrir uma sobre '
      + 'outra faz um toque fechar as duas');
});

test('⚠️ E TODA CAMADA PRENDE O FOCO — o par do Escape', async () => {
  // ⚠️ `aria-modal="true"` É UMA AFIRMAÇÃO, e as cinco folhas faziam-na sem a
  // cumprir. MEDIDO antes: prendiam o foco 0 de 5, devolviam-no 0 de 5 (zero
  // `activeElement` em todo o `src/`). O Tab saía da folha para os controlos
  // ATRÁS do véu — visíveis para o rato, cobertos para quem navega por
  // teclado — e ao fechar o foco caía no `<body>`: abrir o ⋮ da 40ª linha da
  // fila e fechá-lo devolvia a pessoa ao topo da página.
  //
  // ⚠️ MESMO ENUMERADOR DO TESTE ACIMA, de propósito: as duas perguntas são da
  // mesma família, e uma folha nova que registe uma e esqueça a outra é
  // exactamente como este defeito volta. Varre o directório em vez de manter
  // uma lista à mão — a lista é o que fica desactualizado.
  const { readFileSync, readdirSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const ui = fileURLToPath(new URL('../../ui', import.meta.url));
  const semArmadilha: string[] = [];
  for (const nome of readdirSync(ui)) {
    if (!nome.endsWith('.tsx') || /\.test\./.test(nome)) continue;
    const src = readFileSync(`${ui}/${nome}`, 'utf8');
    if (!(/role="dialog"/.test(src) && /onClose/.test(src))) continue;
    // ⚠️ EXIGE AS TRÊS PARTES, e não a palavra. A primeira versão desta
    // asserção procurava só `/useFocusTrap/`, e um mutante que apagava o
    // IMPORT sobrevivia — a chamada mencionava o nome na mesma. Mencionar não
    // é usar: sem o `ref` no painel o hook não tem o que prender, e sem o
    // import nem compila.
    const temImport = /import \{ useFocusTrap \}/.test(src);
    const temChamada = /=\s*useFocusTrap</.test(src);
    const temRef = /ref=\{painel\}/.test(src);
    if (!temImport || !temChamada || !temRef) semArmadilha.push(nome);
  }
  assert.deepEqual(semArmadilha, [],
    'estas camadas dizem `aria-modal` e deixam o Tab sair para trás do véu — '
      + 'e ao fechar o foco cai no <body>, longe de onde a pessoa estava');
});

test('a armadilha DEVOLVE o foco, não só o prende', async () => {
  // ⚠️ CALCULAR NÃO É USAR: prender o Tab sem restaurar resolve metade do
  // defeito e deixa a outra — a pessoa fica dentro da folha enquanto ela
  // existe, e perde o lugar no instante em que a fecha.
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const src = readFileSync(
    fileURLToPath(new URL('../../ui/useFocusTrap.ts', import.meta.url)), 'utf8');
  // ⚠️ ANCORADO NO COMPORTAMENTO, NÃO NO NOME DA VARIÁVEL. A primeira versão
  // exigia `const quemAbriu = …` e ficou vermelha quando o hook passou a
  // guardar esse valor ao NÍVEL DO MÓDULO — uma mudança correcta, e a única
  // que faz o trap sobreviver ao ensaio do StrictMode.
  assert.match(src, /= document\.activeElement/,
    'a armadilha deixou de guardar quem abriu a folha');
  assert.match(src, /\?\.isConnected\) \w+\.focus\(\)/,
    'a armadilha deixou de devolver o foco ao fechar — ou deixou de verificar '
      + 'que o botão ainda existe (apagar uma playlist tira a linha do ⋮)');
  // ⚠️ E O CONTADOR DE FOLHAS É O QUE A FAZ FUNCIONAR. Sem ele, a limpeza do
  // ensaio do StrictMode devolve o foco no mesmo instante em que o trap o
  // moveu — medido com `.focus()` instrumentado: a ÚNICA chamada a focar em
  // todo o ciclo vinha do `safelyCallDestroy` do React.
  assert.match(src, /folhasAbertas > 0\) return;/,
    'a restauração voltou a correr em cada limpeza — inclui o ensaio do '
      + 'StrictMode, e o foco nunca chega a entrar na folha');
  // ⚠️ E UM REF-CALLBACK, não um `useRef` lido num efeito `[]`: as folhas só
  // montam o portal no SEGUNDO render, e um efeito `[]` corre no primeiro com
  // o ref a `null`. Foi assim que quatro versões não focaram nada.
  assert.match(src, /useCallback\(\(no: T \| null\)/,
    'a armadilha voltou a ler o nó num efeito — o portal monta depois, e o '
      + 'efeito corre com o ref vazio');
});

test('FECHAR FORA DE ORDEM não trava a pilha', async () => {
  // ⚠️ O RISCO REAL DO CONTADOR, e a razão de ele decrementar
  // condicionalmente. Com `topo` sendo um número e não um array, uma camada
  // que desmonta sem ser a de cima não pode devolver a posição — senão a de
  // cima passaria a achar que já não é.
  //
  // Medido no navegador: fechar a fila pelo X desmonta a folha JUNTO (ela é
  // filha do painel), então esta ordem não ocorre hoje por aquele caminho. O
  // teste existe para o dia em que ocorrer — uma camada portalada que
  // sobreviva à que a abriu.
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const src = readFileSync(
    fileURLToPath(new URL('./escapeTopmost.ts', import.meta.url)), 'utf8',
  );
  assert.match(
    src, /if \(meu === topo\) topo -= 1;/,
    'o decremento ficou incondicional — uma camada fechada fora de ordem '
      + 'rouba a posição e a de cima para de responder ao Escape',
  );
});
