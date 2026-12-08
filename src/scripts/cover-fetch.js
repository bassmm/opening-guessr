// AniList cover fetching fallback for the game, directory, and detail pages.
// Most covers now ship in the dataset (see fetch-openings.mjs); this module
// only runs for entries without an embedded cover. AniList allows 90 requests
// per minute per IP (30 while degraded) plus a burst limiter, so requests are
// serialized, spaced from the X-RateLimit-Limit header, retried on 429/5xx,
// and deduped per mal_id while in flight.
const ANILIST = "https://graphql.anilist.co";
const MAX_ATTEMPTS = 3;
const MAX_WAIT_MS = 65000;

let queue = Promise.resolve();
let minIntervalMs = 1100;
let nextAvailableAt = 0;
let rateResetAt = 0;
const inFlight = new Map();

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function backoff(attempt) {
  return 1000 * 2 ** attempt + Math.random() * 250;
}

function noteRateHeaders(res) {
  const limit = parseInt(res.headers?.get("x-ratelimit-limit") || "", 10);
  if (limit > 0) minIntervalMs = Math.ceil(60000 / limit) + 100;
  const reset = parseInt(res.headers?.get("x-ratelimit-reset") || "", 10);
  if (reset > 0) rateResetAt = reset * 1000;
}

async function postWithRetry(body) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const wait = Math.min(
      MAX_WAIT_MS,
      Math.max(0, nextAvailableAt - Date.now(), rateResetAt - Date.now())
    );
    if (wait > 0) await sleep(wait);
    nextAvailableAt = Date.now() + minIntervalMs;

    let res;
    try {
      res = await fetch(ANILIST, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      if (attempt < MAX_ATTEMPTS - 1) await sleep(backoff(attempt));
      continue;
    }
    noteRateHeaders(res);

    const retryable = res.status === 429 || res.status >= 500;
    if (retryable && attempt < MAX_ATTEMPTS - 1) {
      await sleep(backoff(attempt));
      continue;
    }
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return data?.data || null;
  }
  return null;
}

function enqueue(body) {
  const run = queue.then(() => postWithRetry(body).catch(() => null));
  queue = run;
  return run;
}

export function fetchCover(malId) {
  const existing = inFlight.get(malId);
  if (existing) return existing;
  const p = (async () => {
    const data = await enqueue({
      query:
        "query ($idMal: Int) { Media(idMal: $idMal, type: ANIME) { coverImage { extraLarge } } }",
      variables: { idMal: malId },
    });
    return data?.Media?.coverImage?.extraLarge || null;
  })();
  inFlight.set(malId, p);
  const cleanup = () => {
    if (inFlight.get(malId) === p) inFlight.delete(malId);
  };
  p.then(cleanup, cleanup);
  return p;
}

export async function fetchCovers(malIds) {
  const covers = {};
  const pending = [];
  const toFetch = [];
  for (const id of new Set(malIds)) {
    const existing = inFlight.get(id);
    if (existing) {
      pending.push(
        existing.then((url) => {
          if (url) covers[id] = url;
        })
      );
    } else {
      toFetch.push(id);
    }
  }
  if (toFetch.length > 0) {
    const resolvers = new Map();
    for (const id of toFetch) {
      let resolve;
      const pr = new Promise((r) => {
        resolve = r;
      });
      resolvers.set(id, { resolve, pr });
      inFlight.set(id, pr);
      pending.push(
        pr.then((url) => {
          if (url) covers[id] = url;
        })
      );
    }
    const fields = toFetch
      .map(
        (id) =>
          `m${id}: Media(idMal: ${id}, type: ANIME) { coverImage { extraLarge } }`
      )
      .join("\n");
    const data = await enqueue({ query: `query { ${fields} }` });
    for (const id of toFetch) {
      const url = data?.["m" + id]?.coverImage?.extraLarge || null;
      const { resolve, pr } = resolvers.get(id);
      resolve(url);
      if (inFlight.get(id) === pr) inFlight.delete(id);
    }
  }
  await Promise.all(pending);
  return covers;
}
