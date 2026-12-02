/**
 * The listener's library, on the device. Likes, history and lists.
 *
 * WHY LOCAL. These three were server rows behind a login, and the login existed
 * to protect the YouTube search quota — 100 calls a day for the whole product.
 * One search per station instead of four covers ~97 stations a day instead of
 * ~24, so the account no longer protects anything the budget does not. What is
 * left is a list of songs somebody liked, which is theirs and belongs where
 * they are.
 *
 * ⚠️ IndexedDB, NOT localStorage. A library holds whole envelopes (title,
 * artwork, duration, the YouTube id) and grows with use; localStorage is a
 * synchronous ~5 MB string store, so it would block the player's own thread on
 * every write and then throw `QuotaExceededError` with no way back.
 *
 * ⚠️ THERE IS EXACTLY ONE FAILURE HERE: the database does not open. A private
 * window, cleared site data, or iOS Lockdown Mode, and `indexedDB.open` either
 * fails or — in private Safari — HANGS, with neither `onerror` nor `onsuccess`.
 * It is handled once, in `aberto`, which resolves to `null`. Every operation
 * then reads as empty and writes as nothing, and none of them rejects: the
 * listener loses their likes, which is bad, and keeps their music, which is the
 * product.
 */

import type { MediaEnvelope, PlaylistMeta } from './types';

const DB = 'hearqa-music';
const VERSION = 1;

const LIKES = 'likes';
const HISTORY = 'history';
const LISTS = 'lists';
/** A list's tracks, keyed `[listId, pos]` so one list reads as a range. */
const LIST_TRACKS = 'listTracks';

/**
 * How many plays we keep. A counter-top tablet plays all day, and an unbounded
 * history only grows — this bounds storage, it does not judge content.
 */
const HISTORY_MAX = 500;

/**
 * Private Safari never answers `open`; without this the library never loads.
 * Mutable only so a test need not wait it out — see `__resetForTests`.
 */
let ABRE_EM_MS = 3000;

type Row = { id: string; env: MediaEnvelope; at: number };
type ListRow = { id: string; name: string; at: number };
type TrackRow = { listId: string; pos: number; env: MediaEnvelope };

let aberto: Promise<IDBDatabase | null> | null = null;

function abre(): Promise<IDBDatabase | null> {
  if (aberto) return aberto;
  aberto = new Promise<IDBDatabase | null>((resolve) => {
    const req = indexedDB.open(DB, VERSION);
    const prazo = setTimeout(() => resolve(null), ABRE_EM_MS);
    const responde = (db: IDBDatabase | null) => {
      clearTimeout(prazo);
      resolve(db);
    };
    req.onsuccess = () => responde(req.result);
    req.onerror = req.onblocked = () => responde(null);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore(LIKES, { keyPath: 'id' });
      db.createObjectStore(HISTORY, { keyPath: 'id' }).createIndex('at', 'at');
      db.createObjectStore(LISTS, { keyPath: 'id' });
      db.createObjectStore(LIST_TRACKS, { keyPath: ['listId', 'pos'] }).createIndex(
        'listId',
        'listId',
      );
    };
  });
  return aberto;
}

/**
 * Run `fn` in a transaction, or resolve to `vazio` when there is no database.
 *
 * ⚠️ THE SINGLE PLACE "no database" IS DECIDED. Each caller passes what its own
 * empty answer looks like, and nothing else in this file handles failure.
 */
async function tx<T>(
  stores: string[],
  mode: IDBTransactionMode,
  fn: (t: IDBTransaction) => Promise<T> | T,
  vazio: T,
): Promise<T> {
  const db = await abre();
  if (!db) return vazio;
  const t = db.transaction(stores, mode);
  const valor = await fn(t);
  if (mode === 'readonly') return valor;
  return new Promise<T>((resolve) => {
    t.oncomplete = () => resolve(valor);
    t.onerror = t.onabort = () => resolve(vazio);
  });
}

const pede = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    // `req.error` is nullable, and rejecting with null gives an unreadable
    // failure — the transaction's own `onabort` is what answers the caller.
    req.onerror = () => reject(req.error ?? new Error('indexeddb request failed'));
  });

/** Newest first, then just the envelopes. Likes and history sort the same. */
const recentesPrimeiro = (rows: Row[]): MediaEnvelope[] =>
  rows.sort((a, b) => b.at - a.at).map((r) => r.env);

// ── likes ────────────────────────────────────────────────────────────────────

export function likedItems(): Promise<MediaEnvelope[]> {
  return tx(
    [LIKES],
    'readonly',
    async (t) => recentesPrimeiro(await pede(t.objectStore(LIKES).getAll() as IDBRequest<Row[]>)),
    [],
  );
}

/** Like or unlike, returning the state that was actually stored. */
export function setLiked(env: MediaEnvelope, liked: boolean): Promise<boolean> {
  return tx(
    [LIKES],
    'readwrite',
    (t) => {
      const store = t.objectStore(LIKES);
      if (liked) store.put({ id: env.id, env, at: Date.now() });
      else store.delete(env.id);
      return liked;
    },
    // ⚠️ SEM BANCO O CORAÇÃO NÃO MENTE: devolver `liked` o pintaria de cheio
    // sobre uma escrita que não aconteceu, e ele voltaria vazio no recarregar.
    !liked,
  );
}

export function isLiked(id: string): Promise<boolean> {
  return tx([LIKES], 'readonly', async (t) => !!(await pede(t.objectStore(LIKES).get(id))), false);
}

// ── history ──────────────────────────────────────────────────────────────────

/** Note a play. The same track played twice moves up instead of duplicating. */
export function notePlayed(env: MediaEnvelope): Promise<void> {
  return tx(
    [HISTORY],
    'readwrite',
    async (t) => {
      const store = t.objectStore(HISTORY);
      store.put({ id: env.id, env, at: Date.now() });
      let excedente = (await pede(store.count())) - HISTORY_MAX;
      if (excedente <= 0) return;
      // As mais antigas saem primeiro — o índice `at` já está nessa ordem.
      const cursor = store.index('at').openCursor();
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (!c || excedente-- <= 0) return;
        c.delete();
        c.continue();
      };
    },
    undefined,
  );
}

export function recentItems(limit = 50): Promise<MediaEnvelope[]> {
  return tx(
    [HISTORY],
    'readonly',
    async (t) =>
      recentesPrimeiro(await pede(t.objectStore(HISTORY).getAll() as IDBRequest<Row[]>)).slice(
        0,
        limit,
      ),
    [],
  );
}

// ── lists ────────────────────────────────────────────────────────────────────

const meta = (l: ListRow, count: number): PlaylistMeta => ({
  id: l.id,
  name: l.name,
  count,
  updatedAt: l.at,
});

const conta = (t: IDBTransaction, listId: string): Promise<number> =>
  pede(t.objectStore(LIST_TRACKS).index('listId').count(IDBKeyRange.only(listId)));

export function lists(): Promise<PlaylistMeta[]> {
  return tx(
    [LISTS, LIST_TRACKS],
    'readonly',
    async (t) => {
      const rows = await pede(t.objectStore(LISTS).getAll() as IDBRequest<ListRow[]>);
      const out = await Promise.all(rows.map(async (l) => meta(l, await conta(t, l.id))));
      return out.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    },
    [],
  );
}

/** Create a list, optionally seeded — what makes "save this queue" one call. */
export function createList(name: string, items: MediaEnvelope[] = []): Promise<PlaylistMeta | null> {
  // `crypto.randomUUID` is absent on http:// origins and old iOS.
  const id = crypto.randomUUID?.() ?? `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const row: ListRow = { id, name: name.trim() || 'Playlist', at: Date.now() };
  return tx(
    [LISTS, LIST_TRACKS],
    'readwrite',
    (t) => {
      t.objectStore(LISTS).put(row);
      const tracks = t.objectStore(LIST_TRACKS);
      items.forEach((env, pos) => tracks.put({ listId: id, pos, env }));
      return meta(row, items.length);
    },
    null,
  );
}

export function listTracks(
  id: string,
): Promise<{ playlist: PlaylistMeta | null; items: MediaEnvelope[] }> {
  return tx(
    [LISTS, LIST_TRACKS],
    'readonly',
    async (t) => {
      const l = (await pede(t.objectStore(LISTS).get(id))) as ListRow | undefined;
      if (!l) return { playlist: null, items: [] };
      const rows = await pede(
        t.objectStore(LIST_TRACKS).index('listId').getAll(IDBKeyRange.only(id)) as IDBRequest<
          TrackRow[]
        >,
      );
      rows.sort((a, b) => a.pos - b.pos);
      return { playlist: meta(l, rows.length), items: rows.map((r) => r.env) };
    },
    { playlist: null, items: [] },
  );
}

export function addToList(id: string, items: MediaEnvelope[]): Promise<PlaylistMeta | null> {
  return tx(
    [LISTS, LIST_TRACKS],
    'readwrite',
    async (t) => {
      const l = (await pede(t.objectStore(LISTS).get(id))) as ListRow | undefined;
      if (!l) return null;
      const base = await conta(t, id);
      const tracks = t.objectStore(LIST_TRACKS);
      items.forEach((env, i) => tracks.put({ listId: id, pos: base + i, env }));
      const atualizado: ListRow = { ...l, at: Date.now() };
      t.objectStore(LISTS).put(atualizado);
      return meta(atualizado, base + items.length);
    },
    null,
  );
}

/**
 * Mudar o nome de uma lista.
 *
 * ⚠️ FALTAVA, e a falta era metade de um defeito. Guardar a fila nomeava a
 * playlist com o RÓTULO DO BOTÃO (`"Save queue as playlist"`), e sem renomear
 * não havia como corrigir: o nome era escrito uma vez e ficava para sempre.
 *
 * O `at` é actualizado porque `lists()` ordena por ele — renomear é mexer na
 * lista, e ela sobe para o topo como qualquer outra alteração.
 */
export function renameList(id: string, name: string): Promise<PlaylistMeta | null> {
  return tx(
    [LISTS, LIST_TRACKS],
    'readwrite',
    async (t) => {
      const l = (await pede(t.objectStore(LISTS).get(id))) as ListRow | undefined;
      if (!l) return null;
      // ⚠️ O MESMO FALLBACK DO `createList`: um nome vazio não apaga o antigo.
      // Quem recusa o vazio é o ecrã, antes de chegar aqui — aqui é só a rede
      // de segurança, como no `createList`.
      const limpo = name.trim();
      if (!limpo) return meta(l, await conta(t, id));
      const atualizado: ListRow = { ...l, name: limpo, at: Date.now() };
      t.objectStore(LISTS).put(atualizado);
      return meta(atualizado, await conta(t, id));
    },
    null,
  );
}

/**
 * Tirar UMA faixa de uma lista, pela POSIÇÃO.
 *
 * ⚠️ PELA POSIÇÃO, NUNCA PELO ID — e a diferença é um defeito inteiro.
 * `removeFromQueue` (no player) filtra por id e tira TODAS as cópias, o que
 * ali é correcto. Numa playlist a mesma música pode estar duas vezes de
 * propósito, e apagar as duas seria perder uma escolha da pessoa.
 *
 * ⚠️ E AS POSIÇÕES SÃO RENUMERADAS. O `pos` é a ordem, e deixar um buraco
 * (0,1,3) funciona por acaso enquanto só se lê ordenado — até alguém
 * acrescentar no fim com `base = conta()`, que então colide com o 3.
 */
export function removeFromList(id: string, pos: number): Promise<PlaylistMeta | null> {
  return tx(
    [LISTS, LIST_TRACKS],
    'readwrite',
    async (t) => {
      const l = (await pede(t.objectStore(LISTS).get(id))) as ListRow | undefined;
      if (!l) return null;
      const tracks = t.objectStore(LIST_TRACKS);
      const linhas = (await pede(
        tracks.index('listId').getAll(IDBKeyRange.only(id)) as IDBRequest<TrackRow[]>,
      )).sort((a, b) => a.pos - b.pos);
      if (pos < 0 || pos >= linhas.length) return meta(l, linhas.length);
      const restantes = linhas.filter((_, i) => i !== pos);
      linhas.forEach((r) => tracks.delete([id, r.pos] as unknown as IDBValidKey));
      restantes.forEach((r, i) => tracks.put({ listId: id, pos: i, env: r.env }));
      const atualizado: ListRow = { ...l, at: Date.now() };
      t.objectStore(LISTS).put(atualizado);
      return meta(atualizado, restantes.length);
    },
    null,
  );
}

/**
 * Mudar a ordem de uma lista.
 *
 * ⚠️ A EDIÇÃO ESTAVA INVERTIDA: a FILA (efémera) sabia reordenar e remover, e
 * a PLAYLIST (permanente) não sabia nenhuma das duas. O que se guarda para
 * sempre era o que não se podia arrumar.
 *
 * Reescreve o bloco inteiro em vez de trocar dois `pos`: mover a 1ª para a 8ª
 * desloca sete linhas, e trocar duas deixaria a ordem errada.
 */
export function reorderList(id: string, from: number, to: number): Promise<PlaylistMeta | null> {
  return tx(
    [LISTS, LIST_TRACKS],
    'readwrite',
    async (t) => {
      const l = (await pede(t.objectStore(LISTS).get(id))) as ListRow | undefined;
      if (!l) return null;
      const tracks = t.objectStore(LIST_TRACKS);
      const linhas = (await pede(
        tracks.index('listId').getAll(IDBKeyRange.only(id)) as IDBRequest<TrackRow[]>,
      )).sort((a, b) => a.pos - b.pos);
      const n = linhas.length;
      if (from < 0 || from >= n || to < 0 || to >= n || from === to) return meta(l, n);
      const ordenado = [...linhas];
      const [movida] = ordenado.splice(from, 1);
      ordenado.splice(to, 0, movida);
      linhas.forEach((r) => tracks.delete([id, r.pos] as unknown as IDBValidKey));
      ordenado.forEach((r, i) => tracks.put({ listId: id, pos: i, env: r.env }));
      const atualizado: ListRow = { ...l, at: Date.now() };
      t.objectStore(LISTS).put(atualizado);
      return meta(atualizado, n);
    },
    null,
  );
}

export function deleteList(id: string): Promise<{ ok: boolean }> {
  return tx<{ ok: boolean }>(
    [LISTS, LIST_TRACKS],
    'readwrite',
    (t) => {
      t.objectStore(LISTS).delete(id);
      // ⚠️ AS FAIXAS SAEM COM A LISTA, senão ficam órfãs para sempre e um id
      // reaproveitado as traria de volta numa lista nova.
      const cursor = t.objectStore(LIST_TRACKS).index('listId').openCursor(IDBKeyRange.only(id));
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (!c) return;
        c.delete();
        c.continue();
      };
      return { ok: true };
    },
    { ok: false },
  );
}

/** Test seam: drop the cached handle so a fresh database can be installed. */
export function __resetForTests(abreEmMs = 3000): void {
  aberto = null;
  ABRE_EM_MS = abreEmMs;
}
