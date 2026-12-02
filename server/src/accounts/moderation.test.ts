import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isOffensive, isReserved } from "./moderation.js";

describe("filtre des pseudos", () => {
  it("refuse les injures, le sexe et la haine, même déguisés", () => {
    for (const bad of [
      "pute", "Putain42", "xXputeXx", "p.u.t.e", "p u t e", "PUUUTE", "pvte".replace("v", "u"), "JeSuisUnePute", "fuck_you", "FUCK", "f4ck".replace("4", "u"),
      "connard", "Gros-Con", "sexe", "S3X", "enculé", "Enculer77", "n1gger", "nigga", "hitler", "Heil", "nazi", "Salope", "ntm", "FDP", "PD", "bite", "zob",
      "pédophile", "porno", "Bukkake", "bi7ch".replace("7", "t"), "sale_negre".replace("sale_", ""),
    ]) {
      assert.equal(isOffensive(bad), true, `${bad} devrait être refusé`);
    }
  });

  it("laisse passer les pseudos normaux, y compris ceux qui contiennent un mot court", () => {
    for (const ok of [
      "Constance", "Monique", "Cumulus", "Computer", "Député", "Siegfried", "Nazim", "Dupont", "Pierre-Luc", "Léa", "Ana", "Ben", "Cécile", "Hancock", "Peacock", "Dickens",
      "Grape", "Raptor", "Passage", "Classe", "Analyse", "Bitumen", "Kévin_42", "Joueur 7", "DJ Flash", "Mélomane", "Titanic", "Pipeau",
    ]) {
      assert.equal(isOffensive(ok), false, `${ok} ne devrait pas être refusé`);
    }
  });

  it("refuse les noms de personnalités et de partis politiques", () => {
    for (const bad of ["Mélenchon2027", "Macron", "xX_Zemmour_Xx", "Le Pen", "LePen2027", "Trump", "VivePoutine", "Bardella", "LFI", "Heil Putin", "Rassemblement National"]) {
      assert.equal(isOffensive(bad), true, `${bad} devrait être refusé`);
    }
    for (const ok of ["Trumpette", "Penelope", "Hélène Penot", "François", "Philippe", "Gauche Droite"]) {
      assert.equal(isOffensive(ok), false, `${ok} ne devrait pas être refusé`);
    }
  });

  it("réserve les noms qui se feraient passer pour le jeu", () => {
    assert.equal(isReserved("admin"), true);
    assert.equal(isReserved("flashback"), true);
    assert.equal(isReserved("jeanluc"), false);
  });

  it("réserve aussi les mots à lettres doublées, sous leur forme de clé de pseudo", () => {
    for (const key of ["null", "unknown", "undefined", "support", "nulll", "unkn0wn"]) {
      assert.equal(isReserved(key), true, `${key} devrait être réservé`);
    }
    assert.equal(isReserved("nullard"), false);
  });
});
