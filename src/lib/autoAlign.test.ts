/**
 * O único deslocamento de letra que se PROVA, em vez de se adivinhar.
 *
 * O PEDIDO QUE ISTO ATENDE. O fundador: *"nao adianta ter letra e nao
 * sincronizar bem"*, e depois a regra — *"prefiro esconder, mas só se não for
 * possível arrumar"*. Esta é a parte do "arrumar": a correção que o app aplica
 * sozinho, sem ninguém tocar em nada, porque *"esse app é pra ouvir musica,
 * ninguem vai ficar sicronizando letra"*.
 *
 * O QUE NÃO SE PODE ADIVINHAR, e é metade do valor deste módulo: quando os
 * cues acabam ANTES do vídeo, a sobra é ou um outro (correto) ou enchimento na
 * frente (errado), e nada distingue. Uma fórmula ali seria chute em cima das
 * 24 de 27 faixas medidas que JÁ funcionam.
 *
 * Portado de `hearqa-karaoke/src/lib/autoAlign.ts` com os seus 5 testes, mais
 * as asserções do invólucro novo e da precedência.
 */

import assert from 'node:assert/strict';
import { describe, it, test } from 'node:test';

// AS FUNÇÕES REAIS, importadas.
//
// O karaokê registra por que isto importa: o teste dele declarava o seu próprio
// `autoOffset()` sob o comentário "Mirrors the rule in `KaraokeScreen`" — então
// afirmava contra uma CÓPIA e ficava verde fizesse o componente o que fizesse.
// E não é teoria: ainda nesta sessão, uma asserção minha que calculava a conta
// à mão ficou VERDE com o sinal invertido (`decisoes-medidas §4.71`).
import { autoOffset, autoOffsetParaCues, folhaDeOutraGravacao } from './autoAlign';
import { correctedPosition } from './syncOffset';

describe('o deslocamento que se prova', () => {
  it('puxa para trás quando as palavras duram mais que o áudio', () => {
    // Elvis, medido no karaokê: cues até 172,1s num upload de 170s.
    assert.ok(Math.abs(autoOffset(172.1, 170) - -2.1) < 0.01);
  });

  it('NÃO FAZ NADA quando o vídeo é mais longo — essa sobra é incognoscível', () => {
    // Um outro e enchimento na frente são indistinguíveis só pela duração.
    assert.equal(autoOffset(172.1, 181), 0);
    assert.equal(autoOffset(349, 355), 0);
    assert.equal(autoOffset(171, 187), 0);
  });

  it('ignora excedente abaixo de um segundo como arredondamento', () => {
    assert.equal(autoOffset(180.4, 180), 0);
  });

  it('NUNCA devolve positivo — só sabe adiantar, nunca atrasar', () => {
    for (const [cue, dur] of [[172, 170], [300, 250], [100, 99.5]] as const) {
      assert.ok(autoOffset(cue, dur) <= 0, `autoOffset(${cue}, ${dur}) atrasou a letra`);
    }
  });

  it('é inerte sem duração, em vez de presumir uma', () => {
    assert.equal(autoOffset(172, 0), 0);
  });
});

describe('acima de meio minuto é outra gravação, não desalinhamento', () => {
  it('⚠️ ABSTÉM-SE em vez de devolver um valor que o clamp vai cortar', () => {
    // ESTE É O CASO QUE UM TESTE ME ENSINOU. Eu tinha classificado as duas
    // faixas medidas como "arrumáveis por aritmética":
    //
    //     Biquini Cavadão - Me chama              vídeo 135s, cues até 185s
    //     Romeo and Juliet | Radio 2 Piano Room   vídeo 215s, cues até 288s
    //
    // Mas `correctedPosition` limita a ±30s — *"a cue sheet off by more than
    // half a minute is the WRONG cue sheet, not a nudge-able one"* — então o
    // −50 virava −30 e o último verso continuava fora do vídeo. Devolver um
    // número que vai ser truncado em silêncio finge um conserto.
    assert.equal(autoOffsetParaCues([{ time: 185 }], 135), 0);
    assert.equal(autoOffsetParaCues([{ time: 288 }], 215), 0);
  });

  it('⚠️ e NÃO esconde uma letra só por ela ser CURTA — Layla é a prova', () => {
    // A GUARDA CONTRA O DEGRAU QUE EU IA CONSTRUIR E A MEDIÇÃO MATOU.
    //
    // Medidas 222 faixas (pareadas sem rede), a cobertura mediana é 0,92. As
    // mais baixas NÃO são letras erradas — são instrumentais:
    //
    //     0,31  Layla, 423s            o coda de piano de 3 minutos
    //     0,45  Haja O Que Houver      intro/outro longos
    //     0,65  Táxi Lunar | Uma Geral do Azevedo   <- a única errada
    //
    // Testados os cortes 0,30/0,40/0,50/0,65: TODOS escondem Layla primeiro.
    // Não há corte que apanhe a entrevista sem esconder letra certa, então
    // esta função não pode começar a opinar sobre cobertura.
    for (const [ultimoCue, duracao] of [
      [130, 423], // Layla
      [122, 270], // Haja O Que Houver
      [300, 459], // Romeo and Juliet, ao vivo
      [208, 321], // Táxi Lunar — errada, mas indistinguível das de cima
    ] as const) {
      assert.equal(
        folhaDeOutraGravacao(ultimoCue, duracao),
        false,
        `letra curta (${ultimoCue}s em ${duracao}s) foi tratada como outra ` +
          'gravação — isso esconde a Layla, cuja letra está certa',
      );
    }
  });

  it('e DIZ que é outra gravação, para o desvio para texto consumir', () => {
    assert.equal(folhaDeOutraGravacao(185, 135), true);
    assert.equal(folhaDeOutraGravacao(288, 215), true);
    // Dentro do limite é desalinhamento comum, não outra gravação.
    assert.equal(folhaDeOutraGravacao(172.1, 170), false);
    // E sem duração não se afirma nada.
    assert.equal(folhaDeOutraGravacao(185, 0), false);
  });
});

describe('a folha de cues inteira', () => {
  it('usa o ÚLTIMO cue, que é o que prova o excedente', () => {
    const cues = [{ time: 12 }, { time: 90 }, { time: 172.1 }];
    assert.ok(Math.abs(autoOffsetParaCues(cues, 170) - -2.1) < 0.01);
  });

  it('acha o maior mesmo se a lista vier desordenada', () => {
    // O servidor ordena, mas um painel não deve depender de um detalhe de
    // outro processo: se vier fora de ordem, pegar o último do array daria 0.
    assert.ok(Math.abs(autoOffsetParaCues([{ time: 172.1 }, { time: 12 }], 170) - -2.1) < 0.01);
  });

  it('letra só em texto corrido não produz correção nenhuma', () => {
    assert.equal(autoOffsetParaCues([], 135), 0);
  });

  it('um cue corrompido não contamina a conta', () => {
    // ⚠️ Um NaN aqui chegaria ao CSS como posição inválida e a letra pararia
    // de acompanhar, sem nada na tela explicando por quê.
    assert.equal(autoOffsetParaCues([{ time: Number.NaN }], 135), 0);
    assert.ok(
      Math.abs(autoOffsetParaCues([{ time: Number.NaN }, { time: 172.1 }], 170) - -2.1) < 0.01,
    );
  });
});

// ── A ligação ao sinal: o efeito, não o número ───────────────────────────────

test('O ÚLTIMO VERSO PASSA A CABER DENTRO DO VÍDEO', () => {
  // A asserção que liga `autoOffset` à convenção de sinal, e a única que mede
  // o EFEITO em vez do número.
  //
  // ⚠️ PERGUNTA À FUNÇÃO REAL. Calcular `ultimoCue + off` à mão aqui ficaria
  // verde com `correctedPosition` invertido — medido, foi o que aconteceu com
  // a primeira versão desta asserção no karaokê.
  for (const [ultimoCue, duracao] of [[172.1, 170], [200, 180], [150, 130]] as const) {
    const off = autoOffset(ultimoCue, duracao);
    const noFim = correctedPosition(duracao, off);
    assert.ok(
      noFim >= ultimoCue,
      `no fim do vídeo (${duracao}s) a posição corrigida é ${noFim} e o último ` +
        `verso é ${ultimoCue}s — ele nunca acenderia, então o sinal está invertido`,
    );
  }
});

test('e uma música que JÁ CABE não é mexida', () => {
  // ⚠️ A GUARDA NA DIREÇÃO OPOSTA, e a que protege a maioria: 24 das 27 faixas
  // medidas estão certas. Uma regra que as deslocasse seria uma regressão
  // muito maior que o problema que conserta.
  for (const [ultimoCue, duracao] of [[134, 149], [208, 321], [170, 170.5]] as const) {
    assert.equal(
      autoOffset(ultimoCue, duracao),
      0,
      `cues até ${ultimoCue}s num vídeo de ${duracao}s já cabem — mexer aqui ` +
        'desloca uma letra que estava certa',
    );
  }
});
