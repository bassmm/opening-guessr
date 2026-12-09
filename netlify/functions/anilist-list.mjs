// Proxies the AniList GraphQL API for public anime lists by username.
// No key needed: MediaListCollection works unauthenticated for public lists
// and returns the full list in one request, split by status and custom lists.

const ANILIST = "https://graphql.anilist.co";
const INCLUDED_STATUSES = new Set([
  "CURRENT",
  "COMPLETED",
  "PAUSED",
  "DROPPED",
  "REPEATING",
]);
const MAX_ATTEMPTS = 3;

const QUERY = `query ($userName: String) {
  MediaListCollection(userName: $userName, type: ANIME) {
    lists {
      entries {
        status
        media {
          idMal
          isAdult
          title { english romaji }
          genres
          coverImage { large extraLarge }
        }
      }
    }
  }
}`;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchCollection(username) {
  let lastStatus = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let res;
    try {
      res = await fetch(ANILIST, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ query: QUERY, variables: { userName: username } }),
      });
    } catch {
      lastStatus = null;
      if (attempt < MAX_ATTEMPTS - 1) await sleep(1000 * 2 ** attempt);
      continue;
    }
    if (res.status === 404) return { notFound: true };
    if (res.status === 429 || res.status >= 500) {
      lastStatus = res.status;
      if (attempt < MAX_ATTEMPTS - 1) {
        const retryAfter = parseInt(res.headers?.get("retry-after") || "", 10);
        await sleep(
          Number.isFinite(retryAfter)
            ? Math.min(retryAfter * 1000, 60000)
            : 1000 * 2 ** attempt
        );
      }
      continue;
    }
    if (!res.ok) return { errorStatus: res.status };
    const data = await res.json().catch(() => null);
    return { lists: data?.data?.MediaListCollection?.lists || [] };
  }
  return lastStatus ? { errorStatus: lastStatus } : { unreachable: true };
}

function toEntries(lists) {
  const byMalId = new Map();
  for (const list of lists || []) {
    for (const entry of list.entries || []) {
      if (!INCLUDED_STATUSES.has(entry.status)) continue;
      const media = entry.media;
      if (!media?.idMal || media.isAdult || byMalId.has(media.idMal)) continue;
      const title = media.title?.english || media.title?.romaji;
      if (!title) continue;
      byMalId.set(media.idMal, {
        mal_id: media.idMal,
        title,
        cover: media.coverImage?.extraLarge || media.coverImage?.large || null,
        genres: media.genres || [],
      });
    }
  }
  return [...byMalId.values()];
}

export default async (req) => {
  const username = new URL(req.url).searchParams.get("username")?.trim();
  if (!username) {
    return json({ error: "Missing username parameter" }, 400);
  }

  const result = await fetchCollection(username);
  if (result.notFound) {
    return json({ error: `AniList user "${username}" not found` }, 404);
  }
  if (result.unreachable) {
    return json({ error: "Failed to reach AniList" }, 502);
  }
  if (result.errorStatus) {
    return json({ error: `AniList returned status ${result.errorStatus}` }, 502);
  }

  const entries = toEntries(result.lists);
  if (!entries.length) {
    return json(
      {
        error: `No public anime found for "${username}". The list may be private or empty.`,
      },
      404
    );
  }
  return json({ entries });
};
