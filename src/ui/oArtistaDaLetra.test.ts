/**
 * O canal do YouTube não é o artista — e às vezes a resposta certa é NINGUÉM.
 *
 * O DEFEITO MEDIDO. `artistOf` devolve `subtitle`, que numa faixa do YouTube é
 * o nome do CANAL. Nas cenas reais do app:
 *
 *     Piccologollum    ->  pink floyd - another brick in the wall
 *     catman916        ->  "The Girl from Ipanema"
 *     ByeBabyBlues     ->  JOÃO GILBERTO feat STAN GETZ - So Danço Samba
 *     acdcVEVO         ->  AC/DC - Highway to Hell
 *
 * O servidor já salva a maioria: ele ignora o canal quando o TÍTULO se
 * autodescreve. Mas num título NU o canal é a única atribuição que existe, e
 * ele confia nele por desenho. Medido contra o servidor:
 *
 *     artist=catman916  title="The Girl from Ipanema"   found=false
 *     artist=(vazio)    title="The Girl from Ipanema"   found=true, 54 linhas
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { artistaParaLetra } from './LyricsPanel';
import type { MediaEnvelope } from '../lib/types';

const faixa = (title: string, channelTitle: string): MediaEnvelope =>
  ({ id: 'v', kind: 'music', adapter: 'youtube', title, subtitle: channelTitle,
     src: 'v', provider: { id: 'youtube', label: 'YouTube' } }) as MediaEnvelope;

test('um título NU não manda o canal — ele não é ninguém', () => {
  // O caso medido: `catman916` fazia o LRCLIB devolver NADA para uma das
  // músicas mais conhecidas do mundo.
  assert.equal(artistaParaLetra(faixa('The Girl from Ipanema', 'catman916')), '');
  assert.equal(artistaParaLetra(faixa('Thunderstruck', 'SomeUploader99')), '');
});

test('um título que SE DESCREVE manda o canal junto', () => {
  // ⚠️ O canal continua indo, e não é descuido: é a prova que o servidor usa
  // para decidir se a atribuição do título é real. Tirá-lo abriria o bug de
  // música errada que `_title_credits_other_artist` existe para fechar.
  assert.equal(
    artistaParaLetra(faixa('pink floyd - another brick in the wall', 'Piccologollum')),
    'Piccologollum',
  );
  assert.equal(
    artistaParaLetra(faixa('AC/DC - Highway to Hell', 'acdcVEVO')),
    'acdcVEVO',
  );
});

test('o travessão vale em qualquer uma das três grafias', () => {
  // Hífen, en-dash e em-dash — o YouTube tem as três, e o servidor divide
  // pelas três (`re.split(r"\s[-–—]\s")`).
  for (const traco of ['-', '–', '—']) {
    assert.equal(
      artistaParaLetra(faixa(`Queen ${traco} Bohemian Rhapsody`, 'Queen Official')),
      'Queen Official',
      `o traço "${traco}" deixou de contar como título que se descreve`,
    );
  }
});

test('um traço SEM espaços não é separador', () => {
  // "Spider-Man" e "Jay-Z" são nomes, não "artista - título". O servidor exige
  // espaço dos dois lados pela mesma razão.
  assert.equal(artistaParaLetra(faixa('Spider-Man Theme', 'AlgumCanal')), '');
});
