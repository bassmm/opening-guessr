import { describe, it } from "node:test";
import assert from "node:assert/strict";
import handler from "../netlify/functions/anilist-list.mjs";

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

function req(username) {
  return { url: `http://localhost/.netlify/functions/anilist-list?username=${username}` };
}

function entry(status, media) {
  return { status, media };
}

function media(idMal, over = {}) {
  return {
    idMal,
    isAdult: false,
    title: { english: `Title ${idMal}`, romaji: `Romaji ${idMal}` },
    genres: [],
    coverImage: { large: `large-${idMal}`, extraLarge: `xl-${idMal}` },
    ...over,
  };
}

describe("anilist-list handler", () => {
  it("maps, filters, and dedupes collection entries", async () => {
    let calls = 0;
    globalThis.fetch = async (url, opts) => {
      calls++;
      assert.equal(url, "https://graphql.anilist.co");
      const body = JSON.parse(opts.body);
      assert.match(body.query, /MediaListCollection/);
      assert.equal(body.variables.userName, "Tester");
      return fakeRes({
        body: {
          data: {
            MediaListCollection: {
              lists: [
                {
                  entries: [
                    entry("CURRENT", media(11, { genres: ["Action"] })),
                    entry("CURRENT", media(null)),
                    entry("CURRENT", media(13, { isAdult: true })),
                  ],
                },
                {
                  entries: [
                    entry("COMPLETED", media(11, { title: { english: "Dupe" } })),
                    entry("PLANNING", media(15)),
                  ],
                },
                {
                  entries: [
                    entry(
                      "REPEATING",
                      media(17, {
                        title: { english: null, romaji: "Romaji Only" },
                        coverImage: { large: "large-17", extraLarge: null },
                      })
                    ),
                  ],
                },
              ],
            },
          },
        },
      });
    };

    const res = await handler(req("Tester"));
    assert.equal(res.status, 200);
    assert.equal(calls, 1);
    assert.deepEqual(await res.json(), {
      entries: [
        { mal_id: 11, title: "Title 11", cover: "xl-11", genres: ["Action"] },
        { mal_id: 17, title: "Romaji Only", cover: "large-17", genres: [] },
      ],
    });
  });

  it("returns a friendly 404 for an unknown user", async () => {
    globalThis.fetch = async () =>
      fakeRes({ status: 404, body: { errors: [{ message: "User not found" }] } });
    const res = await handler(req("Ghost"));
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), {
      error: 'AniList user "Ghost" not found',
    });
  });

  it("returns a friendly 404 when no public anime remain", async () => {
    globalThis.fetch = async () =>
      fakeRes({ body: { data: { MediaListCollection: { lists: [] } } } });
    const res = await handler(req("Quiet"));
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.match(body.error, /No public anime found for "Quiet"/);
    assert.match(body.error, /may be private or empty/);
  });

  it("rejects a missing username without calling AniList", async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return fakeRes({});
    };
    const res = await handler({ url: "http://localhost/.netlify/functions/anilist-list" });
    assert.equal(res.status, 400);
    assert.equal(calls, 0);
  });
});
