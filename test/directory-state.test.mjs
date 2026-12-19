import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_DIRECTORY_STATE,
  _resetDirectoryStateForTests,
  normalizeDirectoryState,
  readInitialDirectoryState,
  updateDirectoryState,
} from "../src/scripts/directory-state.js";

const STORAGE_KEY = "opguessr:directory-state:v1";
const originalSessionStorage = globalThis.sessionStorage;
const originalPerformance = globalThis.performance;

let store;

function stubNavigationType(type) {
  Object.defineProperty(globalThis, "performance", {
    configurable: true,
    value: {
      getEntriesByType: (kind) => (kind === "navigation" ? [{ type }] : []),
    },
  });
}

beforeEach(() => {
  store = new Map();
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => {
        store.set(key, String(value));
      },
      removeItem: (key) => {
        store.delete(key);
      },
    },
  });
  stubNavigationType("navigate");
  _resetDirectoryStateForTests();
});

afterEach(() => {
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: originalSessionStorage,
  });
  Object.defineProperty(globalThis, "performance", {
    configurable: true,
    value: originalPerformance,
  });
  _resetDirectoryStateForTests();
});

describe("normalizeDirectoryState", () => {
  it("keeps valid state and collapses defaults to DEFAULT_DIRECTORY_STATE", () => {
    assert.deepEqual(
      normalizeDirectoryState({
        query: "naruto",
        sortBy: "score",
        selectedGenres: ["Action", "Action", "", 42, "Drama"],
        page: 3,
      }),
      {
        query: "naruto",
        sortBy: "score",
        selectedGenres: ["Action", "Drama"],
        page: 3,
      }
    );

    assert.equal(
      normalizeDirectoryState({
        query: 123,
        sortBy: "invalid",
        selectedGenres: "Action",
        page: 0,
      }),
      DEFAULT_DIRECTORY_STATE
    );

    assert.equal(
      normalizeDirectoryState({
        query: "",
        sortBy: "rank",
        selectedGenres: [],
        page: 1.5,
      }),
      DEFAULT_DIRECTORY_STATE
    );
  });
});

describe("directory state persistence", () => {
  it("restores saved state on navigate and back_forward", () => {
    store.set(
      STORAGE_KEY,
      JSON.stringify({
        query: "bebop",
        sortBy: "year",
        selectedGenres: ["Sci-Fi"],
        page: 4,
      })
    );

    stubNavigationType("navigate");
    assert.deepEqual(readInitialDirectoryState(), {
      query: "bebop",
      sortBy: "year",
      selectedGenres: ["Sci-Fi"],
      page: 4,
    });

    stubNavigationType("back_forward");
    assert.deepEqual(readInitialDirectoryState(), {
      query: "bebop",
      sortBy: "year",
      selectedGenres: ["Sci-Fi"],
      page: 4,
    });
  });

  it("clears saved state and returns defaults on reload", () => {
    store.set(
      STORAGE_KEY,
      JSON.stringify({
        query: "naruto",
        sortBy: "score",
        selectedGenres: ["Action"],
        page: 3,
      })
    );
    stubNavigationType("reload");

    assert.equal(readInitialDirectoryState(), DEFAULT_DIRECTORY_STATE);
    assert.equal(store.has(STORAGE_KEY), false);
  });

  it("removes storage key when reset to defaults and handles bad JSON", () => {
    updateDirectoryState(() => ({
      sortBy: "score",
      selectedGenres: ["Action"],
      page: 2,
    }));
    assert.equal(store.has(STORAGE_KEY), true);

    updateDirectoryState(() => ({
      sortBy: "rank",
      selectedGenres: [],
      page: 1,
    }));
    assert.equal(store.has(STORAGE_KEY), false);

    store.set(STORAGE_KEY, "{not-valid-json");
    assert.equal(readInitialDirectoryState(), DEFAULT_DIRECTORY_STATE);
  });
});
