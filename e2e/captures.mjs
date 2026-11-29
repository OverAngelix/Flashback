/**
 * Plaquettes tests : captures du salon de l'écran hôte dans le cas chargé (10 joueurs, 20 catégories),
 * en 16:9 et sur tablette, rangées dans docs/captures/ (suivies par git, écrasées à chaque lancement).
 *
 * Prérequis : `npm run build` dans server/ et dans client/, et un Chrome installé (CHROME_PATH sinon).
 * Lancer : `npm run captures` dans e2e/. Le script échoue si le salon déborde de l'écran.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";

const ROOT = new URL("../", import.meta.url).pathname;
const OUT = ROOT + "docs/captures/";
const PORT = process.env.E2E_CAPTURE_PORT ?? "3396";
const BASE = `http://localhost:${PORT}`;
mkdirSync(OUT, { recursive: true });

const CHROME =
  process.env.CHROME_PATH ??
  ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
if (!CHROME) throw new Error("Chrome introuvable : définir CHROME_PATH.");
for (const f of ["server/dist/index.js", "client/dist/index.html"]) {
  if (!existsSync(ROOT + f)) throw new Error(`${f} absent : lancer npm run build dans server/ et client/.`);
}

/** Une capture par ligne : nom du fichier, taille, tablette tactile ou non, page entière (portrait : la page défile). */
const SHOTS = [
  { name: "salon-16-9-1280x720", width: 1280, height: 720 },
  { name: "salon-16-9-1920x1080", width: 1920, height: 1080 },
  { name: "salon-tablette-ipad-paysage", width: 1024, height: 768, tablet: true },
  { name: "salon-tablette-ipad-portrait", width: 768, height: 1024, tablet: true, fullPage: true },
];
const PLAYERS = ["Ana", "Ben", "Cléo", "Dark", "Élodie", "Farid", "Gaëlle", "Hugo", "Inès", "Maximilien"];
const CATEGORIES = 20;

const server = spawn("node", ["dist/index.js"], { cwd: ROOT + "server", env: { ...process.env, PORT } });
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("Le serveur n'a pas démarré.")), 10000);
  server.stdout.on("data", (d) => String(d).includes("titres chargés") && (clearTimeout(timer), resolve()));
  server.on("exit", (c) => reject(new Error(`Le serveur s'est arrêté (code ${c}).`)));
});
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
const sockets = [];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  // Sans la fenêtre des nouveautés par-dessus le menu.
  await page.goto(BASE + "/?nosplash");
  await page.evaluate(() => localStorage.setItem("flashback.news", "99.0.0"));
  await page.goto(BASE + "/?nosplash");
  await page.waitForSelector('[data-testid="menu-host"]');
  await page.click('[data-testid="menu-host"]');
  await page.waitForSelector('[data-testid="room-code"]');
  const code = await page.$eval('[data-testid="room-code"]', (e) => e.textContent.replace(/\s+/g, ""));

  // Les joueurs rejoignent dans l'ordre : le premier (Ana) est le chef de partie, qui règle les catégories.
  let available = [];
  const join = async (i) => {
    sockets.push(
      await new Promise((resolve) => {
        const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
        ws.onmessage = (m) => {
          const view = JSON.parse(m.data).view;
          if (view?.availableCategories) available = view.availableCategories;
        };
        ws.onopen = () => {
          ws.send(JSON.stringify({ type: "player:join", code, name: PLAYERS[i], avatar: i }));
          setTimeout(() => resolve(ws), 150);
        };
      }),
    );
  };
  // Salon presque vide : les emplacements libres se voient (3 joueurs, aucune catégorie cochée).
  for (let i = 0; i < 3; i++) await join(i);
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="lobby-free"]').length === 7, { timeout: 5000 });
  await pause(1200);
  await page.screenshot({ path: `${OUT}salon-peu-de-joueurs-1280x720.png` });
  console.log("✓ salon-peu-de-joueurs-1280x720.png (3 joueurs, 7 emplacements libres)");
  for (let i = 3; i < PLAYERS.length; i++) await join(i);
  const categories = available.filter((c) => c.count > 0).slice(0, CATEGORIES).map((c) => c.id);
  sockets[0].send(JSON.stringify({ type: "host:setCategories", categories }));
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid="chip"]').length === n, { timeout: 5000 }, categories.length);
  console.log(`salon ${code} : ${PLAYERS.length} joueurs, ${categories.length} catégories`);

  for (const s of SHOTS) {
    await page.setViewport({ width: s.width, height: s.height, isMobile: !!s.tablet, hasTouch: !!s.tablet });
    await pause(1500);
    const o = await page.evaluate(() => ({
      x: document.documentElement.scrollWidth - innerWidth,
      y: document.documentElement.scrollHeight - innerHeight,
      launch: document.querySelector('[data-testid="start"]').getBoundingClientRect().bottom,
    }));
    // Jamais de défilement horizontal ; en vertical, seule la page portrait peut défiler.
    const problem = o.x > 1 ? `déborde de ${o.x}px sur la largeur` : !s.fullPage && o.y > 1 ? `déborde de ${o.y}px sur la hauteur` : null;
    if (problem) failed = true;
    await page.screenshot({ path: `${OUT}${s.name}.png`, fullPage: !!s.fullPage });
    console.log(`${problem ? "✗" : "✓"} ${s.name}.png${problem ? " : " + problem : ""}`);
  }
} finally {
  sockets.forEach((ws) => ws.close());
  await browser.close();
  server.kill();
}
console.log(`Captures écrites dans ${OUT}`);
if (failed) process.exit(1);
