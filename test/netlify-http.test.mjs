import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { fetchUpstreamWithRetry } from "../src/lib/netlify-http.js";
import animelistHandler from "../netlify/functions/animelist.mjs";
import { fakeRes } from "./helpers/fake-res.mjs";

const originalFetch = globalThis.fetch;
const originalClientId = process.env.MAL_CLIENT_ID;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalClientId === undefined) {
    delete process.env.MAL_CLIENT_ID;
  } else {
    process.env.MAL_CLIENT_ID = originalClientId;
  }
});

describe("fetchUpstreamWithRetry", () => {
  it("retries transient 503s and returns the eventual response", async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return calls === 1 ? fakeRes({ status: 503 }) : fakeRes({ status: 200, body: { ok: true } });
    };
    const res = await fetchUpstreamWithRetry("https://example.test/api");
    assert.equal(res.status, 200);
    assert.equal(calls, 2);
  });

  it("does not retry non-retryable 404 responses", async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return fakeRes({ status: 404 });
    };
    const res = await fetchUpstreamWithRetry("https://example.test/api");
    assert.equal(res.status, 404);
    assert.equal(calls, 1);
  });

  it("returns null after network errors exhaust retries", async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      throw new Error("network down");
    };
    const res = await fetchUpstreamWithRetry("https://example.test/api", {}, 2);
    assert.equal(res, null);
    assert.equal(calls, 2);
  });
});

describe("animelist handler", () => {
  it("paginates, filters statuses, and recovers from a transient 503", async () => {
    process.env.MAL_CLIENT_ID = "test-client-id";
    let calls = 0;
    globalThis.fetch = async (url, opts) => {
      calls++;
      assert.equal(opts.headers["X-MAL-CLIENT-ID"], "test-client-id");
      if (calls === 1) {
        assert.match(url, /users\/Tester\/animelist/);
        return fakeRes({ status: 503 });
      }
      if (calls === 2) {
        return fakeRes({
          body: {
            data: [
              {
                list_status: { status: "completed" },
                node: {
                  id: 1,
                  title: "Cowboy Bebop",
                  main_picture: { large: "lg-1" },
                  genres: [{ name: "Action" }],
                },
              },
              {
                list_status: { status: "plan_to_watch" },
                node: { id: 2, title: "Ignored" },
              },
            ],
            paging: { next: "https://api.myanimelist.net/v2/page2" },
          },
        });
      }
      assert.equal(url, "https://api.myanimelist.net/v2/page2");
      return fakeRes({
        body: {
          data: [
            {
              list_status: { status: "watching" },
              node: {
                id: 3,
                title: "Trigun",
                main_picture: { medium: "md-3" },
                genres: [],
              },
            },
          ],
          paging: {},
        },
      });
    };

    const res = await animelistHandler({
      url: "http://localhost/.netlify/functions/animelist?username=Tester",
    });
    assert.equal(res.status, 200);
    assert.equal(calls, 3);
    assert.deepEqual(await res.json(), {
      entries: [
        { mal_id: 1, title: "Cowboy Bebop", cover: "lg-1", genres: ["Action"] },
        { mal_id: 3, title: "Trigun", cover: "md-3", genres: [] },
      ],
    });
  });
});
