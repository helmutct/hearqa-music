/**
 * O nome da música cabe, e continua sendo o nome da música.
 *
 * O RELATO: *"na playlist o nome da musica nao cabe"*.
 *
 * MEDIDO em 95 faixas reais de "anos 80", na fonte da lista:
 *
 *     numa linha de 189px     cabem   7 de 95   (7%)
 *     em duas linhas          cabem  75 de 95   (79%)
 *     em duas, JÁ LIMPAS      cabem  91 de 95   (96%)
 *
 * ⚠️ A LIMPEZA É O MAIOR GANHO, não as linhas: dos 94 parênteses no lote,
 * **88 eram proveniência** e 6 carregavam nome. Tirar o ruído baixa a mediana
 * de **303px para 200px** (`decisoes-medidas §4.84`).
 */

import assert from 'node:assert/strict';
import { describe, it, test } from 'node:test';

import { tituloDaFaixa } from './tituloDaFaixa';

describe('a papelada do upload sai', () => {
  it('os casos reais medidos, por nome', () => {
    assert.equal(
      tituloDaFaixa('The Outfield - Your Love (Official HD Video)'),
      'The Outfield - Your Love',
    );
    assert.equal(
      tituloDaFaixa('Erasure - A Little Respect (Official HD Music Video)'),
      'Erasure - A Little Respect',
    );
    assert.equal(
      tituloDaFaixa('Geraldo Azevedo - Taxi Lunar (Pseudo Video)'),
      'Geraldo Azevedo - Taxi Lunar',
    );
  });

  it('um ano solto é edição, não nome', () => {
    assert.equal(tituloDaFaixa('Fagner - Revelação (1978)'), 'Fagner - Revelação');
  });

  it('a cauda depois da barra é marca de canal', () => {
    assert.equal(
      tituloDaFaixa('Hello - Adele | Karaoke Version | KaraFun'),
      'Hello - Adele',
    );
  });

  it('marcadores empilhados saem todos', () => {
    assert.equal(
      tituloDaFaixa('a-ha - Take On Me (Official Video) (Remastered 2017)'),
      'a-ha - Take On Me',
    );
  });
});

describe('⚠️ MAS O NOME DA MÚSICA FICA', () => {
  it('o caso que proíbe apagar todo parêntese', () => {
    // ESTE É O CASO QUE SEPARA ESTA FUNÇÃO DO `_clean_title` DO SERVIDOR.
    // Lá, apagar todo `( … )` é CORRETO — o resultado é uma QUERY de busca.
    // Aqui o texto é para uma pessoa ler, e "Don't You" não é o nome da
    // música.
    assert.equal(
      tituloDaFaixa("Simple Minds - Don't You (Forget About Me) (Official Video)"),
      "Simple Minds - Don't You (Forget About Me)",
    );
  });

  it('outros que o lote real trazia, por nome', () => {
    for (const [bruto, esperado] of [
      ['Sweet Dreams (Are Made Of This)', 'Sweet Dreams (Are Made Of This)'],
      ['Playing With My Heart (Who Loves Me)', 'Playing With My Heart (Who Loves Me)'],
    ] as const) {
      assert.equal(tituloDaFaixa(bruto), esperado);
    }
  });
});

describe('nunca devolve menos que nada', () => {
  it('um título que é SÓ papelada volta inteiro', () => {
    // Melhor mostrar o que veio do que mostrar nada: uma linha vazia na lista
    // é pior que um nome feio.
    assert.equal(tituloDaFaixa('(Official Video)'), '(Official Video)');
  });

  it('vazio, nulo e indefinido não quebram', () => {
    assert.equal(tituloDaFaixa(''), '');
    assert.equal(tituloDaFaixa(null), '');
    assert.equal(tituloDaFaixa(undefined), '');
  });

  it('um título já limpo passa intacto', () => {
    // A maioria das faixas não tem papelada, e mexer nelas seria só risco.
    assert.equal(tituloDaFaixa('Desireless - Voyage Voyage'), 'Desireless - Voyage Voyage');
    assert.equal(tituloDaFaixa('Avôhai'), 'Avôhai');
  });
});

test('⚠️ O GANHO DE LARGURA É REAL, não cosmético', () => {
  // A asserção que corresponde ao relato. Não mede pixels (isso depende da
  // fonte, que o `node --test` não tem), mas mede a PROPORÇÃO: um título real
  // encolhe o suficiente para a diferença entre caber e não caber.
  const brutos = [
    'The Outfield - Your Love (Official HD Video)',
    'Rick Astley - Never Gonna Give You Up (Official Video)',
    'Bruce Springsteen - Born in the U.S.A. (Official Video)',
    'Europe - The Final Countdown (Official Video)',
  ];
  for (const b of brutos) {
    const limpo = tituloDaFaixa(b);
    assert.ok(
      limpo.length < b.length * 0.85,
      `"${b}" encolheu só para ${limpo.length} de ${b.length} caracteres — a ` +
        'limpeza deixou de valer a pena e as duas linhas não bastam',
    );
  }
});
