/**
 * Filtre des pseudos de compte : sexuel, injurieux, haineux, politique (personnalités et partis). C'est une première barrière, pas une
 * garantie : la liste se complète ici au fil des signalements.
 *
 * Deux listes pour éviter de refuser « Constance » ou « Dupont » :
 * - STRONG : racines longues et sans ambiguïté, refusées même au milieu d'un pseudo collé (« xxfuckxx ») ;
 * - WORDS : mots courts ou courants (« con », « pute », « sexe »), refusés seulement s'ils forment un
 *   mot du pseudo (séparé par un espace, un tiret, une majuscule…) ou le pseudo entier.
 * Le texte est normalisé avant la comparaison : sans accents, en minuscules, avec les remplacements
 * usuels (4 → a, 3 → e, 0 → o, $ → s…) et sans lettres répétées (« puuuute »).
 */

const STRONG = [
  // injures et sexe, français
  "putain", "salope", "salaud", "connard", "connasse", "encule", "enculer", "branlette", "branleur", "couille", "merde", "foutre",
  "petasse", "pouffiasse", "tapette", "tarlouze", "gouine", "pedophile", "pedocriminel", "orgasme", "erection", "bandant", "niquer",
  "sodomie", "fellation", "cunnilingus", "ejaculation", "masturbation", "pornographie", "pornhub", "xvideos",
  // injures et sexe, anglais
  "fuck", "shit", "bitch", "bastard", "asshole", "dickhead", "pussy", "whore", "cunt", "faggot", "porn", "blowjob", "handjob", "bukkake",
  "masturbat", "penis", "vagina", "vagin", "sperm", "cumshot", "pedophil", "paedophil", "rapist", "molest",
  // haine
  "nigger", "nigga", "nigg", "negre", "bougnoule", "bicot", "youpin", "chintoque", "sidaique", "hitler", "goebbels", "himmler", "mussolini", "heilhitler",
  "whitepower", "genocide",
  // politique : personnalités et partis (racines longues ; les noms courts ou communs sont dans WORDS)
  "macron", "melenchon", "zemmour", "sarkozy", "hollande", "mitterrand", "petain", "bardella", "retailleau", "philippot", "villepin", "chirac",
  "bolsonaro", "erdogan", "poutine", "putin", "zelensky", "netanyahu", "stalin", "staline", "ceausescu", "kimjong", "ayatollah",
  "rassemblementnational", "frontnational", "reconquete", "insoumis", "fasciste", "fascism", "communiste", "gauchiasse", "droitard",
  "ultradroite", "ultragauche", "extremedroite", "extremegauche",
];

const WORDS = [
  // sexe
  "sexe", "sex", "sexy", "cul", "bite", "zob", "teub", "queue", "chatte", "chibre", "nichon", "nichons", "seins", "boobs", "tits", "pute", "putes", "pd", "fdp", "ntm",
  "baise", "bander", "suce", "sucer", "salop", "slut", "cum", "anal", "nude", "nudes", "xxx", "nsfw", "dick", "cock", "pedo", "paedo", "pede", "rape", "viol", "violeur",
  "nique", "niqueur", "branle", "bordel", "gode",
  // injures
  "con", "cons", "conne", "debile", "cretin", "abruti", "batard", "enfoire", "ordure", "pourriture", "mongol", "mongolien", "retard", "retarded", "autiste", "handicape",
  "trisomique", "crevard", "merdeux",
  // haine
  "nazi", "nazis", "kkk", "negro", "nigger", "raton", "feuj", "nsdap", "heil", "daech", "fiotte", "pedale", "travelo", "tafiole",
  // politique, noms courts ou ambigus (refusés seulement comme mot entier : « Trumpette » reste possible)
  "trump", "biden", "obama", "lepen", "lfi", "pcf", "npa", "lrem", "zadig", "lenin", "lenine", "hamas", "hezbollah", "antifa", "facho", "fachos", "macronie", "sarko",
];

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "9": "g", "@": "a", $: "s", "!": "i", "€": "e", "|": "i", "+": "t" };

/** Sans accents, en minuscules, lettres répétées réduites à une seule. */
const squash = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/(.)\1+/g, "$1");

const normalize = (s: string): string => squash([...s].map((c) => LEET[c] ?? c).join(""));

const STRONG_SET = STRONG.map(squash);
const WORD_SET = new Set(WORDS.map(squash));

/** Coupe sur les séparateurs et sur les majuscules internes (« JeSuisUnePute » → je, suis, une, pute). */
function wordsOf(pseudo: string): string[] {
  const spaced = pseudo.replace(/([\p{Ll}\d])(\p{Lu})/gu, "$1 $2").replace(/[^\p{L}\p{N}@$!€|+]+/gu, " ");
  return spaced
    .split(" ")
    .map(normalize)
    .filter((w) => w.length > 0);
}

/** Vrai si le pseudo contient un terme interdit (aussi sans ses chiffres finaux : « LePen2027 », « Pute69 »). */
export function isOffensive(pseudo: string): boolean {
  const trimmed = pseudo.replace(/\d+$/, "");
  return containsForbidden(pseudo) || (trimmed !== pseudo && trimmed.length > 0 && containsForbidden(trimmed));
}

function containsForbidden(pseudo: string): boolean {
  const words = wordsOf(pseudo);
  const collapsed = words.join("");
  // Lettres seules (« p.u.t.e », « p u t e ») : le pseudo entier, avec ou sans « x » décoratifs autour.
  const bare = collapsed.replace(/^x+|x+$/g, "").replace(/^[0-9]+|[0-9]+$/g, "");
  if (WORD_SET.has(collapsed) || WORD_SET.has(bare)) return true;
  if (words.some((w) => WORD_SET.has(w) || WORD_SET.has(w.replace(/^x+|x+$/g, "")))) return true;
  return STRONG_SET.some((term) => collapsed.includes(term));
}

/** Pseudos réservés : on ne doit pas pouvoir se faire passer pour le jeu ou son éditeur. */
const RESERVED = ["admin", "administrateur", "administrator", "moderateur", "moderator", "modo", "flashback", "overangelix", "hote", "host", "systeme", "system", "serveur", "server", "support", "anonyme", "anonymous", "invite", "guest", "joueur", "toi", "null", "undefined", "unknown", "inconnu", "none", "nil", "root", "default"].map(squash);

/**
 * La clé est réduite comme la liste (« null » → « nul », « suport »), sinon les mots à lettres doublées ne seraient jamais reconnus ;
 * `normalize` attrape aussi « nu11 » ou « adm1n ».
 */
export const isReserved = (key: string): boolean => RESERVED.includes(normalize(key));
