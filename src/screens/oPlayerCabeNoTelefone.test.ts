/**
 * O player cabe — e é tocável — em telefone, tablet, em pé e deitado.
 *
 * ⚠️ TRÊS DEFEITOS MEDIDOS NO NAVEGADOR, num iframe de tamanho real a correr
 * o app, varrendo nove tamanhos. Nenhum deles aparecia na suíte: são todos de
 * LAYOUT, e o layout só existe quando há uma caixa verdadeira.
 *
 * 1. ⚠️ O VÍDEO NÃO EXISTIA NO TELEFONE DEITADO
 *
 *        776x356   quadro   0x0      <- invisível
 *        840x386   quadro  16x9
 *        928x426   quadro  65x37
 *
 *    E `Previous` ficava em **x = -12**: meio botão fora do ecrã.
 *
 *    A causa é o ciclo que o comentário do RETRATO em `NowPlayingScreen` já
 *    descreve: o quadro é `h-auto` + `aspect-ratio`, o filho é `h-full`, e
 *    nenhum tem dimensão fixa. `items-center` fazia o item encolher ao
 *    conteúdo em vez de receber altura, e ambos resolviam a zero. A coluna
 *    deitada nunca recebeu o conserto que a vertical recebeu.
 *
 *    ⚠️ E `items-stretch` NÃO ERA A RESPOSTA, apesar de também dar tamanho:
 *    medido, 405x256 = ratio **1.58**, porque força a altura e esmaga o 16:9.
 *
 * 2. ⚠️ O BOTÃO DE FECHAR ERA ESMAGADO A METADE
 *
 *        vp 356   cabeçalho precisa 352, tem 308   -> Close 22x44
 *        vp 386   precisa 352, tem 338             -> Close 30x44
 *
 *    `h-11 w-11` é só o tamanho HIPOTÉTICO de um item flex. Sem `shrink-0`, o
 *    flex encolhe quem puder — e o `Close` era o único que podia.
 *
 * 3. ⚠️ A BARRA DE PROCURA TINHA 4px DE ALTURA
 *
 *        279x4 no telefone, 648x4 no tablet
 *
 *    O alvo mais arrastado do player, com 4px. Um polegar tem ~9mm.
 *
 * Estes testes prendem as CAUSAS, não os números — um teste que afirmasse
 * "408x229" partiria no dia em que o design mudasse de propósito.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

/**
 * O alvo declarado é de PELO MENOS 44px?
 *
 * ⚠️ NÃO COMPARA COM `44` LITERAL, e isto nasceu de uma falha minha repetida:
 * uma asserção que exige exactamente `min-h-[44px]` **recusa** alguém a subir
 * para 48, que é mais acessível e não menos. Uma guarda que recusa o correcto
 * é desligada por quem lhe bate — já aconteceu aqui com a faixa da barra de
 * procura, e voltou a acontecer com a mini-barra.
 */
function alvoMinimo(classe: string, prop: 'min-h' | 'min-w' = 'min-h'): number {
  const m = new RegExp(`${prop}-\\[(\\d+)px\\]`).exec(classe);
  return m ? Number(m[1]) : 0;
}

const ler = (rel: string) =>
  stripComments(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'));

const PLAYER = ler('./NowPlayingScreen.tsx');
const MIC = ler('../ui/AmbientMicButton.tsx');
const SCRUBBER = ler('../ui/Scrubber.tsx');
const FILA = ler('../ui/QueuePanel.tsx');
const MINI = ler('../ui/NowPlayingBar.tsx');
const BUSCA = ler('./SearchScreen.tsx');
const AJUSTES = ler('./SettingsScreen.tsx');

test('⚠️ A COLUNA DEITADA NÃO PODE USAR `items-center` — o vídeo some', () => {
  // MEDIDO: 0x0 num telefone deitado. `items-center` encolhe o item ao
  // conteúdo, e um quadro `h-auto`+`aspect-ratio` com filho `h-full` não tem
  // conteúdo com altura — os dois resolvem a zero.
  const coluna = /'flex min-h-0 w-\[56%\] shrink-0 ([^']*)'/.exec(PLAYER);
  assert.ok(coluna, 'a coluna do palco deitado mudou de forma — reveja a medição');
  assert.ok(
    !/items-center/.test(coluna[1]),
    'a coluna deitada voltou a `items-center` — o vídeo volta a 0x0 num '
      + 'telefone deitado, e `Previous` volta a sair do ecrã (x=-12)',
  );
  assert.ok(
    !/items-stretch/.test(coluna[1]),
    '`items-stretch` dá tamanho mas força a altura: medido 405x256 = ratio '
      + '1.58, e o vídeo deixa de ser 16:9',
  );
  assert.match(
    coluna[1],
    /flex-col/,
    'a coluna deitada deixou de ser `flex-col` — é o que o layout `wide` já '
      + 'usa, e o que centra sem forçar altura',
  );
});

test('⚠️ O BOTÃO DE FECHAR NÃO PODE ENCOLHER', () => {
  // O cabeçalho pede mais largura do que um telefone pequeno tem, e o flex
  // encolhe quem puder. Sem `shrink-0` este é o único candidato.
  const fechar = PLAYER.slice(PLAYER.indexOf('onClick={onCollapse}'));
  const classe = /className=\{`([^`]*)`\}/.exec(fechar);
  assert.ok(classe, 'o botão de fechar mudou de forma');
  assert.match(
    classe[1],
    /shrink-0/,
    'o botão de FECHAR voltou a poder encolher — medido 22x44 num telefone '
      + 'de 356px, metade do alvo mínimo, no botão que sai do player',
  );
});

test('⚠️ O BOTÃO DE VOZ NÃO GASTA LARGURA ONDE NÃO TEM RÓTULO', () => {
  // O rótulo é `hidden sm:inline`, mas `px-3`+`gap-2` ficavam na mesma: 68px
  // para mostrar um ícone e espaço vazio, num cabeçalho que não cabia.
  const classe = /className=\{`press-scale inline-flex([^`]*)`/.exec(MIC);
  assert.ok(classe, 'o botão de voz mudou de forma');
  const base = classe[1].split('${')[0];
  for (const gasto of [/(^|\s)px-\d/, /(^|\s)gap-\d/]) {
    assert.ok(
      !gasto.test(base),
      'o botão de voz voltou a gastar largura sem rótulo — o cabeçalho deixa '
        + 'de caber a 356px e o flex esmaga o `Close`',
    );
  }
  // ⚠️ A DIRECÇÃO OPOSTA: o alvo continua a ser 44, e o padding volta com o
  // rótulo. Sem isto, "não gastar largura" seria satisfeito por um botão
  // minúsculo, que é um defeito pior.
  assert.ok(alvoMinimo(base, 'min-w') >= 44, 'o botão de voz perdeu o alvo mínimo');
  assert.ok(alvoMinimo(base) >= 44, 'o botão de voz perdeu o alvo mínimo');
  assert.match(
    classe[1],
    /sm:(gap-2|px-3)/,
    'o padding deixou de voltar em `sm` — onde o rótulo aparece ele é preciso',
  );
});

test('⚠️ A BARRA DE PROCURA É UM ALVO DE 44px, com faixa fina', () => {
  // Medido a 4px de altura. É o controlo mais arrastado do player.
  assert.ok(
    !/className=\{`h-1 /.test(SCRUBBER),
    'a barra de procura voltou a 4px de altura — o alvo mais arrastado do '
      + 'player, impossível de acertar com o polegar',
  );
  assert.match(SCRUBBER, /className=\{`h-11 /, 'o alvo da barra deixou de ser 44px');
  // ⚠️ E A FAIXA TEM DE CONTINUAR FINA: crescer o alvo sem isto pinta uma
  // barra de 44px de altura, que é outro defeito.
  // ⚠️ A ASSERÇÃO É "FINA", NÃO "4px" — e isto nasceu de uma falha minha na
  // direcção oposta: a primeira versão exigia exactamente `4px`, e recusava
  // uma mudança legítima de design para 6px. Uma guarda que recusa o correcto
  // é desligada por quem lhe bate. O que importa é que a faixa seja MUITO
  // menor que o alvo, não o número exacto.
  const faixa = /backgroundSize: '100% (\d+)px'/.exec(SCRUBBER);
  assert.ok(
    faixa,
    'a faixa visual deixou de ser pintada como banda — o alvo de 44px passa a '
      + 'ser pintado inteiro e a barra fica gorda',
  );
  assert.ok(
    Number(faixa[1]) <= 12,
    `a faixa visual subiu para ${faixa[1]}px — deixa de ser uma barra fina e `
      + 'passa a pintar o alvo, que existe só para o polegar',
  );
  assert.match(SCRUBBER, /backgroundPosition: 'center'/, 'a faixa saiu do centro');
});

test('⚠️ APAGAR A FILA É UM ALVO DE 44px', () => {
  // Medido 337x32. É a única acção destrutiva da coluna da fila.
  const botao = FILA.slice(FILA.indexOf('player.clearQueue()'));
  const classe = /className=\{`([^`]*)`\}/.exec(botao);
  assert.ok(classe, 'o botão de limpar a fila mudou de forma');
  assert.ok(
    alvoMinimo(classe[1]) >= 44,
    'limpar a fila voltou a 32px — é destrutivo, e errar o alvo apaga a fila',
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// A MESMA VARREDURA, NAS OUTRAS TELAS. Quatro defeitos medidos no navegador,
// nos mesmos nove tamanhos. Fila, Biblioteca e Playlist passaram limpas em
// todos; estes são os que não passaram.
// ─────────────────────────────────────────────────────────────────────────────

test('⚠️ A MINI-BARRA: o alvo que abre o player tem 44px', () => {
  // MEDIDO **109x40** num telefone. A altura vinha só da capa de 40px lá
  // dentro, sem `min-h` nenhum — e este é o caminho de VOLTA para a música a
  // partir de qualquer ecrã do app.
  const botao = MINI.slice(MINI.indexOf('onClick={onExpand}'));
  const classe = /className=\{`([^`]*)`\}/.exec(botao);
  assert.ok(classe, 'o botão da faixa na mini-barra mudou de forma');
  assert.ok(
    alvoMinimo(classe[1]) >= 44,
    'o alvo que abre o player na mini-barra voltou a depender da altura da '
      + 'capa — medido 109x40, e é o caminho de volta para a música',
  );
});

test('⚠️ A BUSCA: o campo é um `<label>`, não só uma pílula alta', () => {
  // MEDIDO: pílula 36px, `<input>` 20px. E crescer só a pílula NÃO bastava —
  // um toque nos 12px de cima atingia o `<div>`, o campo não ganhava foco e o
  // teclado não abria. Um alvo de 44px que só responde nos 20 do meio é um
  // alvo de 20.
  const pil = /className=\{`flex min-h-\[(\d+)px\] flex-1 items-center gap-2 rounded-full/.exec(BUSCA);
  assert.ok(pil && Number(pil[1]) >= 44, 'a pílula da busca perdeu o alvo de 44px');
  const i = pil ? BUSCA.indexOf(pil[0]) : -1;
  // ⚠️ A TAG IMPORTA, e é a parte que uma asserção sobre altura não apanha:
  // só um `<label>` faz o toque em QUALQUER ponto focar o campo.
  const abertura = BUSCA.lastIndexOf('<', i);
  assert.equal(
    BUSCA.slice(abertura, abertura + 6),
    '<label',
    'a pílula da busca deixou de ser um `<label>` — volta a haver 12px no topo '
      + 'onde o toque não foca o campo e o teclado não abre',
  );
});

test('⚠️ AJUSTES: o selector de língua tem 44px', () => {
  // MEDIDO 111x31 (`py-1.5`). É o ÚNICO controlo desta tela — errá-lo não
  // deixa alternativa nenhuma.
  const sel = AJUSTES.slice(AJUSTES.indexOf('<select'));
  const classe = /className=\{`([^`]*)`\}/.exec(sel);
  assert.ok(classe, 'o selector de língua mudou de forma');
  assert.ok(
    alvoMinimo(classe[1]) >= 44,
    'o selector de língua voltou a 31px — é o único controlo da tela de ajustes',
  );
});
