/**
 * Recoupe les années de server/data/catalog.json avec MusicBrainz (première sortie connue d'un
 * enregistrement) et inscrit le résultat dans le titre lui-même (`yearCheck`).
 *
 * Usage : npm run catalog:verify [-- --list] [-- --refresh] [-- --manual]
 * - Un titre recoupé ne l'est plus jamais tant que son année ne change pas : seuls les nouveaux titres
 *   (ou ceux dont l'année a été corrigée) sont demandés. catalog.json est écrit après chaque titre :
 *   on peut arrêter et relancer à tout moment. --refresh : tout redemander.
 * - --list : aucune requête, affiche le bilan et les titres à vérifier (statut "earlier").
 * - Les années vérifiées à la main (yearSource "manual") sont sautées (--manual : les inclure).
 * - MusicBrainz freine (503) au-delà d'environ une requête par seconde : le délai s'allonge tout seul,
 *   puis raccourcit quand les réponses reviennent.
 * Seul le statut "earlier" demande une vérification ; pour corriger une année, éditer year dans
 * catalog.json et mettre yearSource à "manual".
 */
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { CatalogTrack, YearCheck } from "../catalog/types.js";

const DATA_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../data");
const CATALOG_PATH = resolve(DATA_DIR, "catalog.json");
/** Ancien rapport (avant `yearCheck`), repris une fois s'il existe encore. */
const LEGACY_REPORT_PATH = resolve(DATA_DIR, "year-report.json");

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

/** Entrée de l'ancien rapport year-report.json. */
interface LegacyReportEntry {
  query: string;
  year: number;
  mbYear: number | null;
  status: YearCheck["status"];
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

const today = () => new Date().toISOString().slice(0, 10);

/** À demander : pas encore recoupé pour l'année retenue (et hors années manuelles, sauf --manual). */
export function needsCheck(t: CatalogTrack, { refresh = false, withManual = false } = {}): boolean {
  if (t.yearSource === "manual" && !withManual) return false;
  return refresh || t.yearCheck?.year !== t.year;
}

export function statusOf(year: number, mbYear: number | null): YearCheck["status"] {
  return mbYear === null ? "no-data" : mbYear === year ? "ok" : mbYear < year ? "earlier" : "later";
}

/** Reprend les réponses de l'ancien rapport pour les titres dont l'année n'a pas changé. */
async function importLegacy(catalog: CatalogTrack[]): Promise<number> {
  if (!existsSync(LEGACY_REPORT_PATH)) return 0;
  const legacy = new Map((JSON.parse(await readFile(LEGACY_REPORT_PATH, "utf8")) as LegacyReportEntry[]).map((e) => [e.query, e]));
  let imported = 0;
  for (const t of catalog) {
    const e = legacy.get(t.query);
    if (!t.yearCheck && e && e.year === t.year) {
      t.yearCheck = { source: "musicbrainz", year: e.year, mbYear: e.mbYear, status: statusOf(e.year, e.mbYear), date: today() };
      imported++;
    }
  }
  return imported;
}

function summary(catalog: CatalogTrack[]) {
  const checked = catalog.filter((t) => t.yearCheck?.year === t.year);
  const validated = checked.filter((t) => t.yearCheck!.source === "validated").length;
  const mb = checked.filter((t) => t.yearCheck!.source === "musicbrainz");
  const count = (s: YearCheck["status"]) => mb.filter((t) => t.yearCheck!.status === s).length;
  // Un écart déjà tranché à la main (yearSource "manual") n'est plus à vérifier.
  const earlier = mb.filter((t) => t.yearCheck!.status === "earlier");
  const toReview = earlier.filter((t) => t.yearSource !== "manual");
  const settled = earlier.length - toReview.length;
  console.log(
    `\n${checked.length}/${catalog.length} titres traités : ${validated} validés d'office ; MusicBrainz : ${count("ok")} confirmés, ${toReview.length} à vérifier${settled ? ` (et ${settled} écarts tranchés à la main)` : ""}, ${count("later")} non concluants, ${count("no-data")} sans donnée.`,
  );
  for (const t of toReview) console.log(`  À VÉRIFIER : ${t.query} — retenu ${t.year}, MusicBrainz ${t.yearCheck!.mbYear}`);
}

async function main() {
  const refresh = process.argv.includes("--refresh");
  const withManual = process.argv.includes("--manual");
  const listOnly = process.argv.includes("--list");
  const catalog = JSON.parse(await readFile(CATALOG_PATH, "utf8")) as CatalogTrack[];
  const save = () => writeFile(CATALOG_PATH, `${JSON.stringify(catalog, null, 2)}\n`);

  const imported = await importLegacy(catalog);
  if (imported) {
    await save();
    console.log(`${imported} réponses reprises de l'ancien year-report.json (il peut être supprimé).`);
  }

  const todo = catalog.filter((t) => needsCheck(t, { refresh, withManual }));
  const manual = catalog.filter((t) => t.yearSource === "manual" && !withManual).length;
  console.log(`${catalog.length} titres : ${catalog.length - todo.length - manual} déjà recoupés, ${manual} vérifiés à la main sautés, ${todo.length} à demander.`);
  if (listOnly) return summary(catalog);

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
    t.yearCheck = { source: "musicbrainz", year: t.year, mbYear, status: statusOf(t.year, mbYear), date: today() };
    await save();
    const left = Math.round((((Date.now() - started) / (i + 1)) * (todo.length - i - 1)) / 60_000);
    const status = t.yearCheck.status;
    console.log(`${status === "earlier" ? `À VÉRIFIER : retenu ${t.year}, MusicBrainz ${mbYear}` : status} (délai ${(delay / 1000).toFixed(1)} s, reste ~${left} min)`);
  }

  summary(catalog);
  if (errors) console.log(`${errors} titres sans réponse : relancer npm run catalog:verify pour les reprendre.`);
}

// Lancé directement (pas importé par un test).
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main().catch((err) => {
  console.error(err);
  process.exit(1);
});
