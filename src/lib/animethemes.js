// Shared AnimeThemes GraphQL client + data helpers.
// Used by the build-time fetcher (src/data/fetch-openings.mjs, Node)
// and browser clients (src/scripts/mal-pool.js, SubmitOpeningPage.tsx).
// Keep this module environment-agnostic: no fs, no localStorage.

// AnimeThemes sits behind Cloudflare and blocks default Node UAs, while
// Firefox/Safari honor custom User-Agent on fetch() and fail CORS preflight
// because graphql.animethemes.moe only allows Content-Type and Authorization.
export function getDefaultHeaders(
  isNode = typeof process !== "undefined" && Boolean(process.versions?.node)
) {
  return isNode ? { "User-Agent": "OpeningGuessr/1.0" } : {};
}
const GRAPHQL = "https://graphql.animethemes.moe/";
const MAX_RETRIES = 3;

const GQL_QUERY = `query ($id: [Int!]) {
  findAnimeByExternalSite(site: MAL, id: $id) {
    title { romaji english }
    slug
    resources { nodes { externalId site } }
    animethemes {
      type
      sequence
      song {
        title { romaji }
        performances {
          artist { name { main } }
        }
      }
      animethemeentries(first: 1) {
        videos { nodes { link audio { link } } }
      }
    }
    synonyms { text }
  }
}`;

const ANIME_THEME_FIELDS = `
  id slug title { romaji english } year
  resources { nodes { site externalId } }
  images { nodes { facet link } }
  synonyms { text }
  animethemes(type: OP) {
    id type sequence slug
    song { title { romaji } performances { artist { name { main } } } }
    animethemeentries(first: 2) { videos { nodes { link audio { link } } } }
  }
`;

const GQL_SEARCH_QUERY = `query ($search: String!, $first: Int!) {
  animePagination(search: $search, first: $first) { data { ${ANIME_THEME_FIELDS} } }
}`;

const GQL_ANIME_BY_SLUG_QUERY = `query ($slug: String!) {
  anime(slug: $slug) { ${ANIME_THEME_FIELDS} }
}`;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export function isValidAnimeThemesUrl(url) {
  try {
    const { protocol, hostname } = new URL(url);
    const host = hostname.toLowerCase();
    return protocol === "https:" && (host === "animethemes.moe" || host.endsWith(".animethemes.moe"));
  } catch {
    return false;
  }
}

export function pickBestVideoNode(theme) {
  let videoOnly = null;
  for (const entry of theme?.animethemeentries || []) {
    for (const node of entry?.videos?.nodes || []) {
      if (!isValidAnimeThemesUrl(node?.link)) continue;
      if (isValidAnimeThemesUrl(node?.audio?.link)) return { video: node.link, audio: node.audio.link };
      if (!videoOnly) videoOnly = { video: node.link, audio: null };
    }
  }
  return videoOnly;
}

export async function fetchWithRetry(url, opts = {}, retries = MAX_RETRIES) {
  const headers = { ...getDefaultHeaders(), ...(opts.headers || {}) };
  for (let i = 0; i < retries; i++) {
    if (opts.signal?.aborted) return null;
    try {
      const res = await fetch(url, { ...opts, headers });
      if (res.ok) return res;
      if (opts.signal?.aborted) return null;
      const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
      if (!retryable) return null;
      if (i < retries - 1) await sleep(res.status === 429 ? 2000 * (i + 1) : 1000 * (i + 1));
    } catch {
      if (opts.signal?.aborted) return null;
      if (i < retries - 1) await sleep(1000 * (i + 1));
    }
  }
  return null;
}

async function runGraphql(query, variables, { signal, throwOnError = true } = {}) {
  const res = await fetchWithRetry(GRAPHQL, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  if (signal?.aborted) throw Object.assign(new Error("Request aborted"), { name: "AbortError" });
  const text = res ? await res.text() : null;
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch {}
  }
  if (signal?.aborted) throw Object.assign(new Error("Request aborted"), { name: "AbortError" });
  if (!data || data.errors) {
    if (throwOnError) throw new Error("Failed to reach AnimeThemes. Please try again.");
    return null;
  }
  return data.data;
}

export function pickOpEntry(animeData) {
  const op = (animeData?.animethemes || [])
    .filter((t) => t.type === "OP")
    .sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0))[0];
  const video = op?.animethemeentries?.[0]?.videos?.nodes?.[0];
  if (!video?.link) return null;
  return {
    name: animeData.title?.romaji || animeData.slug,
    slug: animeData.slug,
    video: video.link,
    audio: video.audio?.link || null,
    songTitle: op.song?.title?.romaji || null,
    songArtist: op.song?.performances?.[0]?.artist?.name?.main || null,
  };
}

export async function queryAnimeThemes(malIds, { throwOnError = false } = {}) {
  const data = await runGraphql(GQL_QUERY, { id: malIds }, { throwOnError });
  return data?.findAnimeByExternalSite || [];
}

export function mapThemesByMalId(themes) {
  const byMalId = new Map();
  for (const t of themes) {
    const malResource = t.resources?.nodes?.find((r) => r.site === "MAL");
    if (malResource?.externalId) byMalId.set(malResource.externalId, t);
  }
  return byMalId;
}

export function collectTitles(themeData, ...fallbacks) {
  const titles = [];
  const push = (t) => {
    if (t && !titles.includes(t)) titles.push(t);
  };
  push(themeData.title?.romaji);
  for (const f of fallbacks) push(f);
  push(themeData.title?.english);
  for (const syn of themeData.synonyms || []) push(syn.text);
  if (!titles.length) titles.push(themeData.title?.romaji || themeData.slug);
  return titles;
}

function normalizeAnimeSearchRecord(anime) {
  const malId = Number(anime?.resources?.nodes?.find((r) => r.site === "MAL")?.externalId);
  const openings = (anime?.animethemes || [])
    .filter((t) => t?.type === "OP")
    .map((t) => {
      const media = pickBestVideoNode(t);
      if (!media || !Number.isInteger(Number(t.id)) || Number(t.id) <= 0) return null;
      const sequence = Number.isFinite(t.sequence) ? t.sequence : 1;
      return {
        themeId: Number(t.id),
        opSlug: t.slug || `OP${sequence}`,
        sequence,
        songTitle: t.song?.title?.romaji || null,
        songArtist: t.song?.performances?.[0]?.artist?.name?.main || null,
        ...media,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.sequence - b.sequence || a.opSlug.localeCompare(b.opSlug));

  const imageNodes = anime.images?.nodes || [];
  const cover =
    imageNodes.find((img) => img?.facet === "LARGE_COVER")?.link ||
    imageNodes.find((img) => img?.facet === "SMALL_COVER")?.link ||
    imageNodes[0]?.link ||
    null;

  return {
    id: Number(anime.id),
    slug: anime.slug,
    name: anime.title?.romaji || anime.title?.english || anime.slug,
    name_english: anime.title?.english || null,
    titles: collectTitles(anime),
    year: Number.isFinite(anime.year) ? anime.year : null,
    mal_id: Number.isInteger(malId) && malId > 0 ? malId : null,
    cover,
    openings,
  };
}

export async function searchAnimeThemes(query, { limit = 10, signal } = {}) {
  const trimmed = typeof query === "string" ? query.trim() : "";
  if (!trimmed) return [];
  const data = await runGraphql(GQL_SEARCH_QUERY, { search: trimmed, first: limit }, { signal });
  return (data?.animePagination?.data || [])
    .map(normalizeAnimeSearchRecord)
    .filter((a) => a.slug && a.openings.length > 0);
}

export async function fetchAnimeThemeBySlugAndId(slug, themeId) {
  const cleanSlug = typeof slug === "string" ? slug.trim() : "";
  const id = Number(themeId);
  if (!cleanSlug || !Number.isInteger(id) || id <= 0) return null;
  const data = await runGraphql(GQL_ANIME_BY_SLUG_QUERY, { slug: cleanSlug });
  if (!data?.anime) return null;
  const anime = normalizeAnimeSearchRecord(data.anime);
  const op = anime.openings.find((o) => o.themeId === id);
  if (!op) return null;
  return {
    anime: {
      slug: anime.slug,
      name: anime.name,
      name_english: anime.name_english,
      titles: anime.titles,
      year: anime.year,
      mal_id: anime.mal_id,
      cover: anime.cover,
    },
    theme: {
      themeId: op.themeId,
      opSlug: op.opSlug,
      opSequence: op.sequence,
      songTitle: op.songTitle,
      songArtist: op.songArtist,
      video: op.video,
      audio: op.audio,
    },
  };
}
