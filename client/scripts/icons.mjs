// Icônes de l'application, dessinées d'après la marque du jeu (BrandMark.vue : deux croches en dégradé
// rose, violet, cyan) sur le fond nuit et les halos des pubs (marketing/pub.css).
//
//   npm run icons:build   -> public/favicon.svg, favicon-32.png, icon-192.png, icon-512.png,
//                            icon-maskable-512.png, apple-touch-icon.png
//
// Les PNG sont rendus par Chrome sans interface (CHROME_PATH si le chemin n'est pas standard).
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PUBLIC = resolve(fileURLToPath(import.meta.url), "../../public");
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

/** Les deux croches, dans le repère 64x64 de BrandMark.vue. */
const MARK = `
  <ellipse cx="17" cy="50" rx="10" ry="7.5" transform="rotate(-20 17 50)" />
  <ellipse cx="45" cy="44" rx="10" ry="7.5" transform="rotate(-20 45 44)" />
  <rect x="23" y="14" width="4" height="36" rx="2" />
  <rect x="51" y="8" width="4" height="36" rx="2" />
  <path d="M23 14 L55 6 L55 17 L23 25 Z" />`;
/** Centre de la marque dans ce repère (boîte de 7 à 55 en x, de 6 à 57 en y). */
const MARK_CENTER = [31, 31.5];

/**
 * Une icône carrée de 512 unités.
 * @param {object} o
 * @param {number} o.radius  arrondi des coins (0 : carré plein, le système découpe lui-même)
 * @param {number} o.scale   taille de la marque (unités de l'icône par unité de BrandMark)
 * @param {boolean} o.glow   halo flou sous la marque (inutile en tout petit)
 */
function iconSvg({ radius, scale, glow }) {
  const [cx, cy] = MARK_CENTER;
  const place = `translate(256 262) scale(${scale}) translate(${-cx} ${-cy})`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#22104d" />
      <stop offset="1" stop-color="#0b0720" />
    </linearGradient>
    <radialGradient id="pink" cx="0.12" cy="0.08" r="0.75">
      <stop offset="0" stop-color="#ff3d9a" stop-opacity="0.55" />
      <stop offset="1" stop-color="#ff3d9a" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="cyan" cx="0.95" cy="1" r="0.7">
      <stop offset="0" stop-color="#27d9ff" stop-opacity="0.35" />
      <stop offset="1" stop-color="#27d9ff" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="note" gradientUnits="userSpaceOnUse" x1="6" y1="4" x2="58" y2="60">
      <stop offset="0" stop-color="#ff3d9a" />
      <stop offset="0.55" stop-color="#7c5cff" />
      <stop offset="1" stop-color="#27d9ff" />
    </linearGradient>
    <filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.2" /></filter>
    <clipPath id="shape"><rect width="512" height="512" rx="${radius}" /></clipPath>
  </defs>
  <g clip-path="url(#shape)">
    <rect width="512" height="512" fill="url(#bg)" />
    <rect width="512" height="512" fill="url(#pink)" />
    <rect width="512" height="512" fill="url(#cyan)" />
    <g transform="${place}">
      ${glow ? `<g fill="url(#note)" filter="url(#blur)" opacity="0.75">${MARK}</g>` : ""}
      <g fill="url(#note)">${MARK}</g>
    </g>
  </g>
</svg>
`;
}

/** Arrondi d'une icône d'application « classique » (proche de celui des écrans d'accueil). */
const ROUNDED = 112;

const outputs = [
  // Onglet du navigateur : marque grande, sans halo (illisible à 16 px).
  { file: "favicon.svg", svg: iconSvg({ radius: ROUNDED, scale: 7.6, glow: false }) },
  { file: "favicon-32.png", size: 32, svg: iconSvg({ radius: ROUNDED, scale: 7.6, glow: false }) },
  // Manifeste, usage « any » : coins arrondis et transparents.
  { file: "icon-192.png", size: 192, svg: iconSvg({ radius: ROUNDED, scale: 6.4, glow: true }) },
  { file: "icon-512.png", size: 512, svg: iconSvg({ radius: ROUNDED, scale: 6.4, glow: true }) },
  // Manifeste, usage « maskable » : carré plein, marque dans le cercle central (80 % du côté).
  { file: "icon-maskable-512.png", size: 512, svg: iconSvg({ radius: 0, scale: 5.2, glow: true }) },
  // iPhone : carré plein, iOS arrondit lui-même.
  { file: "apple-touch-icon.png", size: 180, svg: iconSvg({ radius: 0, scale: 6, glow: true }) },
];

const tmp = mkdtempSync(join(tmpdir(), "flashback-icons-"));
try {
  for (const { file, size, svg } of outputs) {
    if (!size) {
      writeFileSync(join(PUBLIC, file), svg);
      console.log(file);
      continue;
    }
    // Page à la taille voulue, fond transparent : le SVG est mis à l'échelle par le navigateur.
    const page = join(tmp, `${file}.html`);
    writeFileSync(
      page,
      `<!doctype html><html><body style="margin:0;background:transparent">${svg.replace('width="512" height="512"', `width="${size}" height="${size}"`)}</body></html>`,
    );
    execFileSync(
      CHROME,
      [
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        "--force-device-scale-factor=1",
        "--default-background-color=00000000",
        `--window-size=${size},${size}`,
        `--screenshot=${join(PUBLIC, file)}`,
        `file://${page}`,
      ],
      { stdio: "ignore" },
    );
    console.log(file);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
