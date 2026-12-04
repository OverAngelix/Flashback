import { describe, expect, it } from "vitest";
import { canCheck, playedContaining } from "./boardSelections";

const played = [
  { selection: "pop+rock", players: 3 },
  { selection: "fr", players: 2 },
  { selection: "all", players: 1 },
];

describe("canCheck", () => {
  it("laisse cocher une catégorie qui mène à une sélection jouée", () => {
    expect(canCheck(played, new Set(), "pop")).toBe(true);
    expect(canCheck(played, new Set(["pop"]), "rock")).toBe(true);
  });
  it("refuse une catégorie qui ne mène à aucune sélection jouée", () => {
    expect(canCheck(played, new Set(), "jazz")).toBe(false);
    expect(canCheck(played, new Set(["pop"]), "fr")).toBe(false);
    expect(canCheck(played, new Set(["pop", "rock"]), "fr")).toBe(false);
  });
  it("permet toujours de décocher", () => {
    expect(canCheck(played, new Set(["pop"]), "pop")).toBe(true);
  });
  it("ne bloque rien tant que la liste est inconnue ou vide", () => {
    expect(canCheck(null, new Set(), "jazz")).toBe(true);
    expect(canCheck([], new Set(["pop"]), "jazz")).toBe(true);
  });
});

describe("playedContaining", () => {
  it("propose les sélections jouées qui contiennent celle cochée, sans elle-même", () => {
    expect(playedContaining(played, new Set(["pop"]))).toEqual([{ selection: "pop+rock", players: 3 }]);
    expect(playedContaining(played, new Set(["pop", "rock"]))).toEqual([]);
  });
  it("ne propose rien sans catégorie cochée", () => {
    expect(playedContaining(played, new Set())).toEqual([]);
  });
});
