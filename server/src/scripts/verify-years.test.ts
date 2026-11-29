import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CatalogTrack } from "../catalog/types.js";
import { needsCheck, statusOf } from "./verify-years.js";

const track = (over: Partial<CatalogTrack>): CatalogTrack => ({ year: 1985, yearSource: "itunes", query: "Titre - Artiste", ...over }) as CatalogTrack;

describe("recoupement des années", () => {
  it("demande un titre jamais recoupé, pas un titre déjà traité pour la même année", () => {
    assert.equal(needsCheck(track({})), true);
    assert.equal(needsCheck(track({ yearCheck: { source: "musicbrainz", year: 1985, mbYear: 1985, status: "ok", date: "2026-11-29" } })), false);
    assert.equal(needsCheck(track({ yearCheck: { source: "validated", year: 1985, mbYear: null, status: "ok", date: "2026-11-29" } })), false);
  });

  it("redemande un titre dont l'année a changé depuis, ou tout avec --refresh", () => {
    const checked = track({ year: 1986, yearCheck: { source: "musicbrainz", year: 1985, mbYear: 1985, status: "ok", date: "2026-11-29" } });
    assert.equal(needsCheck(checked), true);
    assert.equal(needsCheck(track({ yearCheck: { source: "validated", year: 1985, mbYear: null, status: "ok", date: "2026-11-29" } }), { refresh: true }), true);
  });

  it("saute les années vérifiées à la main, sauf avec --manual", () => {
    assert.equal(needsCheck(track({ yearSource: "manual" })), false);
    assert.equal(needsCheck(track({ yearSource: "manual" }), { withManual: true }), true);
  });

  it("classe la réponse de MusicBrainz", () => {
    assert.equal(statusOf(1985, 1985), "ok");
    assert.equal(statusOf(1985, 1984), "earlier");
    assert.equal(statusOf(1985, 1990), "later");
    assert.equal(statusOf(1985, null), "no-data");
  });
});
