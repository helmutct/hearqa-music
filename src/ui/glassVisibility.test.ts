/**
 * Os controles nunca ficam inalcançáveis.
 *
 * Cada teste aqui é uma forma de alguém ficar a olhar para um vídeo sem ter
 * como pausá-lo. O pedido do fundador foi *"como o youtube"* e **"precisa
 * funcionar em qualquer device"** — e "qualquer device" é exatamente onde esta
 * tabela ganha dentes: o que funciona com um rato (passar por cima) não existe
 * num telemóvel, e o que funciona num telemóvel (tocar) não existe numa TV.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ESCONDER_APOS_MS, vidroVisivel, type EstadoDoVidro } from './glassVisibility';

/** Tocando, com rato, sinal agora mesmo — o caso em que esconder É correto. */
const BASE: EstadoDoVidro = {
  modo: 'mouse',
  tocando: true,
  carregando: false,
  temFaixa: true,
  temFoco: false,
  ultimoSinalEm: 1000,
  agora: 1000,
  dispensado: false,
};

const com = (p: Partial<EstadoDoVidro>): EstadoDoVidro => ({ ...BASE, ...p });

describe('o vidro some sozinho, mas nunca prende ninguém', () => {
  it('COM O RATO PARADO, some depois do tempo', () => {
    assert.equal(vidroVisivel(com({ agora: 1000 + ESCONDER_APOS_MS - 1 })), true);
    assert.equal(vidroVisivel(com({ agora: 1000 + ESCONDER_APOS_MS })), false);
  });

  it('⚠️ PAUSADO NUNCA SOME — é o botão de play a desaparecer', () => {
    // O caso que o fundador confirmou, e o que o YouTube faz. Um player
    // pausado sem controles não tem forma VISÍVEL de voltar a tocar.
    const muitoDepois = { agora: 1000 + ESCONDER_APOS_MS * 10 };
    assert.equal(vidroVisivel(com({ ...muitoDepois, tocando: false })), true);
  });

  it('⚠️ E NEM UM ESCONDER DELIBERADO sobrevive a uma pausa', () => {
    // A ordem das guardas importa: `dispensado` vem DEPOIS de `tocando`. Se
    // viesse antes, quem escondeu os controles e depois pausou ficaria sem
    // nenhuma forma visível de retomar.
    assert.equal(
      vidroVisivel(com({ tocando: false, dispensado: true, agora: 99999 })),
      true,
      'pausado e dispensado deixou o player sem botão de play',
    );
  });

  it('A CARREGAR fica à vista — o spinner vive dentro do play', () => {
    // `TransportControls` desenha um `role="status"` no lugar do ícone de
    // play enquanto `buffering`. Escondê-lo esconde o único sinal de vida, e
    // o player parece travado.
    assert.equal(
      vidroVisivel(com({ carregando: true, agora: 99999 })),
      true,
      'o único indicador de carregamento ficou invisível',
    );
  });

  it('SEM FAIXA fica à vista', () => {
    assert.equal(vidroVisivel(com({ temFaixa: false, agora: 99999 })), true);
  });
});

describe('cada device tem a SUA forma de os chamar de volta', () => {
  it('⚠️ NUMA TV ficam SEMPRE à vista — não há ponteiro nem hover', () => {
    // Num comando não existe "mexer o rato". Esconder ali significa que a
    // pessoa teria de carregar numa tecla ao calhar para descobrir que há
    // controles — que é o mesmo que não os ter.
    assert.equal(
      vidroVisivel(com({ modo: 'remote', agora: 1000 + ESCONDER_APOS_MS * 100 })),
      true,
      'uma TV ficou sem controles e sem forma de os pedir',
    );
  });

  it('O TECLADO manda enquanto o foco estiver lá dentro', () => {
    // Sem isto o foco fica num botão invisível: o Tab não mostra nada, e o
    // Enter a seguir faz algo que ninguém conseguia antever.
    assert.equal(
      vidroVisivel(com({ temFoco: true, agora: 1000 + ESCONDER_APOS_MS * 10 })),
      true,
      'o foco do teclado ficou num controlo invisível',
    );
  });

  it('⚠️ NUM TOQUE, o `dispensado` é o que faz o segundo toque esconder', () => {
    // No telemóvel não há hover: o toque alterna. Sem honrar o `dispensado`,
    // o toque para esconder voltaria a MOSTRAR (porque re-arma o sinal), que
    // é o defeito que o `hearqa-tv` regista por extenso.
    assert.equal(vidroVisivel(com({ modo: 'touch', dispensado: true })), false);
    assert.equal(vidroVisivel(com({ modo: 'touch', dispensado: false })), true);
  });

  it('o rato e o toque partilham a mesma contagem', () => {
    const tarde = 1000 + ESCONDER_APOS_MS;
    for (const modo of ['mouse', 'touch', 'keyboard'] as const) {
      assert.equal(vidroVisivel(com({ modo, agora: tarde })), false, modo);
    }
  });
});

describe('nunca há um estado sem saída', () => {
  it('⚠️ A INVARIANTE: ou está à vista, ou há como o chamar', () => {
    // Varre o espaço todo. Um estado escondido só é aceitável se houver um
    // gesto que o traga de volta: mexer/tocar (que repõe `ultimoSinalEm`) ou
    // o Tab (que põe `temFoco`). Esconder com a música PARADA, ou numa TV,
    // não tem volta — e é isso que esta varredura prende.
    for (const modo of ['mouse', 'touch', 'keyboard', 'remote'] as const) {
      for (const tocando of [true, false]) {
        for (const dispensado of [true, false]) {
          for (const carregando of [true, false]) {
            const estado = com({
              modo,
              tocando,
              dispensado,
              carregando,
              agora: 1000 + ESCONDER_APOS_MS * 5,
            });
            const visivel = vidroVisivel(estado);
            if (visivel) continue;
            assert.ok(
              tocando,
              `escondido com a música parada (${modo}) — sem botão de play visível`,
            );
            assert.ok(!carregando, `escondido a carregar (${modo}) — sem sinal de vida`);
            assert.notEqual(modo, 'remote', 'escondido numa TV — não há como o pedir');
          }
        }
      }
    }
  });
});
