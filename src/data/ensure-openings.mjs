import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const target = new URL("../../public/data/openings.json", import.meta.url);
const metaTarget = new URL("../../public/data/openings-meta.json", import.meta.url);

if (!existsSync(target)) {
    const result = spawnSync(process.execPath, ["src/data/fetch-openings.mjs"], {
        stdio: "inherit",
    });
    process.exit(result.status ?? 1);
}

// Derive the small menu file without a network fetch.
if (!existsSync(metaTarget)) {
    const full = JSON.parse(readFileSync(target, "utf-8"));
    const meta = full.map((a) => ({
        mal_id: a.mal_id,
        rank: a.rank,
        genres: a.genres,
    }));
    writeFileSync(metaTarget, JSON.stringify(meta));
}
