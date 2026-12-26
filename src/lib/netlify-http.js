export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function fetchUpstreamWithRetry(url, init = {}, maxAttempts = 3) {
  let lastRes = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let res;
    try {
      res = await fetch(url, init);
    } catch {
      lastRes = null;
      if (attempt < maxAttempts - 1) await sleep(1000 * 2 ** attempt);
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      lastRes = res;
      if (attempt < maxAttempts - 1) {
        const retryAfter = parseInt(res.headers?.get("retry-after") || "", 10);
        await sleep(
          Number.isFinite(retryAfter)
            ? Math.min(retryAfter * 1000, 60000)
            : 1000 * 2 ** attempt
        );
      }
      continue;
    }
    return res;
  }
  return lastRes;
}
