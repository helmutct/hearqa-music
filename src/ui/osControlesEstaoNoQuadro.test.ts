/**
 * Os controles foram para dentro do vídeo — e NADA se perdeu no caminho.
 *
 * O fundador pediu as duas coisas na mesma frase: *"os controles tem que ...
 * ir pra dentro do video, entenda o design do youtube ... **cuidado pra nao
 * remover nenhum feature importante do player atual**"*.
 *
 * ⚠️ CADA TESTE AQUI É UMA FORMA DE TER OBEDECIDO À PRIMEIRA METADE E
 * FALHADO A SEGUNDA. Mover controles de sítio é precisamente o movimento em
 * que uma funcionalidade desaparece sem ninguém reparar: ela não dá erro, não
 * fica vermelha, só deixa de estar no ecrã.
 *
 * Lê a FONTE, como os vizinhos deste diretório, e pela mesma razão: não há um
 * único teste `.tsx` neste app, então o render não é observável daqui.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const ler = (rel: string) =>
  stripComments(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'))
    .replace(/\s+/g, ' ');

const vidro = () => ler('./PlayerGlass.tsx');
const tela = () => ler('../screens/NowPlayingScreen.tsx');

test('O VIDRO REUSA O TRANSPORTE, nunca desenha um segundo conjunto', () => {
  // A mesma regra que `transportEverywhere.test.ts` já aplica à folha da fila:
  // dois conjuntos de botões divergem, e um conserto num não vale no outro.
  const s = vidro();
  assert.match(s, /<TransportControls\b/, 'o vidro deixou de montar o transporte');
  assert.match(s, /<Scrubber\b/, 'o vidro deixou de montar a barra de tempo');
  for (const icone of ['SkipBack', 'SkipForward', 'Pause', 'Play', 'Shuffle', 'Repeat']) {
    assert.ok(
      !s.includes(`<${icone}`),
      `o vidro desenhou o seu próprio ${icone} — dois conjuntos de botões divergem`,
    );
  }
});

test('⚠️ SHUFFLE E REPEAT SOBREVIVEM: `compact` só no telefone deitado', () => {
  // ⚠️ A ARMADILHA MAIS FÁCIL DESTA MUDANÇA INTEIRA. `TransportControls` com
  // `size="compact"` **esconde o shuffle e o repeat** — está no próprio
  // componente: `size === 'full' && scope.showShuffle`. Um `compact` fixo no
  // vidro teria removido duas funcionalidades reais de todos os desktops, em
  // silêncio, e a suíte continuaria verde.
  const s = vidro();
  assert.match(
    s,
    /size=\{compacto \? 'compact' : 'full'\}/,
    'o vidro deixou de escolher o tamanho pelo `compacto` — se ficou `compact` ' +
      'fixo, o shuffle e o repeat desapareceram do desktop',
  );
  // E `compacto` tem de vir do telefone DEITADO, que é o único sítio onde a
  // altura justifica perder dois botões.
  assert.match(
    tela(),
    /compacto=\{deitado\}/,
    'o `compacto` do vidro deixou de ser o telefone deitado',
  );
});

test('⚠️ OS DOIS RÓTULOS DE TEMPO SOBREVIVEM', () => {
  // `Scrubber` com `compact` apaga o tempo decorrido e a duração. Eles existem
  // hoje em todos os layouts do player; apagá-los seria remover informação.
  assert.ok(
    !/<Scrubber[^/]*compact/.test(vidro()),
    'o vidro passou `compact` ao Scrubber — os dois rótulos de tempo somem',
  );
});

test('⚠️ ESCONDER É `opacity`, NUNCA `hidden` — senão o teclado fica preso', () => {
  // ⚠️ ESTE TESTE JÁ FOI APAGADO E VOLTOU, e o vaivém é o ponto: o fundador
  // pediu primeiro que os controles não sumissem, viu o resultado
  // (*"esperei 3s e nao sumiu"*) e escolheu voltar a esconder. O mecanismo foi
  // recuperado do git, não reescrito (`decisoes-medidas §4.89`).
  //
  // A REGRA QUE ESTE TESTE PRENDE é de acessibilidade, não de estética:
  // `hidden`/`display:none` tira do tab order, o foco nunca mais lá chega, e
  // não há gesto de teclado que traga os controles de volta. `opacity-0`
  // mantém focável, e o `focus-within` faz o Tab revelá-los.
  const s = vidro();
  assert.match(s, /opacity-0/, 'o vidro deixou de esconder por opacidade');
  assert.match(
    s,
    /focus-within:opacity-100/,
    'sem `focus-within` o Tab não revela os controles e o foco fica invisível',
  );
  assert.ok(
    !/invisible/.test(s) && !/'hidden'/.test(s),
    '`hidden`/`invisible` voltou — tira os controles do tab order e o teclado ' +
      'nunca mais os alcança',
  );
  // ⚠️ E `pointer-events-none` SÓ QUANDO INVISÍVEL: um elemento a `opacity:0`
  // continua clicável, e uma barra de tempo fantasma comeria os toques no
  // vídeo. Mas visível ele TEM de receber cliques.
  assert.match(
    s,
    /visivel \? 'opacity-100' : 'pointer-events-none opacity-0'/,
    'a barra invisível voltou a aceitar cliques, ou a visível deixou de os ' +
      'aceitar — as duas coisas partem o vidro',
  );
});

test('⚠️ UM CLIQUE DE RATO NÃO PRENDE OS CONTROLES PARA SEMPRE', () => {
  // ⚠️ DEFEITO RELATADO PELO FUNDADOR: *"cliquei em play tirei o mouse de cima
  // do video, esperei 3s e nao sumiu"*.
  //
  // A CAUSA: clicar num botão deixa-o em `document.activeElement`, e a guarda
  // do foco — que existe para o Tab não perder o controlo focado — disparava
  // num clique de RATO. Os controles ficavam visíveis para sempre, porque o
  // foco nunca saía do botão.
  //
  // O CONSERTO É `:focus-visible`, a primitiva que o navegador já calcula: ela
  // é verdadeira quando o foco veio do TECLADO e falsa quando veio de um
  // clique. É a mesma que `tokens.ts` usa para os anéis de foco.
  const s = vidro();
  assert.match(
    s,
    /matches\(':focus-visible'\)/,
    'a guarda do foco voltou a aceitar qualquer foco — um clique de rato ' +
      'passa a prender a barra visível para sempre',
  );
  // E não pode voltar a ler o `activeElement` cru para decidir.
  assert.ok(
    !/setTemFoco\(Boolean\(el && el\.contains\(document\.activeElement\)\)\)/.test(s),
    'a guarda voltou a ler o `activeElement` sem distinguir teclado de rato',
  );
});

test('⚠️ UM CLIQUE NUM BOTÃO NÃO FECHA A BARRA QUE O MOSTROU', () => {
  // A lição vem do `hearqa-tv`, que a pagou com um defeito: o clique num botão
  // BORBULHA até ao quadro, e sem esta guarda cada acção da barra fecharia a
  // barra.
  //
  // ⚠️ ESTA ASSERÇÃO MUDOU DE MECANISMO E A INVARIANTE APERTOU. Ela ancorava
  // em `e.target !== e.currentTarget`, que é "foi EXACTAMENTE neste
  // elemento?" — e isso rejeitava o VÍDEO, porque um clique no meio do vídeo
  // tem por alvo o `<div>` do `VideoOrArtwork`, filho do quadro. MEDIDO no
  // navegador: clicar no vídeo não fazia nada, que era o defeito a consertar.
  //
  // A pergunta certa nunca foi "foi neste elemento?", é **"foi num
  // controlo?"** — e essa cobre os botões (o que esta guarda protege) sem
  // cobrir o vídeo (o que ela nunca quis proteger).
  assert.match(
    vidro(),
    /function eSuperficieDoVideo/,
    'a guarda de borbulhamento saiu — cada botão da barra passa a fechá-la',
  );
  assert.match(
    vidro(),
    /!el\.closest\(\s*'button,a,input,select,textarea,summary/,
    'a guarda deixou de reconhecer os controlos — um clique num botão volta a '
      + 'contar como clique no vídeo, e pausa a música a cada acção da barra',
  );
});

test('⚠️ E A TV NUNCA FICA SEM CONTROLES', () => {
  // ⚠️ DEFEITO ENCONTRADO PELA VARREDURA DO TESTE, não por leitura: eu tinha
  // o `dispensado` ANTES do ramo `remote`, então num comando um toque de
  // dispensa escondia os controles **para sempre** — sem ponteiro, nada repõe
  // o sinal. A ORDEM das guardas é o conserto, e é isto que a prende.
  const fonte = ler('./glassVisibility.ts');
  const iRemote = fonte.indexOf("estado.modo === 'remote'");
  const iDispensado = fonte.indexOf('estado.dispensado');
  assert.ok(iRemote > -1 && iDispensado > -1, 'as guardas sumiram');
  assert.ok(
    iRemote < iDispensado,
    'o `dispensado` voltou a correr antes do `remote` — numa TV um toque de ' +
      'dispensa esconde os controles para sempre',
  );
});

test('⚠️ O BOTÃO DA LETRA É INCONDICIONAL — vive em toda largura', () => {
  // ⚠️ ESTA ASSERÇÃO MUDOU DE CASA, e a mudança é o que lhe dá dentes. Ela
  // vivia em `playerLayout.test.ts` e dizia
  // `assert.equal(lyricsToggleIsLive(layoutFor(w)), true)` — ou seja, afirmava
  // que uma função que devolvia a constante `true` devolvia `true`. Tautologia:
  // passava mesmo que o JSX nunca montasse o botão.
  //
  // O DEFEITO QUE ELA DEVE PRENDER é o relatado pelo fundador — *"janela
  // 1512x693, toggle da letra: AUSENTE"* — e esse é sobre o que a TELA monta.
  // Com a função apagada (`§4.88`), a pergunta certa é se o botão tem alguma
  // condição à frente.
  const s = tela();
  const i = s.indexOf("t('player.lyrics')");
  assert.ok(i > -1, 'o botão da letra desapareceu da tela');
  // A janela ANTES do rótulo: se houver um `&&` a condicionar o botão, está aí.
  const antes = s.slice(Math.max(0, i - 400), i);
  assert.ok(
    !/lyricsToggleIsLive|colunas > 1 &&|layout === 'wide' &&/.test(antes),
    'o botão da letra ganhou uma condição de largura — foi exactamente assim ' +
      'que ele sumiu de uma tela de 1512px, deixando a pessoa sem forma de ' +
      'tirar a letra da frente',
  );
});

test('O TÍTULO, O "ESCOLHA UMA" E O ERRO continuam na tela', () => {
  // ⚠️ VIERAM DA COLUNA LATERAL e é aqui que se perderiam. O `escolhas` é a
  // ÚNICA superfície de uma resposta `abstained` do servidor, e o banner de
  // erro é o único sítio onde uma falha do player aparece.
  const s = tela();
  assert.match(s, /<h1/, 'o título da música sumiu da tela');
  assert.match(s, /escolhas\.length/, 'o "escolha uma" da estação sumiu');
  assert.match(
    s,
    /kind: 'user-list', queue: escolhas, startIndex: i/,
    'o "escolha uma" deixou de tocar a opção escolhida como lista do ouvinte',
  );
  assert.match(
    s,
    /t\(error\.messageKey\) === error\.messageKey/,
    'o banner de erro perdeu o fallback de chave — o player corre fora do ' +
      'React e manda a chave mais um texto em inglês',
  );
});

test('⚠️ O `data-scroller` CONTINUA DENTRO DO PALCO', () => {
  // `scrollRef` faz `stageRef.current.querySelectorAll('[data-scroller]')` e o
  // resultado decide se um arrastar para baixo é um SCROLL ou um FECHAR. Um
  // scroller fora do palco deixa de ser visto, e o player passa a fechar-se a
  // meio de um scroll da letra.
  const s = tela();
  const palco = s.indexOf('ref={stageRef}');
  assert.ok(palco > -1, 'o palco perdeu o `stageRef`');
  assert.ok(
    s.indexOf('data-scroller', palco) > palco,
    'não há nenhum `data-scroller` depois do palco — o gesto de fechar deixou ' +
      'de saber distinguir um scroll',
  );
});

test('a moldura e o wrapper medem a MESMA caixa', () => {
  // ⚠️ O VIDRO ENCOSTA-SE AO WRAPPER, não à moldura. Se o wrapper for mais
  // largo que o vídeo (porque enche a célula flex), os controles ficam a
  // flutuar sobre as tarjas pretas ao lado em vez de sobre o vídeo.
  const s = tela();
  assert.match(
    s,
    /className=\{`relative \$\{classesDaMoldura\}`\}/,
    'o wrapper do vidro deixou de usar as classes da moldura — passa a medir ' +
      'outra caixa e os controles saem de cima do vídeo',
  );
  assert.match(
    s,
    /const classesDaMoldura =/,
    'as classes da moldura deixaram de ter um nome só — duas cópias divergem',
  );
});
