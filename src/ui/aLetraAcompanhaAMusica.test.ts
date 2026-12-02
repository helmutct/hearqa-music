/**
 * A linha cantada acende INTEIRA, e as vizinhas ficam apagadas.
 *
 * PEDIDO DIRETO DO FUNDADOR: *"quando as letras estao sendo exibidas elas vao
 * sendo coloridas aos poucos, eu quero que a frase atual seja colorida, mas
 * nao quero letras graduais"*.
 *
 * ⚠️ ESTE ARQUIVO PRENDIA O CONTRÁRIO, e as asserções foram trocadas, não
 * apagadas. Havia aqui um gradiente que percorria as palavras conforme a
 * posição andava — `background-size` animado sobre `background-clip: text`.
 *
 * A MEDIÇÃO QUE O MOTIVOU CONTINUA VERDADEIRA: um `.lrc` marca onde a LINHA
 * começa, e medido neste banco ela dura **3,55s de mediana**, então a letra
 * fica parada esse tempo. Mas a CONCLUSÃO era minha, não dele: a resposta para
 * "a letra fica parada" não precisava ser pintar palavra por palavra
 * (`decisoes-medidas §4.85`).
 *
 * E some junto uma armadilha: sem `background-clip: text`, não há mais como um
 * WebView que o ignore renderizar a letra INVISÍVEL.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const panel = () =>
  stripComments(readFileSync(fileURLToPath(new URL('./LyricsPanel.tsx', import.meta.url)), 'utf8'));

test('A LINHA ATIVA VEM DA FUNÇÃO COMPARTILHADA, não de um reduce local', () => {
  // ⚠️ A MESMA PERGUNTA VIVIA EM DOIS LUGARES. O painel tinha o seu próprio
  // `reduce` sobre `line.time <= pos`, que não para num cue corrompido: toda
  // comparação com NaN é falsa, então ele seguia e podia acender uma linha
  // errada mais adiante. O karaokê já respondia isto corretamente.
  const src = panel();
  assert.match(src, /indiceDaLinhaAtiva\s*\(/, 'o painel voltou a decidir a linha ativa sozinho');
  assert.ok(
    !/\.synced\.reduce\(/.test(src),
    'o `reduce` local voltou — duas respostas para a mesma pergunta, e a daqui ' +
      'não sabe parar num cue corrompido',
  );
});

test('UMA FOLHA DE OUTRA GRAVAÇÃO NÃO SINCRONIZA — mostra o texto', () => {
  // A regra do fundador: *"prefiro esconder, mas só se não for possível
  // arrumar"*. Quando os cues ultrapassam o vídeo por mais do que um
  // deslocamento pode corrigir, o `.lrc` não é desta gravação — pintar uma
  // palavra na hora errada é o único resultado que não se aceita.
  //
  // MEDIDO, por nome: "Deuces Are Wild" (vídeo 152s, letra até 202s),
  // "Biquini Cavadão - Me chama" (135s/185s), "Romeo and Juliet | Radio 2
  // Piano Room" (215s/288s).
  const src = panel();
  assert.match(src, /folhaDeOutraGravacao\s*\(/, 'o painel não consulta a prova de outra gravação');
  assert.match(
    src,
    /if \(lyrics\.synced\.length && !deOutraGravacao\)/,
    'o ramo sincronizado não é desviado quando a folha é de outra gravação — ' +
      'a letra continua a piscar na hora errada',
  );
});

test('e DEGRADA para texto, nunca para uma caixa vazia', () => {
  // ⚠️ O PIOR DOS TRÊS DEGRAUS seria uma caixa em branco: algumas folhas têm
  // tempo e NÃO têm `plain`, então renderizar só `lyrics.plain` ali apagaria
  // palavras que existem. As palavras dos cues são as mesmas; só os tempos não
  // servem.
  assert.match(
    panel(),
    /lyrics\.plain \|\| lyrics\.synced\.map/,
    'o texto corrido não recai nos cues — uma folha sem `plain` deixaria a ' +
      'caixa VAZIA, apagando letra que existe',
  );
});


test('A LINHA ATIVA É PINTADA PELA CLASSE, sem gradiente', () => {
  // O âmbar vem do `className` — a mesma decisão de cor de sempre — e não de
  // um `background-image` que avança com o tempo.
  const s = panel().replace(/\s+/g, ' ');
  assert.match(
    s,
    /i === activeIndex \?[\s\S]{0,200}text-amber-300/,
    'a linha ativa deixou de ganhar o âmbar pela classe',
  );
});

test('⚠️ E NÃO HÁ GRADIENTE NAS PONTAS da janela de letra', () => {
  // Pedido directo do fundador: *"remova o gradiente escuro que tem na
  // primeira e ultima palavra das lyrics"*.
  //
  // Havia um `mask-image` que desvanecia a primeira e a última linha, com o
  // argumento de que um corte duro faz o texto "pular" a cada verso. Ele
  // resolvia isso escurecendo texto LEGÍVEL — e numa janela de 3 linhas num
  // telefone, duas das três ficavam meio apagadas.
  const s = panel().replace(/\s+/g, ' ');
  for (const proibido of ['maskImage', 'WebkitMaskImage', 'mask-image']) {
    assert.ok(
      !s.includes(proibido),
      `\`${proibido}\` voltou ao painel — é o gradiente nas pontas que o ` +
        'fundador pediu para remover',
    );
  }
});

test('⚠️ E NÃO HÁ VARREDURA: nada anda dentro da linha', () => {
  // A asserção que corresponde ao pedido. Qualquer uma destas três trazendo
  // de volta a coloração gradual.
  const s = panel().replace(/\s+/g, ' ');
  for (const proibido of ['backgroundSize', 'backgroundClip', 'WebkitTextFillColor']) {
    assert.ok(
      !s.includes(proibido),
      `\`${proibido}\` voltou ao painel — é a coloração gradual que o fundador ` +
        'pediu para remover: *"nao quero letras graduais"*',
    );
  }
  assert.ok(
    !/progressoNaLinha/.test(s),
    'o painel voltou a calcular quanto da linha já passou — o progresso só ' +
      'servia à varredura',
  );
});
