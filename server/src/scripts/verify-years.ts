/**
 * Recoupe les années de server/data/catalog.json avec MusicBrainz (première sortie connue
 * d'un enregistrement) et écrit server/data/year-report.json.
 *
 * Usage : npm run catalog:verify [-- --refresh] [-- --manual]
 * - Reprise : le rapport est écrit après chaque titre ; une relance garde les réponses déjà obtenues
 *   pour un titre dont l'année n'a pas changé, et ne redemande que le reste (--refresh : tout refaire).
 * - Les années vérifiées à la main (yearSource "manual") sont sautées (--manual : les inclure).
 * - MusicBrainz freine (503) au-delà d'environ une requête par seconde : le délai s'allonge tout seul,
 *   puis raccourcit quand les réponses reviennent.
 * Seuls les statuts "earlier" demandent une vérification ; pour corriger une année, éditer
 * year dans catalog.json et mettre yearSource à "manual".
 */
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { CatalogTrack } from "../catalog/types.js";

const DATA_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../data");
const CATALOG_PATH = resolve(DATA_DIR, "catalog.json");
const REPORT_PATH = resolve(DATA_DIR, "year-report.json");

/** MusicBrainz tolère 1 requête par seconde en moyenne ; le délai s'adapte entre ces bornes. */
const MIN_DELAY_MS = 1100;
const MAX_DELAY_MS = 10_000;
/** Nom et version de l'application, sans moyen de contact (choix du projet : rien qui renvoie à son auteur). */
const USER_AGENT = "FlashbackGame/1.4";
/** Essais par titre avant de le laisser pour une prochaine relance. */
const ATTEMPTS = 6;

interface MbRecording {
  title: string;
  score: number;
  "first-release-date"?: string;
  "artist-credit"?: { name: string }[];
}

export interface YearReportEntry {
  query: string;
  year: number;
  yearSource: CatalogTrack["yearSource"];
  itunesYear: number;
  mbYear: number | null;
  /**
   * ok : MusicBrainz confirme. earlier : MusicBrainz connaît une sortie plus ancienne, à vérifier.
   * later : MusicBrainz ne connaît que des enregistrements plus récents (remaster, autre version),
   * sans valeur de preuve. no-data : introuvable ou service indisponible.
   */
  status: "ok" | "earlier" | "later" | "no-data";
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const baseTitle = (s: string) => norm(s.replace(/\([^)]*\)|\[[^\]]*\]/g, " ")).replace(/^the /, "");

async function firstReleaseYear(track: CatalogTrack): Promise<number | null> {
  const firstArtist = track.artist.split(/,|&|\bft\.?\b|\bfeat\.?\b/i)[0]!.trim();
  const title = track.title.replace(/\([^)]*\)/g, "").trim();
  const query = `recording:"${title.replace(/"/g, "")}" AND artist:"${firstArtist.replace(/"/g, "")}"`;
  const url = `https://musicbrainz.org/ws/2/recording?query=${encodeURIComponent(query)}&fmt=json&limit=25`;

  const res = await fetchThrottled(url);
  const { recordings } = (await res.json()) as { recordings: MbRecording[] };

  const wantTitle = baseTitle(track.title);
  const wantArtist = norm(firstArtist);
  const years = recordings
    .filter((r) => r.score >= 85 && baseTitle(r.title) === wantTitle)
    .filter((r) => (r["artist-credit"] ?? []).some((a) => norm(a.name).includes(wantArtist) || wantArtist.includes(norm(a.name))))
    .map((r) => Number(r["first-release-date"]?.slice(0, 4)))
    .filter((y) => Number.isFinite(y) && y > 1900);
  return years.length ? Math.min(...years) : null;
}

/** Délai courant entre deux requêtes : allongé à chaque 503, raccourci à chaque réponse. */
let delay = MIN_DELAY_MS;

/** Requête qui respecte le freinage de MusicBrainz (503, 429, Retry-After). */
async function fetchThrottled(url: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    await sleep(delay);
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
    if (res.status !== 503 && res.status !== 429) {
      delay = Math.max(MIN_DELAY_MS, delay * 0.9);
      if (!res.ok) throw new Error(`MusicBrainz ${res.status}`);
      return res;
    }
    const retryAfter = Number(res.headers.get("retry-after"));
    delay = Math.min(MAX_DELAY_MS, Math.max(delay * 1.6, Number.isFinite(retryAfter) ? retryAfter * 1000 : 0));
    if (attempt >= ATTEMPTS) throw new Error(`MusicBrainz ${res.status} après ${ATTEMPTS} essais`);
  }
}

async function readReport(): Promise<Map<string, YearReportEntry>> {
  if (!existsSync(REPORT_PATH)) return new Map();
  const entries = JSON.parse(await readFile(REPORT_PATH, "utf8")) as YearReportEntry[];
  return new Map(entries.map((e) => [e.query, e]));
}

async function main() {
  const refresh = process.argv.includes("--refresh");
  const withManual = process.argv.includes("--manual");
  const catalog = JSON.parse(await readFile(CATALOG_PATH, "utf8")) as CatalogTrack[];
  const previous = refresh ? new Map<string, YearReportEntry>() : await readReport();
  const results = new Map<string, YearReportEntry>();

  // Le rapport suit l'ordre du catalogue et ne garde que ses titres actuels.
  const save = () => writeFile(REPORT_PATH, `${JSON.stringify(catalog.flatMap((t) => results.get(t.query) ?? []), null, 2)}\n`);

  const todo: CatalogTrack[] = [];
  for (const t of catalog) {
    if (t.yearSource === "manual" && !withManual) continue;
    const known = previous.get(t.query);
    // Réponse déjà obtenue pour la même année : rien à redemander.
    if (known && known.year === t.year) results.set(t.query, known);
    else todo.push(t);
  }
  const skipped = catalog.length - todo.length - results.size;
  console.log(`${catalog.length} titres : ${results.size} déjà recoupés, ${skipped} vérifiés à la main sautés, ${todo.length} à demander.`);
  await save();

  let errors = 0;
  const started = Date.now();
  for (const [i, t] of todo.entries()) {
    process.stdout.write(`[${i + 1}/${todo.length}] ${t.query} … `);
    let mbYear: number | null;
    try {
      mbYear = await firstReleaseYear(t);
    } catch (err) {
      errors++;
      console.log(`erreur (${(err as Error).message}), à reprendre`);
      continue;
    }
    const status = mbYear === null ? "no-data" : mbYear === t.year ? "ok" : mbYear < t.year ? "earlier" : "later";
    results.set(t.query, { query: t.query, year: t.year, yearSource: t.yearSource, itunesYear: Number(t.releaseDate.slice(0, 4)), mbYear, status });
    await save();
    const left = Math.round((((Date.now() - started) / (i + 1)) * (todo.length - i - 1)) / 60_000);
    console.log(`${status === "earlier" ? `À VÉRIFIER : retenu ${t.year}, MusicBrainz ${mbYear}` : status} (délai ${(delay / 1000).toFixed(1)} s, reste ~${left} min)`);
  }

  const report = [...results.values()];
  const count = (s: YearReportEntry["status"]) => report.filter((r) => r.status === s).length;
  console.log(
    `\n${count("ok")} confirmées, ${count("earlier")} à vérifier, ${count("later")} non concluantes, ${count("no-data")} sans donnée (voir year-report.json).` +
      (errors ? `\n${errors} titres sans réponse : relancer npm run catalog:verify pour les reprendre.` : ""),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
