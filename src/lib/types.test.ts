/**
 * A FORMA DA MOLDURA VEM DE UM FATO, O RÓTULO RESPONDE OUTRA PERGUNTA.
 *
 * Estes dois predicados parecem o mesmo e não são, e confundi-los produziu
 * tarjas pretas em volta de todo clipe do app.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { isOfficialVideo, mountsVideoFrame } from './types';

test('a moldura é 16:9 para QUALQUER faixa do YouTube, não só as rotuladas', () => {
  // O bug que o fundador viu: "Evidências" é um clipe da VEVO cujo título não
  // diz "Official Video", então o rótulo o chamava de áudio e o iframe 16:9
  // era servido numa caixa quadrada.
  //
  // Medido na tabela de produção: `version` ausente em 6.102/6.102 linhas, e
  // 87% dos 9.830 candidatos classificam como `unknown` pelo título. O rótulo
  // nunca vai decidir bem a forma da caixa.
  assert.equal(mountsVideoFrame({ adapter: 'youtube' }), true);
  assert.equal(mountsVideoFrame({ adapter: 'direct' }), false);
});

test('o rótulo continua respondendo a pergunta DELE', () => {
  // `isOfficialVideo` não foi substituído: responde "vale a pena MOSTRAR?",
  // que é sobre conteúdo. `mountsVideoFrame` responde "que forma tem a caixa?".
  assert.equal(isOfficialVideo({ version: 'official_video' }), true);
  assert.equal(isOfficialVideo({ version: 'unknown' }), false);
  assert.equal(isOfficialVideo({ version: null }), false);
});
