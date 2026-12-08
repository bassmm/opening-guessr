import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fetchCover, fetchCovers } from "../src/scripts/cover-fetch.js";

function fakeRes({ status = 200, body = {}, headers = {} } = {}) {
  const h = new Map(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)])
  );
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (n) => h.get(n.toLowerCase()) ?? null },
    json: async () => body,
  };
}

const LIMIT = { "x-ratelimit-limit": "90", "x-ratelimit-remaining": "89" };

describe("fetchCover", () => {
  it("returns the extraLarge cover URL", async () => {
    let calls = 0;
    globalThis.fetch = async (url) => {
      calls++;
      assert.equal(url, "https://graphql.anilist.co");
      return fakeRes({
        headers: LIMIT,
        body: { data: { Media: { coverImage: { extraLarge: "https://img/1.jpg" } } } },
      });
    };
    assert.equal(await fetchCover(1), "https://img/1.jpg");
    assert.equal(calls, 1);
  });

  it("retries after a 429 until the rate-limit reset", async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      if (calls === 1) {
        return fakeRes({
          status: 429,
          headers: {
            ...LIMIT,
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(Math.ceil((Date.now() + 1500) / 1000)),
          },
          body: { data: null, errors: [{ message: "Too Many Requests.", status: 429 }] },
        });
      }
      return fakeRes({
        headers: LIMIT,
        body: { data: { Media: { coverImage: { extraLarge: "https://img/2.jpg" } } } },
      });
    };
    assert.equal(await fetchCover(2), "https://img/2.jpg");
    assert.equal(calls, 2);
  });

  it("dedupes concurrent requests for the same id", async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return fakeRes({
        headers: LIMIT,
        body: { data: { Media: { coverImage: { extraLarge: "https://img/3.jpg" } } } },
      });
    };
    const [a, b] = await Promise.all([fetchCover(3), fetchCover(3)]);
    assert.equal(a, "https://img/3.jpg");
    assert.equal(b, "https://img/3.jpg");
    assert.equal(calls, 1);
  });

  it("returns null when AniList keeps failing", async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return fakeRes({ status: 400, headers: LIMIT, body: { data: null } });
    };
    assert.equal(await fetchCover(4), null);
    assert.equal(calls, 1);
  });
});

describe("fetchCovers", () => {
  it("batches ids into one aliased query and maps results by id", async () => {
    let calls = 0;
    globalThis.fetch = async (_url, opts) => {
      calls++;
      const body = JSON.parse(opts.body);
      assert.match(body.query, /m11:/);
      assert.match(body.query, /m12:/);
      return fakeRes({
        headers: LIMIT,
        body: {
          data: {
            m11: { coverImage: { extraLarge: "https://img/11.jpg" } },
            m12: { coverImage: { extraLarge: "https://img/12.jpg" } },
          },
        },
      });
    };
    assert.deepEqual(await fetchCovers([11, 12]), {
      11: "https://img/11.jpg",
      12: "https://img/12.jpg",
    });
    assert.equal(calls, 1);
  });
});
