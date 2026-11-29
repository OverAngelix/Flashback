import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadCatalog } from "../catalog/store.js";
import { CATEGORIES } from "../catalog/types.js";
import { CAMPAIGN, campaignLevel } from "./campaign.js";
import { SOLO_LIVES } from "./types.js";

describe("campagne", () => {
  it("a des niveaux aux identifiants uniques, aux catégories connues et aux objectifs croissants", () => {
    const ids = CAMPAIGN.map((l) => l.id);
    assert.equal(new Set(ids).size, ids.length);
    const known = new Set(CATEGORIES.map((c) => c.id as string));
    for (const level of CAMPAIGN) {
      for (const c of level.categories) assert.ok(known.has(c), `${level.id} : catégorie ${c} inconnue`);
      assert.ok(level.goal >= 3, `${level.id} : objectif trop court`);
      assert.equal(campaignLevel(level.id), level);
    }
    for (let i = 1; i < CAMPAIGN.length; i++) assert.ok(CAMPAIGN[i]!.goal >= CAMPAIGN[i - 1]!.goal, "objectifs décroissants");
    assert.equal(campaignLevel("inconnu"), undefined);
  });

  it("garde assez de titres dans chaque niveau pour être rejoué, sur le vrai catalogue", async () => {
    const { catalog } = await loadCatalog();
    for (const level of CAMPAIGN) {
      const count = catalog.select([...level.categories]).length;
      // Une partie pioche au plus goal + SOLO_LIVES - 1 titres ; on en veut bien plus pour varier.
      assert.ok(count >= 5 * (level.goal + SOLO_LIVES), `${level.id} : seulement ${count} titres`);
    }
  });

  it("garde l'ordre des niveaux : chacun a sa colonne cmpN dans la table campagne_user", () => {
    // Ajouter un niveau : à la fin seulement, avec une migration ALTER TABLE campagne_user ADD COLUMN.
    assert.deepEqual(CAMPAIGN.slice(0, 12).map((l) => l.id), [
      "premiers-pas", "tour-du-monde", "pop", "guitares", "hip-hop", "dancefloor",
      "europe-latino", "retro", "annees-80-90", "nouveau-siecle", "annees-80", "grand-final",
    ]);
  });
});
