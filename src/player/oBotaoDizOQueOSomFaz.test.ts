/**
 * O botão mostra ⏸ quando a música toca, e ▶ quando não.
 *
 * O DEFEITO, relatado pelo fundador com a tela na frente: *"esta aparecendo o
 * botao com icone de play, mas já esta reproduzindo, deveria ser pause"*.
 * Reproduzido no navegador: Mariza tocando em 0:21 de 4:15, letra acompanhando
 * em âmbar — e o botão dizendo Play.
 *
 * A CAUSA: `onStateChange` do YouTube só dispara em MUDANÇAS. Quando o vídeo
 * já está em PLAYING no instante em que `onPlayingChange` é registrado — um
 * iframe recarregado por re-parentagem, ou um play que venceu a corrida da
 * montagem — o evento que diria "está tocando" JÁ PASSOU, e nada mais o emite.
 * `playing` ficava `false` para sempre, e o botão é honesto: ele mostra o que
 * o estado diz.
 *
 * ⚠️ É A MESMA FAMÍLIA DO SPINNER ETERNO (`decisoes-medidas §4.55`): estado que
 * depende de um evento que pode ter acontecido antes de alguém escutar. O
 * conserto é o mesmo em forma — ao registrar, LER O ESTADO ATUAL.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const SINGLETON = stripComments(
  readFileSync(fileURLToPath(new URL('./musicPlayerSingleton.ts', import.meta.url)), 'utf8'),
);

const ADAPTER = stripComments(
  readFileSync(fileURLToPath(new URL('./adapters/YouTubeAdapter.ts', import.meta.url)), 'utf8'),
);

/** O corpo de `onPlayingChange`, sem os comentários que citam o conserto. */
function registro(): string {
  const i = ADAPTER.indexOf('onPlayingChange: (cb) =>');
  assert.notEqual(i, -1, 'precondição: `onPlayingChange` existe');
  return ADAPTER.slice(i, ADAPTER.indexOf('onBufferingChange', i));
}

test('REGISTRAR O CALLBACK LÊ O ESTADO ATUAL', () => {
  assert.match(
    registro(), /getPlayerState\(\)/,
    'o registro voltou a só guardar o callback — um vídeo que JÁ toca quando '
      + 'ele é ligado nunca reporta, e o botão mostra ▶ sobre música tocando',
  );
});

test('e reconcilia nos DOIS sentidos', () => {
  // Só olhar PLAYING deixaria o oposto quebrado: um vídeo já PAUSADO na
  // montagem reportaria "tocando" por omissão.
  const corpo = registro();
  assert.match(corpo, /PlayerState\.PLAYING/, 'não reconhece o estado tocando');
  assert.match(corpo, /PlayerState\.PAUSED/, 'não reconhece o estado pausado');
});

test('e não derruba a montagem se o player ainda não existe', () => {
  // `getPlayerState` lança enquanto o iframe não montou. Um throw aqui mataria
  // o registro do callback e NENHUM evento futuro chegaria — trocando um botão
  // errado por um player mudo.
  assert.match(registro(), /catch/, 'a leitura do estado ficou sem guarda');
});

test('UM `play()` RESOLVIDO DIZ QUE ESTÁ TOCANDO', () => {
  // ⚠️ O CONSERTO QUE DE FATO RESOLVEU, e os dois primeiros testes deste
  // arquivo sozinhos não o cobriam.
  //
  // Ler o estado ao REGISTRAR o callback não basta: ali o vídeo ainda está em
  // UNSTARTED, porque `play()` só é chamado DEPOIS. E `YouTubeAdapter.play()`
  // só resolve quando o player ATINGE `PLAYING` — o `onStateChange` que
  // anunciaria a transição é justamente o que faz a promessa resolver, então
  // ele já disparou e nunca mais dispara.
  //
  // Logo `playing` dependia de um evento que, por construção, sempre acontece
  // cedo demais. O único momento em que o app SABE que o som saiu é aqui.
  const i = SINGLETON.indexOf('await handle.play();');
  assert.notEqual(i, -1, 'precondição: o play é aguardado');
  const depois = SINGLETON.slice(i, i + 200);
  assert.match(
    depois, /setState\(\{[^}]*playing:\s*true/,
    'um `play()` resolvido deixou de reportar que está tocando — o botão volta '
      + 'a mostrar ▶ sobre música tocando',
  );
});
