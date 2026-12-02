/**
 * The library stores and reads back — against a real IndexedDB.
 *
 * ⚠️ THIS FILE RUNS THE CODE instead of reading it. 60 of this app's 88 test
 * files `readFileSync` the source and grep it for identifiers, because
 * `tsx --test` has no browser and behaviour was hard to reach. A grep passes
 * while the schema is wrong: an index on the wrong field, a keyPath that never
 * matches, a track orphaned by a deleted list — all invisible to it, and all
 * caught here.
 *
 * `fake-indexeddb` is a devDependency and never reaches the bundle.
 */

import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import * as lib from './library';
import type { MediaEnvelope } from './types';

const faixa = (id: string, title = id): MediaEnvelope =>
  ({ id, title, adapter: 'youtube', kind: 'music' }) as MediaEnvelope;

beforeEach(() => {
  // Um banco novo por teste: `fake-indexeddb` guarda o estado no factory.
  globalThis.indexedDB = new IDBFactory();
  lib.__resetForTests();
});

describe('as curtidas', () => {
  test('guardam e voltam', async () => {
    assert.equal(await lib.setLiked(faixa('v1'), true), true);
    assert.deepEqual((await lib.likedItems()).map((e) => e.id), ['v1']);
    assert.equal(await lib.isLiked('v1'), true);
  });

  test('descurtir apaga', async () => {
    await lib.setLiked(faixa('v1'), true);
    assert.equal(await lib.setLiked(faixa('v1'), false), false);
    assert.deepEqual(await lib.likedItems(), []);
    assert.equal(await lib.isLiked('v1'), false);
  });

  test('curtir duas vezes não duplica', async () => {
    await lib.setLiked(faixa('v1'), true);
    await lib.setLiked(faixa('v1'), true);
    assert.equal((await lib.likedItems()).length, 1);
  });

  test('a mais recente vem primeiro', async () => {
    await lib.setLiked(faixa('antiga'), true);
    await new Promise((r) => setTimeout(r, 2));
    await lib.setLiked(faixa('nova'), true);
    assert.deepEqual((await lib.likedItems()).map((e) => e.id), ['nova', 'antiga']);
  });
});

describe('o histórico', () => {
  test('guarda a faixa tocada', async () => {
    await lib.notePlayed(faixa('v1'));
    assert.deepEqual((await lib.recentItems()).map((e) => e.id), ['v1']);
  });

  test('a mesma faixa duas vezes SOBE, não duplica', async () => {
    await lib.notePlayed(faixa('v1'));
    await lib.notePlayed(faixa('v2'));
    await new Promise((r) => setTimeout(r, 2));
    await lib.notePlayed(faixa('v1'));
    assert.deepEqual((await lib.recentItems()).map((e) => e.id), ['v1', 'v2']);
  });

  test('o teto corta as MAIS ANTIGAS, e sobra exatamente o teto', async () => {
    // ⚠️ Uma tablet de bancada toca o dia inteiro: sem teto o banco só cresce.
    for (let i = 0; i < 520; i++) await lib.notePlayed(faixa(`v${i}`));
    const todas = await lib.recentItems(999);
    assert.equal(todas.length, 500, `ficaram ${todas.length} em vez de 500`);
    // A última tocada tem de estar; a primeira, não.
    assert.ok(todas.some((e) => e.id === 'v519'));
    assert.ok(!todas.some((e) => e.id === 'v0'));
  });

  test('o limite de leitura é respeitado', async () => {
    for (let i = 0; i < 10; i++) await lib.notePlayed(faixa(`v${i}`));
    assert.equal((await lib.recentItems(3)).length, 3);
  });
});

describe('as listas', () => {
  test('criar com faixas conta certo e lê na ordem', async () => {
    const l = await lib.createList('minha', [faixa('a'), faixa('b'), faixa('c')]);
    assert.ok(l);
    assert.equal(l.count, 3);
    const { playlist, items } = await lib.listTracks(l.id);
    assert.equal(playlist?.name, 'minha');
    assert.deepEqual(items.map((e) => e.id), ['a', 'b', 'c']);
  });

  test('acrescentar põe no fim e atualiza a contagem', async () => {
    const l = await lib.createList('x', [faixa('a')]);
    const depois = await lib.addToList(l!.id, [faixa('b'), faixa('c')]);
    assert.equal(depois?.count, 3);
    const { items } = await lib.listTracks(l!.id);
    assert.deepEqual(items.map((e) => e.id), ['a', 'b', 'c']);
  });

  test('acrescentar numa lista que não existe devolve null', async () => {
    assert.equal(await lib.addToList('nao-existe', [faixa('a')]), null);
  });

  test('renomear muda o nome e mantém as faixas', async () => {
    // ⚠️ RENOMEAR FALTAVA, e a falta era metade de um defeito: guardar a fila
    // nomeava a playlist com o RÓTULO DO BOTÃO e não havia como corrigir.
    const l = await lib.createList('errado', [faixa('a'), faixa('b')]);
    const depois = await lib.renameList(l!.id, '  Raul Seixas  ');
    assert.equal(depois?.name, 'Raul Seixas', 'o nome não foi aparado');
    assert.equal(depois?.count, 2, 'renomear mexeu nas faixas');
    const { playlist, items } = await lib.listTracks(l!.id);
    assert.equal(playlist?.name, 'Raul Seixas');
    assert.deepEqual(items.map((e) => e.id), ['a', 'b']);
  });

  test('renomear para vazio NÃO apaga o nome', async () => {
    // Quem recusa o vazio é o ecrã; aqui é a rede de segurança, como o
    // `|| 'Playlist'` do `createList`.
    const l = await lib.createList('bom', [faixa('a')]);
    await lib.renameList(l!.id, '   ');
    const { playlist } = await lib.listTracks(l!.id);
    assert.equal(playlist?.name, 'bom', 'um nome vazio apagou o que estava lá');
  });

  test('renomear uma lista que não existe devolve null', async () => {
    assert.equal(await lib.renameList('nao-existe', 'x'), null);
  });

  test('⚠️ REMOVER TIRA UMA SÓ, mesmo com a faixa repetida', async () => {
    // ⚠️ O DEFEITO QUE ISTO PRENDE: `removeFromQueue` (no player) filtra por
    // ID e tira TODAS as cópias. Numa playlist a mesma música pode estar duas
    // vezes de propósito, e apagar as duas perde uma escolha da pessoa. Por
    // isso esta operação é por POSIÇÃO.
    const l = await lib.createList('repetida', [faixa('a'), faixa('b'), faixa('a')]);
    const depois = await lib.removeFromList(l!.id, 0);
    assert.equal(depois?.count, 2);
    const { items } = await lib.listTracks(l!.id);
    assert.deepEqual(items.map((e) => e.id), ['b', 'a'], 'tirou as duas cópias de "a"');
  });

  test('⚠️ E RENUMERA as posições, sem deixar buraco', async () => {
    // Um buraco (0,1,3) funciona por acaso enquanto só se lê ordenado — até
    // alguém acrescentar no fim com `base = conta()`, que então colide.
    const l = await lib.createList('x', [faixa('a'), faixa('b'), faixa('c')]);
    await lib.removeFromList(l!.id, 1);
    await lib.addToList(l!.id, [faixa('d')]);
    const { items } = await lib.listTracks(l!.id);
    assert.deepEqual(
      items.map((e) => e.id),
      ['a', 'c', 'd'],
      'o acrescento colidiu com um `pos` que ficou livre',
    );
  });

  test('remover fora do alcance não estraga a lista', async () => {
    const l = await lib.createList('x', [faixa('a')]);
    const depois = await lib.removeFromList(l!.id, 7);
    assert.equal(depois?.count, 1);
  });

  test('reordenar move a faixa e desloca as outras', async () => {
    // Reescreve o bloco inteiro em vez de trocar dois `pos`: mover a 1ª para a
    // 3ª desloca duas, e uma troca deixaria a ordem errada.
    const l = await lib.createList('x', [faixa('a'), faixa('b'), faixa('c'), faixa('d')]);
    await lib.reorderList(l!.id, 0, 2);
    const { items } = await lib.listTracks(l!.id);
    assert.deepEqual(items.map((e) => e.id), ['b', 'c', 'a', 'd']);
  });

  test('reordenar para o mesmo sítio não muda nada', async () => {
    const l = await lib.createList('x', [faixa('a'), faixa('b')]);
    await lib.reorderList(l!.id, 1, 1);
    const { items } = await lib.listTracks(l!.id);
    assert.deepEqual(items.map((e) => e.id), ['a', 'b']);
  });

  test('a ordem SOBREVIVE a reler a lista', async () => {
    // O `pos` é o que persiste; se a reordenação só mexesse na memória, isto
    // passaria no mesmo processo e falharia ao reabrir o app.
    const l = await lib.createList('x', [faixa('a'), faixa('b'), faixa('c')]);
    await lib.reorderList(l!.id, 2, 0);
    const primeira = await lib.listTracks(l!.id);
    const segunda = await lib.listTracks(l!.id);
    assert.deepEqual(primeira.items.map((e) => e.id), ['c', 'a', 'b']);
    assert.deepEqual(segunda.items.map((e) => e.id), ['c', 'a', 'b']);
  });

  test('apagar a lista LEVA AS FAIXAS', async () => {
    // ⚠️ MEDIDO: a primeira versão deste teste criava uma lista NOVA e conferia
    // que ela vinha vazia — o que não prova nada, porque a lista nova tem id
    // novo e as órfãs ficam sob o id antigo. O mutante que removia a limpeza
    // SOBREVIVIA. A asserção tem de ler o store de faixas direto.
    const l = await lib.createList('x', [faixa('a'), faixa('b')]);
    assert.deepEqual(await lib.deleteList(l!.id), { ok: true });
    assert.deepEqual(await lib.lists(), []);

    const sobraram = await new Promise<number>((resolve) => {
      const req = indexedDB.open('hearqa-music');
      req.onsuccess = () => {
        const conta = req.result.transaction('listTracks').objectStore('listTracks').count();
        conta.onsuccess = () => resolve(conta.result);
      };
    });
    assert.equal(sobraram, 0, `${sobraram} faixa(s) órfã(s) ficaram no banco`);
  });

  test('a lista sem nome ganha um', async () => {
    const l = await lib.createList('   ');
    assert.ok(l!.name.trim().length > 0);
  });

  test('a mais recente mexida vem primeiro', async () => {
    const a = await lib.createList('a');
    await new Promise((r) => setTimeout(r, 2));
    await lib.createList('b');
    await new Promise((r) => setTimeout(r, 2));
    await lib.addToList(a!.id, [faixa('x')]);
    assert.deepEqual((await lib.lists()).map((l) => l.name), ['a', 'b']);
  });

  test('cada lista guarda as suas faixas', async () => {
    const a = await lib.createList('a', [faixa('a1')]);
    const b = await lib.createList('b', [faixa('b1')]);
    assert.deepEqual((await lib.listTracks(a!.id)).items.map((e) => e.id), ['a1']);
    assert.deepEqual((await lib.listTracks(b!.id)).items.map((e) => e.id), ['b1']);
  });
});

describe('sem banco nenhum', () => {
  // ⚠️ NÃO É LEGADO — É O NAVEGADOR DE HOJE: em aba privada da Safari o
  // `open` nem falha, ele PENDURA. A biblioteca perde as curtidas; o player
  // continua tocando, que é o produto.
  beforeEach(() => {
    globalThis.indexedDB = {
      open: () => ({ onsuccess: null, onerror: null, onblocked: null }),
    } as unknown as IDBFactory;
    // O prazo curto é só para o teste não esperar os 3s de verdade.
    lib.__resetForTests(5);
  });

  test('toda leitura é vazia e nada levanta', async () => {
    assert.deepEqual(await lib.likedItems(), []);
    assert.deepEqual(await lib.recentItems(), []);
    assert.deepEqual(await lib.lists(), []);
    assert.deepEqual(await lib.listTracks('x'), { playlist: null, items: [] });
    assert.equal(await lib.isLiked('x'), false);
  });

  test('o coração não mente sobre o que não foi guardado', async () => {
    assert.equal(await lib.setLiked(faixa('v1'), true), false);
  });

  test('a escrita não levanta', async () => {
    assert.equal(await lib.createList('x'), null);
    assert.deepEqual(await lib.deleteList('x'), { ok: false });
    await lib.notePlayed(faixa('v1'));
  });
});
