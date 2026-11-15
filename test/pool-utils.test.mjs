import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeTitle,
  titlesEqual,
  matchTitles,
  filterPool,
} from "../src/scripts/pool-utils.js";

describe("normalizeTitle", () => {
  it("ignores case, punctuation and extra spaces", () => {
    assert.equal(normalizeTitle("  Shingeki no Kyojin!! "), "shingeki no kyojin");
    assert.equal(normalizeTitle("K-ON!"), "k on");
  });
});

describe("titlesEqual", () => {
  it("matches despite punctuation/case", () => {
    assert.ok(titlesEqual("Attack on Titan", "attack on titan!"));
    assert.ok(!titlesEqual("Naruto", "Naruto Shippuden"));
    assert.ok(!titlesEqual("", "  "));
  });
});

describe("matchTitles", () => {
  const pool = [
    { name: "Shingeki no Kyojin", titles: ["Shingeki no Kyojin", "Attack on Titan"] },
    { name: "K-ON!", titles: ["K-ON!", "Keion"] },
  ];
  it("finds by normalized substring", () => {
    assert.equal(matchTitles(pool, "attack on titan!").length, 1);
    assert.equal(matchTitles(pool, "keion").length, 1);
    assert.equal(matchTitles(pool, "  ").length, 0);
  });
});

describe("filterPool", () => {
  const source = [
    { rank: 10, genres: ["Action"] },
    { rank: null, genres: ["Action"] },
    { rank: 500, genres: ["Comedy"] },
  ];
  it("drops null ranks when a bound is set", () => {
    assert.equal(filterPool(source, { rankMax: 100 }).length, 1);
  });
});
