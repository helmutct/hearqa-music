/**
 * Um botão de alternância tem NOME FIXO e carrega o estado em `aria-pressed`.
 *
 * ⚠️ ESTA REGRA NÃO TINHA GUARDA NENHUMA. Os três toggles do player (letra,
 * fila, expandir) nasceram no mesmo dia e já cumprem a regra — e isso é
 * precisamente a condição em que ela se perde: o próximo que edite o cabeçalho
 * troca `aria-label` por "Ocultar letra" porque *lê melhor no vidro*, nada
 * fica vermelho, e um leitor de ecrã passa a anunciar o COMANDO em vez do
 * ESTADO.
 *
 * A fonte é o padrão de *toggle button* do W3C ARIA APG: o nome acessível não
 * muda quando o estado muda; `aria-pressed` é que muda. Com nome alternante o
 * utilizador perde a referência de onde está — ouve "Ocultar letra" e não sabe
 * se a letra está à vista ou não, porque o rótulo descreve o que vai acontecer
 * em vez do que é.
 *
 * ⚠️ E A COR TEM DE LER O MESMO ESTADO QUE O ATRIBUTO. Já houve duas fontes
 * nesta tela: o ícone da fila lia `queueOpen` enquanto o `aria-pressed` passou
 * a ler a coluna, então um ícone ACESO ficava ao lado de "não premido" — o
 * vidro e o leitor de ecrã a dizer o oposto um do outro
 * (`decisoes-medidas §4.86`).
 *
 * Asserta sobre a FONTE, como os vizinhos deste diretório, e pela mesma razão:
 * não há um único teste `.tsx` neste app, então o render não é observável
 * daqui.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

/** A fonte sem comentários — um aviso em prosa não satisfaz nenhuma asserção. */
const src = () =>
  stripComments(
    readFileSync(fileURLToPath(new URL('./NowPlayingScreen.tsx', import.meta.url)), 'utf8'),
  ).replace(/\s+/g, ' ');

/** Os três toggles, pela chave de tradução com que cada um se nomeia. */
const TOGGLES = ['player.lyrics', 'player.queue', 'player.expand'] as const;

test('CADA TOGGLE ANUNCIA O ESTADO em `aria-pressed`', () => {
  const s = src();
  for (const chave of TOGGLES) {
    const i = s.indexOf(`t('${chave}')`);
    assert.ok(i > -1, `o botão de \`${chave}\` desapareceu da tela`);
    // A janela à frente do rótulo: o `aria-pressed` do MESMO botão. 240
    // caracteres cobrem rótulo + atributo + className com folga, e param antes
    // do botão seguinte.
    const janela = s.slice(i, i + 240);
    assert.match(
      janela,
      /aria-pressed=\{/,
      `o botão de \`${chave}\` perdeu o \`aria-pressed\` — um leitor de ecrã ` +
        'deixa de saber se o painel está à vista, e o botão vira um comando ' +
        'sem estado (W3C ARIA APG, padrão de toggle button)',
    );
  }
});

test('⚠️ E O NOME É FIXO: nenhum rótulo alterna com o estado', () => {
  const s = src();
  // Um nome alternante tem uma forma reconhecível: um ternário DENTRO do
  // `aria-label`. É isto que o padrão do W3C proíbe.
  assert.ok(
    !/aria-label=\{[^}]*\?[^}]*t\(/.test(s),
    'um `aria-label` passou a escolher entre dois textos conforme o estado — ' +
      'o nome acessível tem de ser FIXO e o estado vive no `aria-pressed`, ' +
      'senão o utilizador ouve o que vai acontecer em vez de onde está',
  );
  // E as chaves que um nome alternante precisaria não existem em lado nenhum:
  // se alguém as criar, `check-i18n.mjs` obriga-as a aparecer nos 3 locales e
  // esta asserção é o segundo portão.
  for (const proibida of ['player.hideLyrics', 'player.showLyrics', 'player.hideQueue']) {
    assert.ok(
      !s.includes(proibida),
      `\`${proibida}\` entrou na tela — é a forma de um rótulo alternante`,
    );
  }
});

test('⚠️ LETRA E FILA ANUNCIAM A PREFERÊNCIA, não o que está no vidro', () => {
  // ⚠️ DEFEITO MEDIDO NO NAVEGADOR, e que nenhuma asserção anterior apanhava:
  // com o vídeo EXPANDIDO as duas colunas somem do ecrã, mas os botões diziam
  // coisas opostas — `Queue` "premido", `Lyrics` "não premido".
  //
  //   letra   lia `lyricSurface`, que INCLUI `!expandido`
  //   fila    lia `mostrarFila`, que não
  //
  // Dois botões irmãos a descrever o mesmo facto por fontes diferentes — a
  // mesma classe de defeito que já custou o ícone aceso ao lado de "não
  // premido". A preferência é a resposta certa: é o que ESTE botão muda, e
  // expandir tem o seu próprio toggle a anunciar o seu próprio estado.
  const s = src();
  for (const [chave, fonte] of [
    ['player.lyrics', 'estadoDaLetra'],
    ['player.queue', 'mostrarFila'],
  ] as const) {
    const i = s.indexOf(`t('${chave}')`);
    assert.ok(i > -1, `o botão de \`${chave}\` desapareceu`);
    const janela = s.slice(i, i + 240);
    assert.ok(
      janela.includes(fonte),
      `o \`aria-pressed\` de \`${chave}\` deixou de ler \`${fonte}\` — se voltou ` +
        'a ler a superfície montada, expandir o vídeo faz os dois botões ' +
        'anunciarem estados opostos para painéis ambos escondidos',
    );
  }
  // E a prova de que a fonte da letra NÃO inclui o modo expandido: é uma
  // pergunta sobre a preferência, não sobre o que está montado.
  assert.match(
    s,
    /const estadoDaLetra = colunas > 1 \? mostrarLetra : panel === 'lyrics';/,
    '`estadoDaLetra` mudou de forma — se passou a incluir `expandido` ou ' +
      '`lyricSurface`, o botão volta a anunciar o vidro em vez da preferência',
  );
});

test('A COR DO ÍCONE LÊ O MESMO ESTADO QUE O `aria-pressed`', () => {
  // ⚠️ O DEFEITO MEDIDO: duas fontes para a mesma pergunta. O ícone da fila
  // lia `queueOpen` e o atributo lia a coluna, então numa tela de três colunas
  // o ícone acendia ao lado de "não premido".
  const s = src();
  const i = s.indexOf("t('player.queue')");
  assert.ok(i > -1, 'o botão da fila desapareceu');
  const botao = s.slice(i, i + 420);
  const estado = "superficieDaFila(colunas) === 'coluna' ? mostrarFila : queueOpen";
  // A MESMA EXPRESSÃO duas vezes dentro do mesmo botão: uma no atributo, uma
  // na cor. Duas ocorrências, não uma.
  const vezes = botao.split(estado).length - 1;
  assert.equal(
    vezes,
    2,
    'o `aria-pressed` e a cor do ícone da fila deixaram de ler a MESMA ' +
      `expressão (encontrada ${vezes}x) — foi exatamente assim que um ícone ` +
      'aceso ficou ao lado de "não premido"',
  );
});
