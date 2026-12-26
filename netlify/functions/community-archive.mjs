import { getCommunityArchive, getCommunityDb } from "../../src/lib/community-db.js";
import { json } from "../../src/lib/netlify-http.js";

const NO_STORE = { "Cache-Control": "no-store" };

export default async (req) => {
  if ((req.method || "GET").toUpperCase() !== "GET") {
    return json({ error: "Method not allowed" }, 405, NO_STORE);
  }

  try {
    const params = new URL(req.url).searchParams;
    const db = await getCommunityDb();
    const result = await getCommunityArchive(db, {
      limit: params.get("limit") ?? 24,
      offset: params.get("offset") ?? 0,
    });
    return json(result.body, result.httpStatus, NO_STORE);
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : "Failed to load archive" },
      500,
      NO_STORE
    );
  }
};
