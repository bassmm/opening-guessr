import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  fetchWithRetry,
  getDefaultHeaders,
  queryAnimeThemes,
} from "../src/lib/animethemes.js";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stubFetch(sequence) {
  let calls = 0;
  globalThis.fetch = async () => {
    const next = sequence[Math.min(calls, sequence.length - 1)];
    calls++;
    if (next === "throw") throw new Error("network down");
    return {
      ok: next >= 200 && next < 300,
      status: next,
      text: async () => "{}",
    };
  };
  return () => calls;
}

test("fetchWithRetry recovers from transient 503s", async () => {
  const calls = stubFetch([503, 503, 200]);
  const res = await fetchWithRetry("https://example.test/graphql");
  assert.equal(res.status, 200);
  assert.equal(calls(), 3);
});

test("fetchWithRetry gives up after persistent 503s", async () => {
  const calls = stubFetch([503]);
  const res = await fetchWithRetry("https://example.test/graphql", {}, 2);
  assert.equal(res, null);
  assert.equal(calls(), 2);
});

test("fetchWithRetry does not retry non-retryable 4xx", async () => {
  const calls = stubFetch([404, 200]);
  const res = await fetchWithRetry("https://example.test/graphql");
  assert.equal(res, null);
  assert.equal(calls(), 1);
});

test("fetchWithRetry recovers from a network throw", async () => {
  const calls = stubFetch(["throw", 200]);
  const res = await fetchWithRetry("https://example.test/graphql");
  assert.equal(res.status, 200);
  assert.equal(calls(), 2);
});

test("getDefaultHeaders sends User-Agent only in Node", () => {
  assert.deepEqual(getDefaultHeaders(true), { "User-Agent": "OpeningGuessr/1.0" });
  assert.deepEqual(getDefaultHeaders(false), {});
});

test("queryAnimeThemes throws when throwOnError is true and returns [] by default", async () => {
  stubFetch([400]);
  assert.deepEqual(await queryAnimeThemes([1]), []);
  await assert.rejects(
    () => queryAnimeThemes([1], { throwOnError: true }),
    /Failed to reach AnimeThemes/
  );
});
