import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { fetchWithRetry } from "../src/lib/animethemes.js";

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
