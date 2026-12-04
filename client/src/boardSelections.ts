/** Sélections de catégories qui ont un classement, d'après `/api/leaderboard` (les plus jouées d'abord). */
export interface PlayedSelection {
  selection: string;
  players: number;
}

const parts = (key: string): string[] => (key === "all" ? [] : key.split("+"));

/**
 * Peut-on cocher `id` en plus de `chosen` ? Oui si une sélection jouée contient toutes les catégories cochées
 * et celle-ci : ainsi « Rock » reste cochable quand « Pop » l'est déjà et que « Pop + Rock » a été jouée.
 * Une case déjà cochée se décoche toujours ; sans liste connue (chargement) ou sans aucune partie jouée, tout est permis.
 */
export function canCheck(played: readonly PlayedSelection[] | null, chosen: ReadonlySet<string>, id: string): boolean {
  if (chosen.has(id) || !played || played.length === 0) return true;
  const wanted = [...chosen, id];
  return played.some((p) => {
    const have = new Set(parts(p.selection));
    return wanted.every((c) => have.has(c));
  });
}

/** Sélections jouées qui contiennent strictement `chosen` (pour proposer une issue quand celle-ci est vide). */
export function playedContaining(played: readonly PlayedSelection[] | null, chosen: ReadonlySet<string>, limit = 5): PlayedSelection[] {
  if (!played || chosen.size === 0) return [];
  return played
    .filter((p) => {
      const have = new Set(parts(p.selection));
      return have.size > chosen.size && [...chosen].every((c) => have.has(c));
    })
    .slice(0, limit);
}
