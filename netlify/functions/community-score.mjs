import { extractClientIp, getCommunityDb, hashVoter, recordCommunityScore } from "../../src/lib/community-db.js";
import { json } from "../../src/lib/netlify-http.js";

const NO_STORE = { "Cache-Control": "no-store" };

export default async (req) => {
  if ((req.method || "GET").toUpperCase() !== "POST") {
    return json({ error: "Method not allowed" }, 405, NO_STORE);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400, NO_STORE);
  }

  try {
    const db = await getCommunityDb();
    const result = await recordCommunityScore(db, {
      openingId: body?.openingId,
      guessesUsed: body?.guessesUsed,
      won: body?.won,
      voterHash: hashVoter(extractClientIp(req)),
    });
    return json(result.body, result.httpStatus, NO_STORE);
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : "Failed to record score" },
      500,
      NO_STORE
    );
  }
};
