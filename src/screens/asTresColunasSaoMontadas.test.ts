/**
 * As colunas são MONTADAS, não só decididas.
 *
 * ⚠️ POR QUE UM TESTE DE FIAÇÃO: esta base já teve exatamente este defeito, e
 * `playerLayout.ts` o documenta — havia DUAS funções descrevendo uma coluna de
 * fila *"que nenhum JSX jamais montou"*. O módulo decidia, o componente não
 * montava, e o único efeito observável era uma perda.
 *
 * Confirmado em runtime antes deste conserto: `showsBothPanels('wide')` e
 * `showsLyricsColumn('wide', …)` devolviam `true` numa tela de 1512px enquanto
 * a tela mostrava uma coluna só, centrada, com **63% de vazio lateral**.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const src = () =>
  stripComments(
    readFileSync(fileURLToPath(new URL('./NowPlayingScreen.tsx', import.meta.url)), 'utf8'),
  ).replace(/\s+/g, ' ');

test('O PALCO VIRA LINHA PELO NÚMERO DE COLUNAS, não por `deitado`', () => {
  // `deitado` é `isLandscapePhone`, que exige altura < 600 — então um desktop
  // a 1512x982 caía no ramo retrato e recebia o layout do telefone.
  const s = src();
  assert.match(
    s,
    /colunas > 1 \? 'flex min-h-0 flex-1 flex-row/,
    'o palco voltou a decidir a direção por `deitado` — um desktop é deitado e ' +
      'ALTO, então cai no ramo retrato e a tela grande volta a ter 63% de vazio',
  );
});

test('A FILA TEM A SUA PRÓPRIA COLUNA quando há três', () => {
  const s = src();
  // ⚠️ TRÊS CONDIÇÕES, E CADA UMA RESPONDE A UMA PERGUNTA DIFERENTE — colapsar
  // duas num só booleano já custou defeitos repetidos nesta base:
  //
  //   colunas === 3   HÁ ESPAÇO para a coluna?        (forma e largura)
  //   mostrarFila     A PESSOA QUER vê-la?            (preferência guardada)
  //   !expandido      o vídeo está a tomar a tela?    (modo de momento)
  //
  // A asserção antiga era `colunas === 3 && (` e falhava sobre uma mudança
  // CORRECTA — o pedido do fundador era exactamente poder esconder a fila.
  assert.match(
    s,
    /colunas === 3 && mostrarFila && !expandido && \(/,
    'a terceira coluna deixou de respeitar as três perguntas: espaço, ' +
      'preferência da pessoa, e o modo expandido',
  );
  assert.match(
    s,
    /<QueuePanel compacto \/>/,
    'a coluna monta a fila sem o modo compacto — medido, os títulos truncam ' +
      'em "Br…" porque capa, duração, ♥, ⋮, ✕ e alça comem 287 dos 376px',
  );
});

test('⚠️ É O MESMO `QueuePanel` DA FOLHA, não uma segunda lista', () => {
  // Duas listas seriam duas chances de divergir — e `QueuePanel` já era um
  // componente solto que `QueueSheet` apenas embrulhava.
  const s = src();
  const folha = /QueueSheet/.test(s);
  const coluna = /<QueuePanel/.test(s);
  assert.ok(folha && coluna, 'a tela perdeu uma das duas superfícies da fila');
  assert.ok(
    !/function .*Queue.*Row|const .*QueueItem/.test(s),
    'a tela passou a desenhar linhas de fila à mão — era exatamente isso que ' +
      'deixava a fila sem curtir, enfileirar e adicionar-a-lista',
  );
});

test('O TETO DE 42rem SÓ VALE EM UMA COLUNA', () => {
  // 42rem são 672px, e era ELE que produzia 554px de vídeo numa tela de 1512 —
  // a proporção `flex` sozinha daria mais, mas o teto apertava primeiro.
  const s = src();
  assert.match(
    s,
    /deitado \|\| colunas > 1\s*\?/,
    'o teto de 42rem voltou a valer nas colunas — o vídeo não cresce e as ' +
      'colunas só redistribuem vazio',
  );
});

test('⚠️ O TETO DE ALTURA É O DO PALCO, não o da janela', () => {
  // ⚠️ `100vh` ESTAVA ERRADO AQUI E NINGUÉM VIA, porque antes do modo
  // expandido o vídeo nunca ficava largo o bastante para lá chegar.
  //
  // MEDIDO a 1512x653: o PALCO tem **553px** — o cabeçalho e o `padding` ficam
  // de fora — ou seja 85% da janela. Com o teto em `100vh` o cálculo autorizava
  // uma moldura mais alta que a caixa, e no modo expandido ela saiu
  // **1127x634**, a transbordar pelo fundo.
  const s = src();
  assert.match(
    s,
    /max-w-\[min\(100%,calc\(85vh\*16\/9\)\)\]/,
    'o teto de altura da moldura deixou de ser o do PALCO — com `100vh` o ' +
      'vídeo expandido transborda pelo fundo da janela, e sem termo de altura ' +
      'nenhum ele estica (ratio 5.41 medido)',
  );
  // ⚠️ E O TRAVÃO TEM DE ESTAR NA LARGURA. `max-h-*` corta a altura sem
  // encolher a largura: a moldura fica achatada (ratio 2.05, medido).
  assert.ok(
    !/max-h-full w-full max-w-full/.test(s),
    'o travão voltou para a ALTURA — assim a moldura é cortada em vez de ' +
      'encolhida, e o 16:9 deixa de valer',
  );
});

test('⚠️ AS DUAS METADES, ou o ganho é ZERO', () => {
  // ⚠️ A LIÇÃO QUE CUSTOU UMA RODADA INTEIRA, medida a 1362x643 expandido:
  //
  //   barra fora do fluxo, teto 85vh   o vídeo FICA em 972px
  //   barra fora do fluxo + teto 94vh  o vídeo vai a 1075px      = +11%
  //
  // Tirar a barra de cima do fluxo sem levantar o teto não move um pixel: o
  // `max-w` em unidades de altura passa a ser o travão no instante exacto em
  // que o palco cresce. Quem editar uma metade tem de editar a outra.
  const s = src();
  const flutua = /absolute inset-x-0 top-0 z-10/.test(s);
  const tetoSobe = /calc\(94vh\*16\/9\)/.test(s);
  assert.equal(
    flutua,
    tetoSobe,
    'uma das duas metades saiu sozinha — a barra flutuante sem o teto mais ' +
      'alto ganha ZERO (medido: 972px nos dois casos), e o teto mais alto sem ' +
      'a barra a flutuar não tem palco extra para dar ao vídeo',
  );
});

test('⚠️ E O 85vh CONTINUA A VALER FORA DO EXPANDIDO', () => {
  // O 85 não é um número velho a substituir: é a medição certa enquanto a
  // barra ocupa os 60px do palco. Subi-lo para todos os modos faria a moldura
  // transbordar, que é o defeito que o bloco de comentários da moldura regista.
  assert.match(
    src(),
    /calc\(85vh\*16\/9\)/,
    'o teto normal deixou de ser 85vh — fora do expandido a barra está no ' +
      'fluxo e o palco continua a ser 85% da janela',
  );
});

test('as duas barras de cromo somem JUNTAS', () => {
  // Uma segunda chamada a `usePlayerGlass()` daria dois relógios, e as duas
  // camadas piscariam em frames diferentes.
  // ⚠️ CONTA AS CHAMADAS, NÃO A STRING `usePlayerGlass()`. Esta asserção
  // ficou vermelha quando o hook passou a receber `onToggleExpandido` — a
  // invariante (UMA instância) continuava verdadeira, e o que quebrou foi o
  // mecanismo de a medir. Contar `usePlayerGlass(` apanha qualquer assinatura.
  const s = src();
  assert.equal(
    s.split('usePlayerGlass(').length - 1,
    1,
    'há mais de uma instância do vidro — os dois relógios divergem',
  );
  assert.match(
    s,
    /vidro\.visivel \? 'opacity-100'/,
    'a barra de cima deixou de ler o MESMO `visivel` do vidro de baixo',
  );
});

test('⚠️ SEM LETRA, A COLUNA NÃO EXISTE — o vídeo fica com o palco', () => {
  // ⚠️ ESTA ASSERÇÃO FOI REESCRITA, NÃO APAGADA, e o histórico é o ponto.
  //
  // Ela guardava três medições reais, todas de tentativas de ENCOLHER a
  // coluna lateral em vez de a esvaziar:
  //
  //   `flex-1` solto        devolvia **484px ao vazio** no modo expandido
  //   `w-full shrink-0`     tomava o palco inteiro (1464px) e esmagava o
  //                         vídeo **a zero**
  //   `w-80` sem `colunas === 1`  desalinhava o transporte no telemóvel
  //
  // O fundador olhou para o resultado e disse o que faltava: *"voce manteve
  // os controles ao lado ocupando espaco importante do video"*. A largura
  // certa para aquela coluna não era 320px — era NENHUMA. Com a barra e os
  // botões dentro do vídeo (`PlayerGlass`) e o título debaixo do quadro, sem
  // letra não sobra nada para pôr ao lado.
  const s = src();
  assert.match(
    s,
    /lyricSurface !== 'none' \? 'flex min-h-0 min-w-0 flex-1 flex-col gap-2' : 'hidden'/,
    'a coluna da letra voltou a ocupar largura sem ter letra — é o espaço que ' +
      'o fundador viu a ser tirado do vídeo',
  );
  // ⚠️ E O `w-80` NÃO PODE VOLTAR: ele era a conta para caber uma barra de
  // tempo mais cinco botões, e esses já não estão aqui.
  assert.ok(
    !/w-80/.test(s),
    'o `w-80` voltou — é a largura de um transporte que já não vive nesta coluna',
  );
});

test('a letra fica com largura de LEITURA, não de duas palavras', () => {
  // MEDIDO a 1512px com `flex-[7]` contra o `flex-1` da letra: as colunas
  // saíram 978 / **140** / 322, e o texto quebrava em duas palavras por linha.
  // A fila tem largura fixa, então sai da conta antes — o que o `flex` divide
  // é o que sobra, e aí o par é vídeo:letra.
  //
  // ⚠️ A ÂNCORA É O `flex-[2]`, NÃO O ALINHAMENTO. Ela dizia
  // `flex-[2] items-center justify-center` e ficou vermelha sobre uma mudança
  // CORRECTA: o `items-center` saiu por medição. Com o vidro a precisar de um
  // wrapper `relative`, esse wrapper passou a ser o item flex — e
  // `items-center` + `aspect-ratio` resolve a LARGURA a partir da altura do
  // conteúdo, o que encolheu a moldura de 706 para **414px** numa coluna de
  // 706. O que este teste protege é a RAZÃO 2:1 entre vídeo e letra; o eixo
  // de alinhamento é outra pergunta.
  assert.match(
    src(),
    /flex-\[2\] flex-col justify-center/,
    'a proporção do vídeo voltou a ser contra a tela inteira — a letra cai ' +
      'para ~140px e quebra em duas palavras por linha',
  );
});
