/**
 * A posição tem de sobreviver à navegação — o TERCEIRO conserto do mesmo bug.
 *
 * RELATO DO FUNDADOR
 * ==================
 *   "cliquei no chevron pra baixo pra minimizar e a musica que estava na
 *    metade saiu e voltou para o inicio, entao tentei voltar a musica e acho
 *    que repetiu mais uma vez"
 *
 * A CADEIA, e as TRÊS navegações passam por ela — chevron (`onCollapse`), Back
 * do navegador (`popstate`) e troca de rota (`App.tsx:198`):
 *
 *   desmonta `NowPlayingScreen` -> `VideoOrArtwork` solta o palco
 *   -> `apply(null)` re-parenta o mount -> o navegador RECARREGA o iframe
 *   -> a faixa volta a 0:00
 *
 * ⚠️ OS DOIS CONSERTOS ANTERIORES PARARAM ANTES DO FIM, e é por isso que este
 * teste existe separado:
 *
 *   `minimizeKeepsPlaying`   soltar o palco é obrigatório (senão a música MORRE)
 *   `minimizeDoesNotSkip`    o ENDED do recarregamento não pode pular a faixa
 *   ESTE                     e a posição não pode ser perdida
 *
 * ⚠️ E O "CAMINHO DE RETOMADA JÁ EXISTENTE" QUE DOIS COMENTÁRIOS CITAVAM NUNCA
 * EXISTIU. `startAt` só é honrado na CONSTRUÇÃO (`playerVars.start`), e um
 * recarregamento não constrói nada — o `PlayerHandle` continua o mesmo.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { chamadasEm, contaChamadas, stripComments } from '../lib/testSource';

const SRC = stripComments(
  readFileSync(new URL('./adapters/YouTubeAdapter.ts', import.meta.url), 'utf8'),
);

test('o adapter LEMBRA a posicao que o poll ja le', () => {
  assert.match(SRC, /ultimaPosicao\s*=\s*t/,
    'sem guardar a posicao do poll nao ha para onde voltar depois do reload');
});

test('re-parentar o mount AVISA quem retoma', () => {
  // ⚠️ O PONTO DE CHAMADA, e nao a funcao. Medido duas vezes hoje: arrancar a
  // chamada e deixar a funcao intacta mantinha a suite verde.
  //
  // ⚠️ E POR CONTAGEM, nao por presenca. `chamadasEm` devolve um Set, entao
  // UM aviso e DOIS sao indistinguiveis — apagar so um perderia a posicao em
  // silencio por aquele caminho. O contrato aqui E a contagem: todo caminho
  // que move o iframe avisa.
  const dentro = contaChamadas(SRC, 'followVideoStage');
  const movidas = dentro.get('appendChild') ?? 0;
  assert.equal(movidas, 2,
    'os dois caminhos que movem o iframe sao o palco e o body');
  assert.equal(dentro.get('aoReparentar') ?? 0, movidas,
    'um caminho re-parenta SEM avisar: por ali a posicao se perde em silencio');
});

test('a retomada e ligada ao seguidor do palco', () => {
  // ⚠️ PELA ARVORE. Tres regexes seguidos falharam aqui com o codigo correto
  // — o ultimo so passou porque o envoltorio `() => retomar?.()` coube em 40
  // caracteres. Um regex frouxo o bastante para sobreviver ao refactor
  // tambem sobrevive a REMOCAO da chamada; a arvore nao tem esse dilema.
  const naFabrica = chamadasEm(SRC, 'YouTubeAdapter');
  assert.ok(naFabrica.has('followVideoStage'),
    'o adapter deixou de seguir o palco');
  assert.ok(naFabrica.has('retomar'),
    'a retomada existe mas nao esta ligada — o bug volta inteiro');
});

test('a retomada espera o player ficar pronto antes do seek', () => {
  // O corpo vive DEPOIS de `player` (ver o teste acima), entao a janela vai da
  // atribuicao ate o proximo marco, nunca ate `releaseStage` — que agora fica
  // ANTES e invertia a fatia.
  const i = SRC.indexOf('retomar = () =>');
  const j = SRC.indexOf('const startPolling', i);
  const corpo = SRC.slice(i, j);
  assert.match(corpo, /getDuration\(\)\s*>\s*0/,
    'um seekTo antes de o player ler o video e engolido em silencio');
  assert.match(corpo, /seekTo\(/, 'a retomada nao faz seek');
  assert.match(corpo, /tentativas\s*>\s*\d+/,
    'sem teto de tentativas um embed travado gira para sempre');
});
