import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { loadPool, readPoolCache, resolveOpenings } from "../src/scripts/mal-pool.js";

const originalFetch = globalThis.fetch;
const originalLocalStorage = globalThis.localStorage;

let store;

beforeEach(() => {
  store = new Map();
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => {
      store.set(key, String(value));
    },
    removeItem: (key) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.localStorage = originalLocalStorage;
});

test("readPoolCache returns null for poisoned empty cached pools", () => {
  globalThis.localStorage.setItem(
    "og_pool_mal_tester",
    JSON.stringify({ ts: Date.now(), pool: [] })
  );
  assert.equal(readPoolCache("mal", "Tester"), null);
});

test("loadPool does not cache empty pools", async () => {
  globalThis.fetch = async (url) => {
    if (String(url).includes("/.netlify/functions/animelist")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          entries: [{ mal_id: 999999, title: "No Op Anime", genres: [] }],
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ data: { findAnimeByExternalSite: [] } }),
    };
  };

  const pool = await loadPool("mal", "Tester");
  assert.deepEqual(pool, []);
  assert.equal(store.has("og_pool_mal_tester"), false);
});

test("resolveOpenings throws when all AnimeThemes batches fail for non-empty entries", async () => {
  globalThis.fetch = async () => ({
    ok: false,
    status: 400,
    text: async () => "",
  });

  await assert.rejects(
    () => resolveOpenings([{ mal_id: 1, title: "Test", genres: [] }]),
    /Failed to reach AnimeThemes\. Please try again\./
  );
});

test("resolveOpenings returns [] without throwing for empty entries", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return { ok: false, status: 400, text: async () => "" };
  };

  const pool = await resolveOpenings([]);
  assert.deepEqual(pool, []);
  assert.equal(calls, 0);
});
