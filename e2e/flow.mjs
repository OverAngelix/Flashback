/**
 * Test de bout en bout : un écran hôte et deux téléphones (paysage) jouent un tour complet dans un
 * vrai Chrome, contre le vrai serveur et le vrai catalogue.
 *
 * Prérequis : `npm run build` dans server/ et dans client/, et un Chrome installé
 * (CHROME_PATH pour un chemin non standard). Lancer : `npm test` dans e2e/.
 * Les captures d'écran sont écrites dans e2e/shots/ (ignoré par git).
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import jsQR from "jsqr";
import { PNG } from "pngjs";
import puppeteer from "puppeteer-core";

const ROOT = new URL("../", import.meta.url).pathname;
const PORT = process.env.E2E_PORT ?? "3399";
const BASE = `http://localhost:${PORT}`;
const OUT = new URL("./shots/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const CHROME =
  process.env.CHROME_PATH ??
  ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
if (!CHROME) throw new Error("Chrome introuvable : définir CHROME_PATH.");
for (const f of ["server/dist/index.js", "client/dist/index.html"]) {
  if (!existsSync(ROOT + f)) throw new Error(`${f} absent : lancer npm run build dans server/ et client/.`);
}

// Le vrai serveur, sur un port dédié.
const server = spawn("node", ["dist/index.js"], { cwd: ROOT + "server", // Base SQLite jetable : le test ne touche jamais à la vraie.
  env: { ...process.env, PORT, FLASHBACK_DB: mkdtempSync(tmpdir() + "/flashback-e2e-") + "/test.db", FLASHBACK_ADMIN_USER: "patron", FLASHBACK_ADMIN_PASSWORD: "mot-de-passe-admin-e2e" } });
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("Le serveur n'a pas démarré.")), 10000);
  server.stdout.on("data", (d) => String(d).includes("titres chargés") && (clearTimeout(timer), resolve()));
  server.on("exit", (c) => reject(new Error(`Le serveur s'est arrêté (code ${c}).`)));
});

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const logs = [];
const pages = {};
const steps = [];
const ok = (name) => { steps.push("✓ " + name); console.log("✓ " + name); };

async function newPage(label, viewport) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport(viewport);
  pages[label] = page;
  page.on("pageerror", (e) => logs.push(`[${label}] pageerror: ${e.message}`));
  page.on("console", (m) => { if (["error", "warning"].includes(m.type())) logs.push(`[${label}] ${m.type()}: ${m.text()}`); });
  await page.evaluateOnNewDocument(() => {
    window.__plays = [];
    const orig = HTMLMediaElement.prototype.play;
    // __lastAudio : le dernier extrait joué (la voix du commentateur a son propre élément).
    HTMLMediaElement.prototype.play = function () { window.__plays.push(this.src); if (this.src.includes("/commentator/")) window.__voice = this; else window.__lastAudio = this; return orig.call(this); };
    // Faux verrou de mise en veille (Chrome sans interface le refuse) : __wakeHeld compte les verrous tenus.
    window.__wakeHeld = 0;
    Object.defineProperty(navigator, "wakeLock", {
      value: {
        async request() {
          window.__wakeHeld++;
          const listeners = [];
          let released = false;
          return {
            addEventListener: (_t, l) => listeners.push(l),
            async release() { if (released) return; released = true; window.__wakeHeld--; listeners.forEach((l) => l()); },
          };
        },
      },
    });
  });
  return page;
}
const sel = (id) => `[data-testid="${id}"]`;
const text = (page, s) => page.$eval(s, (e) => e.textContent.replace(/\s+/g, ""));
const shot = async (page, name) => { await new Promise((r) => setTimeout(r, 900)); return page.screenshot({ path: OUT + name + ".png" }); };
const overflow = (page) =>
  page.evaluate(() => ({
    x: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    y: document.documentElement.scrollHeight - window.innerHeight,
  }));
async function assertFits(page, label, { vertical = false } = {}) {
  const o = await overflow(page);
  if (o.x > 1) throw new Error(`${label} : déborde de ${o.x}px sur la largeur`);
  if (vertical && o.y > 1) throw new Error(`${label} : déborde de ${o.y}px sur la hauteur`);
}
const titles = (page) => page.$$eval(".track-card .title", (els) => els.map((e) => e.textContent.trim()));
/** L'élément est présent ET visible : aucun parent à moitié transparent (transition bloquée). */
async function painted(page, selector, label = selector) {
  try {
    await page.waitForFunction(
      (q) => {
        let e = document.querySelector(q);
        if (!e) return false;
        for (; e; e = e.parentElement) if (Number(getComputedStyle(e).opacity) < 0.99) return false;
        return true;
      },
      { timeout: 3000 },
      selector,
    );
  } catch {
    throw new Error(`${label} : présent dans la page mais invisible (transition bloquée ou transparent)`);
  }
}
const go = (page, url) => page.goto(url + (url.includes("?") ? "&" : "?") + "nosplash");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const phone = { width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

try {
  const host = await newPage("hôte", { width: 1280, height: 720 });
  await host.goto(BASE);
  await host.waitForSelector(sel("splash"));
  await sleep(600);
  await host.screenshot({ path: OUT + "00-splash.png" });
  await host.waitForFunction(() => !document.querySelector('[data-testid="splash"]'), { timeout: 8000 });
  ok("écran de démarrage : affiché au chargement, puis disparaît");

  // Installation : manifeste servi en JSON, chaque icône est une image à la taille annoncée.
  const install = await host.evaluate(async () => {
    const link = (rel) => document.querySelector(`link[rel="${rel}"]`)?.getAttribute("href");
    const res = await fetch(link("manifest"));
    const manifest = await res.json();
    const size = (src) => new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(`${img.naturalWidth}x${img.naturalHeight}`);
      img.onerror = () => resolve("erreur");
      img.src = src;
    });
    const icons = await Promise.all(manifest.icons.map(async (i) => ({ want: i.sizes, got: await size(i.src) })));
    const og = new URL(document.querySelector('meta[property="og:image"]').content).pathname;
    return {
      type: res.headers.get("content-type"),
      display: manifest.display,
      icons,
      apple: await size(link("apple-touch-icon")),
      svg: await size(document.querySelector('link[rel="icon"][type="image/svg+xml"]').getAttribute("href")),
      og: await size(og),
    };
  });
  if (!/json/.test(install.type ?? "")) throw new Error("manifeste servi en " + install.type);
  for (const i of install.icons) if (i.got !== i.want) throw new Error(`icône du manifeste : ${i.want} attendue, ${i.got} reçue`);
  if (install.apple !== "180x180" || install.svg === "erreur" || install.og !== "1600x840") throw new Error("icônes ou aperçu de partage : " + JSON.stringify(install));
  ok(`installation : manifeste (${install.display}, ${install.icons.length} icônes), favicon, icône iPhone et aperçu de partage servis`);

  // Nouveautés : présentées au premier passage, puis plus jamais pour cette version.
  await painted(host, sel("news"), "modale des nouveautés");
  const newsVersion = (await text(host, sel("news-version"))).replace(/^v/, "");
  const newsItems = await host.$$eval(`${sel("news")} .news-item`, (els) => els.length);
  if (!/^\d+(\.\d+)*$/.test(newsVersion) || newsItems < 1) throw new Error(`nouveautés inattendues : v${newsVersion}, ${newsItems} éléments`);
  await assertFits(host, "modale des nouveautés");
  await shot(host, "00b-news");
  await host.click(sel("news-close"));
  await host.waitForFunction(() => !document.querySelector('[data-testid="news"]'));
  if ((await host.evaluate(() => localStorage.getItem("flashback.news"))) !== newsVersion) throw new Error("version vue non mémorisée");
  await go(host, BASE);
  await host.waitForSelector(sel("menu-host"));
  await sleep(800);
  if (await host.$(sel("news"))) throw new Error("la modale des nouveautés revient après avoir été fermée");
  // Un joueur qui a vu une version plus ancienne ne voit que les nouveautés.
  await host.evaluate(() => localStorage.setItem("flashback.news", "0.1"));
  await go(host, BASE);
  await painted(host, sel("news"), "nouveautés pour un ancien joueur");
  if (!(await text(host, sel("news"))).includes("Quoideneuf")) throw new Error("un ancien joueur devrait voir « Quoi de neuf ? »");
  await host.keyboard.press("Escape");
  await host.waitForFunction(() => !document.querySelector('[data-testid="news"]'));
  if ((await host.evaluate(() => localStorage.getItem("flashback.news"))) !== newsVersion) throw new Error("Échap n'a pas mémorisé la version vue");
  ok(`nouveautés v${newsVersion} : ${newsItems} éléments au premier passage, plus rien une fois fermées, les seules nouveautés pour un ancien joueur`);

  await shot(host, "01-home");
  await host.waitForSelector(sel("menu-host"));

  // Menu : Héberger, Rejoindre et Solo sur une rangée, puis Multijoueur (grisé) et Paramètres.
  const tiles = await host.evaluate(() =>
    ["menu-host", "menu-join", "menu-solo", "menu-multi", "menu-settings"].map((id) => {
      const r = document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
      return { id, x: Math.round(r.left), y: Math.round(r.top), bottom: Math.round(r.bottom) };
    }),
  );
  const [h, j, so, m, st] = tiles;
  if (!(h.y === j.y && j.y === so.y && m.y === st.y && h.y < m.y && h.x < j.x && j.x < so.x && h.x === m.x && m.x < st.x)) {
    throw new Error("le menu n'est pas en deux rangées (3 puis 2) : " + JSON.stringify(tiles));
  }
  if (m.bottom > 720 - 40) throw new Error("le menu est collé au bas de l'écran : " + JSON.stringify(m));
  if (!(await host.$eval(sel("menu-multi"), (e) => e.disabled))) throw new Error("Multijoueur devrait être grisé");
  await host.click(sel("menu-multi")).catch(() => {});
  if (new URL(host.url()).pathname !== "/") throw new Error("Multijoueur ne devrait mener nulle part");
  ok("menu : deux rangées sous le titre (3 puis 2), pas collées au bas ; Multijoueur est grisé et inactif");

  // /host sans partie en cours renvoie au menu (une salle se crée avec « Héberger »).
  const direct = await newPage("direct-host", { width: 1280, height: 720 });
  await go(direct, BASE + "/host");
  await direct.waitForSelector(sel("menu-host"));
  if (new URL(direct.url()).pathname !== "/") throw new Error("/host aurait dû renvoyer au menu");
  await direct.close();
  ok("/host sans partie en cours : retour au menu, aucune salle créée");

  // Musique de menu : elle joue dans le menu, son rendu est audible et sans saturation, on peut la couper.
  await host.waitForFunction(() => window.__menuMusic && window.__menuMusic.state().playing === true);
  ok("musique de menu : lancée dans le menu");
  const stats = await host.evaluate(() => window.__menuMusic.renderOffline(8, 1));
  console.log(
    "    rendu : " + stats.seconds.toFixed(1) + " s, niveau " + stats.rms.toFixed(3) + ", crête " + stats.peak.toFixed(2) + ", audible " + (stats.audibleRatio * 100).toFixed(0) + " %",
  );
  if (!(stats.rms > 0.01 && stats.rms < 0.25)) throw new Error("niveau de la musique incorrect : " + stats.rms);
  if (!(stats.peak < 0.95)) throw new Error("la musique sature : crête " + stats.peak);
  if (!(stats.audibleRatio > 0.95)) throw new Error("la musique a trop de silences : " + stats.audibleRatio);
  ok("musique de menu : rendu hors ligne audible (niveau correct, sans saturation, sans trous)");
  await host.click(sel("music-toggle"));
  await host.waitForFunction(() => window.__menuMusic.state().playing === false);
  await host.click(sel("music-toggle"));
  await host.waitForFunction(() => window.__menuMusic.state().playing === true);
  ok("musique de menu : se coupe et se relance avec le bouton du menu");

  // Paramètres : nom par défaut, animations réduites, mémorisés dans le navigateur.
  await host.click(sel("menu-settings"));
  await host.waitForSelector(sel("setting-name") + " input");
  await host.type(sel("setting-name") + " input", "Zoé");
  await host.$eval(sel("setting-reduced") + " input", (e) => e.click());
  await host.waitForFunction(() => document.documentElement.classList.contains("reduce-motion"));
  const saved = await host.evaluate(() => JSON.parse(localStorage.getItem("flashback.settings")));
  if (saved.playerName !== "Zoé" || saved.reducedMotion !== true) throw new Error("réglages non mémorisés : " + JSON.stringify(saved));
  await host.$eval(sel("setting-reduced") + " input", (e) => e.click());
  await host.waitForFunction(() => !document.documentElement.classList.contains("reduce-motion"));
  await shot(host, "01b-settings");
  await host.click(sel("settings-back"));
  await host.waitForSelector(sel("menu-join"));
  await host.click(sel("menu-join"));
  await host.waitForSelector(sel("name-input") + " input");
  if ((await host.$eval(sel("name-input") + " input", (e) => e.value)) !== "Zoé") throw new Error("le nom par défaut n'est pas proposé");
  const [back] = await host.$$("xpath/.//a[contains(., 'Retour')]");
  await back.click();
  await host.waitForSelector(sel("menu-host"));
  ok("paramètres : nom par défaut mémorisé et proposé, animations réduites activées puis coupées");

  await host.click(sel("menu-host"));
  await host.waitForSelector(sel("room-code"));
  await sleep(1500);
  if (!(await host.evaluate(() => window.__menuMusic.state().playing))) throw new Error("la musique de menu devrait continuer dans le salon de l'écran hôte");
  ok("musique de menu : continue dans le salon de l'écran hôte");
  await painted(host, sel("room-code"), "code de la salle");
  await assertFits(host, "salon de l'écran hôte", { vertical: true });
  const code = await text(host, sel("room-code"));
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) throw new Error("code invalide: " + code);
  ok(`hôte : salle créée, code ${code}`);
  ok(`hôte : adresse affichée ${await text(host, sel("join-url"))}`);

  // Le formulaire d'entrée ne doit jamais déborder, même sur un petit téléphone en portrait.
  for (const [w, h] of [[390, 844], [360, 640], [320, 568]]) {
    const p = await newPage(`portrait-${w}`, { width: w, height: h, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await go(p, `${BASE}/join/${code}`);
    await p.waitForSelector(sel("name-input"));
    await assertFits(p, `formulaire d'entrée à ${w}px`);
    if (w === 360) await shot(p, "02b-join-portrait-360");
    await p.close();
  }
  ok("formulaire d'entrée : aucun débordement horizontal à 390, 360 et 320 px de large");

  async function join(label, name, avatar, viewport = phone) {
    const p = await newPage(label, viewport);
    await go(p, `${BASE}/join/${code}`);
    await p.waitForSelector(sel("name-input") + " input");
    await p.type(sel("name-input") + " input", name);
    await p.waitForSelector(sel(`avatar-${avatar}`) + ":not([disabled])");
    await p.click(sel(`avatar-${avatar}`));
    await p.waitForFunction(() => !document.querySelector('[data-testid="join"]').disabled);
    return p;
  }
  const ana = await join("Ana", "Ana", 0);
  await shot(ana, "02-join-form");
  await assertFits(ana, "formulaire d'entrée en paysage");
  if (await ana.$(sel("code-input"))) throw new Error("le champ code ne devrait pas s'afficher quand on arrive par un lien");
  await ana.click(sel("join"));
  await ana.waitForSelector(sel("leader-banner"));
  await painted(ana, sel("leader-banner"), "salon du chef de partie");
  ok("Ana : a rejoint par le lien (sans retaper le code) ; première arrivée, elle est chef de partie");

  // Le QR code affiché sur l'écran hôte est lu comme le ferait un téléphone, puis suivi par Ben.
  await host.waitForSelector(sel("qr"));
  await sleep(300);
  const qrEl = await host.$(sel("qr"));
  const png = PNG.sync.read(await qrEl.screenshot());
  const qrLink = jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data;
  if (!qrLink || !qrLink.endsWith(`/join/${code}`)) throw new Error(`QR code illisible ou incorrect : ${qrLink}`);
  if ((await qrEl.evaluate((e) => e.dataset.joinUrl)) !== qrLink) throw new Error("le QR code ne correspond pas au lien annoncé");
  const { urls } = await (await fetch(`${BASE}/api/network`)).json();
  if (urls.length > 0 && /localhost|127\.0\.0\.1/.test(qrLink)) throw new Error("le QR code pointe vers localhost, injoignable depuis un téléphone");
  ok(`hôte : le QR code se lit et mène à ${qrLink.replace(/\/join\/.*/, "")}/join/${code}`);

  // « Copier le lien » : le même lien que le QR code, à coller dans une conversation.
  const stubClipboard = (page) => page.evaluate(() => { navigator.clipboard.writeText = async (t) => { window.__copied = t; }; });
  await stubClipboard(host);
  await host.click(sel("copy-link"));
  await host.waitForFunction(() => document.querySelector('[data-testid="copy-link"]').innerText.includes("Lien copié"));
  if ((await host.evaluate(() => window.__copied)) !== qrLink) throw new Error("le lien copié n'est pas celui du QR code");
  await stubClipboard(ana);
  await ana.click(sel("player-copy-link"));
  const anaLink = await ana.evaluate(() => window.__copied);
  if (!anaLink?.endsWith(`/join/${code}`)) throw new Error("le lien copié depuis le téléphone est incorrect : " + anaLink);
  ok("hôte et Ana : « Copier le lien » copie le lien direct vers la salle");

  // Avatar 0 pris : Ben ne peut pas le choisir
  const ben = await newPage("Ben", phone);
  await go(ben, qrLink);
  await ben.waitForSelector(sel("avatar-0") + "[disabled]");
  if (await ben.$(sel("code-input"))) throw new Error("le champ code ne devrait pas s'afficher après un scan de QR code");
  if ((await text(ben, sel("code-chip"))).replace("Partie", "").replace("Changer", "") !== code) throw new Error("le code annoncé ne correspond pas à la salle");
  ok("Ben : arrivé par le QR code, aucun code à saisir ; l'avatar d'Ana est grisé");
  await ben.type(sel("name-input") + " input", "Ben");
  await ben.click(sel("avatar-1"));
  // Après un geste (frappe, clic), la musique pourrait démarrer : une manette reste muette dès le formulaire.
  await sleep(300);
  if (await ben.evaluate(() => window.__menuMusic?.state().playing)) throw new Error("la manette ne devrait pas jouer la musique de menu sur le formulaire pour rejoindre");
  await ben.click(sel("join"));
  await ben.waitForFunction(() => document.body.innerText.includes("En attente du lancement"));
  await painted(ben, sel("wait"), "salon de Ben");
  ok("Ben : a rejoint");

  await host.waitForFunction(() => document.body.innerText.includes("Joueurs (2)"));
  // Le chef de partie (Ana) règle les catégories et lance depuis son téléphone ; Ben n'a pas ces commandes.
  if (await ben.$(sel("leader-start"))) throw new Error("Ben ne devrait pas voir les commandes du chef");
  await ana.click(sel("leader-category-fr"));
  await host.waitForFunction(() => document.querySelector('[data-testid="lobby-categories"]')?.innerText.includes("Français"));
  // Objectif : 10 cartes par défaut, Ana le passe à 5 ; l'écran hôte et Ben suivent.
  if ((await ana.$eval(sel("leader-goal-10"), (e) => e.getAttribute("aria-checked"))) !== "true") throw new Error("l'objectif par défaut devrait être 10 cartes");
  await ana.click(sel("leader-goal-5"));
  await host.waitForFunction(() => document.querySelector('[data-testid="info-goal"]')?.innerText.includes("5 cartes"));
  await ben.waitForFunction(() => document.querySelector('[data-testid="goal-info"]')?.innerText.includes("5 cartes"));
  await painted(ana, sel("leader-goal-5"), "objectif du chef");
  await shot(ana, "02c-ana-leader-lobby");
  ok("Ana (chef) : règle l'objectif à 5 cartes ; l'écran hôte et Ben l'affichent");
  // Commentateur (bêta) : coupé par défaut ; le chef l'active, le coupe puis le réactive, l'écran hôte suit.
  // L'écran hôte n'a plus d'interrupteur : il affiche l'état (data-on) ; le téléphone du chef garde les interrupteurs.
  const hostOn = (id) => host.$eval(sel(id), (e) => e.getAttribute("data-on") === "true");
  const commentatorOn = (page, id) => page.$eval(sel(id), (e) => e.getAttribute("aria-checked") === "true");
  if ((await hostOn("info-commentator")) || (await commentatorOn(ana, "leader-commentator"))) throw new Error("le commentateur devrait être coupé par défaut");
  if (!(await text(ana, sel("leader-commentator"))).includes("Bêta")) throw new Error("l'interrupteur du commentateur devrait porter « Bêta »");
  for (const want of ["true", "false", "true"]) {
    await ana.click(sel("leader-commentator"));
    await host.waitForFunction((w) => document.querySelector('[data-testid="info-commentator"]').getAttribute("data-on") === w, {}, want);
  }
  const voiceFile = await fetch(BASE + "/commentator/start-1.m4a");
  if (voiceFile.status !== 200 || !/audio/.test(voiceFile.headers.get("content-type") ?? "")) throw new Error(`voix du commentateur non servie : ${voiceFile.status} ${voiceFile.headers.get("content-type")}`);
  ok("commentateur : marqué « Bêta », coupé par défaut, activé, coupé puis réactivé par le chef ; l'écran hôte suit");
  // Suite automatique : activée par défaut. Le chef la coupe pour la suite du test (les vérifications
  // de la révélation prennent plus de 5 s) ; l'écran hôte la réactivera pendant le tour de Ben.
  if (!(await hostOn("info-auto-advance")) || !(await commentatorOn(ana, "leader-auto-advance"))) throw new Error("la suite automatique devrait être activée par défaut");
  await ana.click(sel("leader-auto-advance"));
  await host.waitForFunction(() => document.querySelector('[data-testid="info-auto-advance"]').getAttribute("data-on") === "false");
  ok("suite automatique : activée par défaut, coupée par le chef ; l'écran hôte suit");
  await shot(host, "03-host-lobby");
  await ana.waitForFunction(() => !document.querySelector('[data-testid="leader-start"]').disabled);
  if (await ana.evaluate(() => window.__menuMusic?.state().playing)) throw new Error("la manette ne devrait pas jouer la musique de menu dans le salon");
  await ana.click(sel("leader-start"));
  ok("Ana (chef) : choisit la catégorie et lance la partie depuis son téléphone");
  await host.waitForFunction(() => window.__menuMusic.state().playing === false);
  ok("musique de menu : muette sur la manette dans le salon, coupée sur l'écran hôte au lancement de la partie");

  await ana.waitForSelector(sel("play-extract"));
  await painted(ana, sel("play-extract"), "tour d'Ana");
  await shot(ana, "04-ana-turn");
  await host.waitForFunction(() => document.body.innerText.includes("lance l'extrait"));
  await host.waitForFunction(() => window.__plays.some((u) => u.includes("/commentator/start-")));
  if (await host.$(sel("voice-line"))) throw new Error("le commentateur ne devrait rien afficher");
  await shot(host, "05-host-waiting");
  ok(`commentateur : annonce le lancement à voix haute, sans rien afficher (${(await host.evaluate(() => window.__voice.src.split("/").at(-1)))})`);
  ok("Ana : c'est son tour ; l'hôte l'attend");
  for (const [label, page] of [["hôte", host], ["Ana", ana]]) {
    await page.waitForFunction(() => window.__wakeHeld === 1, { timeout: 3000 }).catch(async () => { throw new Error(`${label} : l'écran devrait être gardé allumé pendant la partie (${await page.evaluate(() => window.__wakeHeld)} verrou)`); });
  }
  // Ben est arrivé par le QR code, en http sur l'adresse du réseau local : pas un contexte sécurisé,
  // le navigateur n'y offre pas le verrou et le jeu ne le demande pas.
  if ((await ben.evaluate(() => window.__wakeHeld)) !== 0) throw new Error("Ben : aucun verrou ne devrait être demandé en http hors localhost");
  ok("écran hôte et Ana (localhost) : mise en veille empêchée pendant la partie, un verrou chacun ; Ben (http sur le réseau local) : rien demandé");

  // Ben ne voit pas le bouton d'écoute
  if (await ben.$(sel("play-extract"))) throw new Error("Ben ne devrait pas pouvoir écouter");
  ok("Ben : pas de bouton d'écoute hors de son tour");

  // L'écran et le téléphone de Ben montrent tous deux la frise d'Ana, le joueur en cours.
  const anaStart = await titles(host);
  const benStart = await titles(ben);
  if (anaStart.length === 0 || benStart.length === 0) throw new Error("frise introuvable");
  if (JSON.stringify(benStart) !== JSON.stringify(anaStart)) throw new Error(`Ben devrait voir la frise d'Ana : ${benStart} / ${anaStart}`);
  const benText = await ben.evaluate(() => document.body.innerText);
  if (!benText.includes("Tour de Ana") || !benText.includes("pas encore lancé")) throw new Error("écran groove de Ben incorrect : " + benText);
  if (!(await ben.$eval(sel("groove-place"), (e) => e.disabled))) throw new Error("Ben ne devrait pas pouvoir placer avant l'écoute");
  if (await ben.$(".slot")) throw new Error("emplacements cliquables avant l'écoute");
  ok("Ben : voit la frise d'Ana pendant son tour ; placement groove fermé avant l'écoute");

  // Petit téléphone en paysage (barre du navigateur comprise) : tout doit tenir, boutons compris.
  await ana.setViewport({ width: 740, height: 300, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await sleep(300);
  const boxes = await ana.evaluate(() =>
    ["play-extract", "place"].map((id) => {
      const r = document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
      return { id, top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    }),
  );
  for (const b of boxes) {
    if (b.top < 0 || b.bottom > 300 || b.left < 0 || b.right > 740) throw new Error(`bouton ${b.id} hors de l'écran (740x300) : ${JSON.stringify(b)}`);
  }
  await assertFits(ana, "tour du joueur à 740x300", { vertical: true });
  await shot(ana, "04b-ana-turn-740x300");
  ok("Ana : à 740x300, « Écouter » et « Placer ici » sont visibles, sans défilement");
  await ana.setViewport(phone);

  if (!(await host.evaluate(() => document.querySelector('[data-testid="turn-status"]').textContent.includes("lance l'extrait")))) throw new Error("l'hôte devrait attendre l'écoute");
  await ana.click(sel("play-extract"));
  await host.waitForFunction(() => window.__plays.some((u) => u.includes("itunes.apple.com/")));
  const played = await host.evaluate(() => window.__plays.filter((u) => u.includes("itunes.apple.com/")).at(-1));
  ok(`hôte : joue l'extrait chez Apple ${played.split("/").at(-1)}`);
  const audioRes = await fetch(played);
  if (audioRes.status !== 200) throw new Error("extrait introuvable " + audioRes.status);
  ok("l'extrait répond chez Apple (200)");

  // Une seule écoute par tour : le bouton se désactive et le son n'est joué qu'une fois.
  await ana.waitForFunction(() => document.querySelector('[data-testid="play-extract"]').disabled);
  await ana.click(sel("play-extract")).catch(() => {});
  await sleep(300);
  const playsCount = await host.evaluate(() => window.__plays.filter((u) => u.includes("itunes.apple.com/")).length);
  if (playsCount !== 1) throw new Error(`l'extrait a été joué ${playsCount} fois`);
  ok("Ana : « Écouter » est désactivé après l'écoute, l'extrait n'est joué qu'une fois");

  // Groove : Ben place le titre dans la frise d'Ana avant elle.
  await ben.waitForSelector(".slot");
  await ben.setViewport({ width: 740, height: 300, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await sleep(300);
  await assertFits(ben, "placement groove à 740x300", { vertical: true });
  const gb = await ben.$eval(sel("groove-place"), (e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
  if (gb.top < 0 || gb.bottom > 300) throw new Error("bouton groove hors de l'écran à 740x300 : " + JSON.stringify(gb));
  await ben.click(".slot");
  await ben.waitForFunction(() => !document.querySelector('[data-testid="groove-place"]').disabled);
  await shot(ben, "05b-ben-groove-740x300");
  await ben.setViewport(phone);
  await ben.click(sel("groove-place"));
  await ben.waitForSelector(sel("groove-done"));
  if (await ben.$(".slot")) throw new Error("Ben ne devrait plus pouvoir placer après son placement groove");
  await host.waitForSelector(sel("guessed"));
  await host.waitForFunction(() => document.querySelector('[data-testid="groove-hint"]').textContent.includes("1/1 ont placé"));
  await ana.waitForSelector(sel("groove-pressure"));
  await shot(host, "05c-host-groove-placed");
  ok("Ben : place le titre dans la frise d'Ana (groove) ; l'écran et Ana le voient, sans la position");

  // Pendant l'extrait, puis à la fin de la musique : l'écran hôte suit.
  await host.evaluate(() => window.__lastAudio.dispatchEvent(new Event("playing")));
  await host.waitForFunction(() => document.querySelector('[data-testid="turn-status"]').textContent.includes("Écoute"));
  await host.waitForFunction(() => /^\d+:\d\d$/.test(document.querySelector('[data-testid="extract-clock"]')?.textContent.trim() ?? ""));
  await painted(host, sel("extract-ring"), "anneau de l'extrait");
  await shot(host, "05d-host-extract-clock");
  ok("hôte : pendant l'extrait, un anneau autour du disque et le temps restant");
  // Les téléphones suivent l'extrait de l'écran hôte (relayé par le serveur) : chrono qui décompte.
  const phoneClock = (page) => page.waitForFunction(() => /^\d+$/.test(document.querySelector('[data-testid="extract-clock"]')?.textContent.trim() ?? ""), { timeout: 5000 });
  await phoneClock(ana);
  await phoneClock(ben);
  const t0 = Number(await text(ana, sel("extract-clock")));
  await sleep(2100);
  const t1 = Number(await text(ana, sel("extract-clock")));
  if (!(t1 < t0)) throw new Error(`le chrono d'Ana ne décompte pas : ${t0} puis ${t1}`);
  await shot(ana, "05e-ana-extract-clock");
  await shot(ben, "05f-ben-groove-clock");
  ok(`téléphones : le chrono de l'extrait décompte chez Ana (${t0} → ${t1}) et chez Ben (groove)`);
  await host.evaluate(() => window.__lastAudio.dispatchEvent(new Event("ended")));
  await host.waitForFunction(() => document.querySelector('[data-testid="turn-status"]').textContent.includes("place le titre dans sa frise"));
  ok("hôte : à la fin de l'extrait, l'écran indique que le joueur doit placer son titre");

  // Ana place en position 0
  await ana.click(sel("place") + "[disabled]").catch(() => {});
  await ana.click(".slot");
  await ana.waitForFunction(() => !document.querySelector('[data-testid="place"]').disabled);
  await shot(ana, "06-ana-slot");
  await ana.click(sel("place"));
  await host.waitForSelector(sel("advance"));
  // Le commentateur réagit au placement ; pendant qu'il parle, l'extrait baisse.
  await host.waitForFunction(() => window.__plays.some((u) => /\/commentator\/(correct|close|stolen|far|wrong)-/.test(u)));
  const duck = await host.evaluate(() => ({ speaking: !window.__voice.paused && !window.__voice.ended, volume: window.__lastAudio.volume }));
  if (!duck.speaking) throw new Error("le commentateur devrait encore parler au début de la révélation");
  if (duck.volume > 0.5) throw new Error("l'extrait devrait baisser pendant que le commentateur parle : volume " + duck.volume);
  const revealLine = await host.evaluate(() => window.__plays.filter((u) => u.includes("/commentator/")).at(-1).split("/").at(-1));
  ok(`commentateur : réagit au placement (${revealLine})` + `, extrait baissé à ${duck.volume.toFixed(2)}`);
  // Le résultat reste affiché au moins 3 s : « Continuer » est grisé sur l'écran et chez le chef.
  if (!(await host.$eval(sel("advance"), (b) => b.disabled))) throw new Error("« Continuer » devrait être grisé au début de la révélation");
  await ana.waitForSelector(sel("leader-advance") + "[disabled]");
  ok("révélation : « Continuer » grisé au début, sur l'écran et chez le chef");
  await painted(host, sel("verdict"), "révélation de l'hôte");
  // Pochettes lues chez Apple : chaque image de la frise doit s'être chargée.
  await host.waitForFunction(() => [...document.querySelectorAll("img")].filter((i) => i.src.includes("mzstatic.com")).every((i) => i.complete && i.naturalWidth > 0), { timeout: 10_000 });
  const covers = await host.$$eval("img", (imgs) => imgs.filter((i) => i.src.includes("mzstatic.com") && i.naturalWidth > 0).length);
  if (covers === 0) throw new Error("aucune pochette Apple affichée à la révélation");
  ok(`hôte : ${covers} pochettes chargées chez Apple`);
  await shot(host, "07-host-reveal");
  const revealText = await host.evaluate(() => document.body.innerText);
  if (!/a trouvé|n'a pas trouvé/.test(revealText)) throw new Error("pas de résultat");
  const anaOk = revealText.includes("Ana a trouvé");
  const placedTone = await host.$eval(sel("placed-card"), (e) => (e.classList.contains("tone-ok") ? "ok" : e.classList.contains("tone-ko") ? "ko" : "?"));
  if (placedTone !== (anaOk ? "ok" : "ko")) throw new Error(`la carte posée devrait être ${anaOk ? "verte" : "rouge"} (${placedTone})`);
  // Ana et Ben ont choisi le même emplacement (le premier) : même verdict. Pas d'avatar sur la frise, juste qui a eu bon.
  if (await host.$(".track .avatar")) throw new Error("la frise ne devrait pas porter d'avatars groove");
  const hostGroove = await text(host, sel("groove-result"));
  if (hostGroove !== (anaOk ? "Benaaussitrouvé" : "Personnen'atrouvé")) throw new Error("ligne groove incorrecte sur l'écran : " + hostGroove);
  const verdict = await text(host, sel("verdict"));
  if (verdict !== (anaOk ? "Anaatrouvé!" : "Anan'apastrouvé…")) throw new Error("verdict incorrect sur l'écran : " + verdict);
  // Carte ratée : les emplacements justes sont marqués en vert ; carte juste : aucun.
  const solutions = (await host.$$(sel("solution"))).length;
  if (anaOk ? solutions !== 0 : solutions < 1) throw new Error(`bonnes réponses affichées : ${solutions} (Ana ${anaOk ? "a trouvé" : "a raté"})`);
  ok("hôte : révélation affichée (" + (anaOk ? "bien joué" : "raté") + ") ; carte d'Ana " + (anaOk ? "en vert" : "en rouge, bonne réponse en vert") + " dans sa frise, « " + (anaOk ? "Ana a trouvé ! » puis « Ben a aussi trouvé" : "Ana n'a pas trouvé… » puis « Personne n'a trouvé") + " »");
  await ben.waitForFunction(() => document.body.innerText.includes("En attente de la suite"));
  await ben.setViewport({ width: 740, height: 300, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await sleep(300);
  await assertFits(ben, "révélation à 740x300", { vertical: true });
  await shot(ben, "08-ben-reveal");
  const benReveal = await titles(ben);
  if (!benReveal.includes(anaStart[0])) throw new Error("la révélation de Ben devrait montrer la frise d'Ana");
  if (!(await ben.$(sel("placed-card")))) throw new Error("la carte jouée par Ana n'est pas dans la frise de Ben");
  // Ben a choisi le même emplacement qu'Ana : même verdict. Son téléphone ne parle que de lui.
  const benGroove = await text(ben, sel("groove-result"));
  if (benGroove !== (anaOk ? "Toiaussi!" : "Toinonplus…")) throw new Error("résultat groove de Ben incorrect : " + benGroove);
  ok("Ben : la révélation tient à 740x300, montre la frise d'Ana et « " + (anaOk ? "Toi aussi !" : "Toi non plus…") + " »");
  // Chaque téléphone se borde de vert ou de rouge selon son propre résultat (placement d'Ana, groove de Ben).
  const tone = anaOk ? "ok" : "ko";
  for (const [name, page] of [["Ana", ana], ["Ben", ben]]) {
    const got = await page.$eval(sel("personal-result"), (e) => e.dataset.result);
    if (got !== tone) throw new Error(`liseré de ${name} : ${got} au lieu de ${tone}`);
  }
  if (await host.$(sel("personal-result"))) throw new Error("l'écran hôte ne devrait pas avoir de liseré personnel");
  ok(`révélation : téléphones d'Ana et Ben bordés de ${anaOk ? "vert" : "rouge"}, pas l'écran hôte`);
  await ben.setViewport(phone);

  await ana.waitForSelector(sel("leader-advance") + ":not([disabled])", { timeout: 6000 });
  if (await host.$eval(sel("advance"), (b) => b.disabled)) throw new Error("« Continuer » est encore grisé sur l'écran après le délai");
  // Passage au joueur suivant : l'extrait d'Ana doit s'éteindre en une seconde environ, pas d'un coup.
  // On relance l'élément s'il s'est arrêté entre-temps, et on note l'instant où il est mis en pause.
  const fadeReady = await host.evaluate(async () => {
    const el = window.__lastAudio;
    window.__pausedAt = undefined;
    const pause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.pause = function () { if (window.__pausedAt === undefined) window.__pausedAt = performance.now(); return pause.call(this); };
    if (el.paused) await el.play().catch(() => {});
    window.__volumeBefore = el.volume;
    window.__advanceAt = performance.now();
    return !el.paused;
  });
  // Double clic sur « Continuer » depuis le téléphone du chef : le second message doit être ignoré.
  // Deux clics dans la même tâche JS : le second part avant que l'écran ait changé (déterministe).
  await ana.evaluate((q) => {
    const b = document.querySelector(q);
    b.click();
    b.click();
  }, sel("leader-advance"));
  await ben.waitForSelector(sel("play-extract"));
  await painted(ben, sel("play-extract"), "tour de Ben");
  if (fadeReady) {
    await host.waitForFunction(() => window.__pausedAt !== undefined, { timeout: 4000 });
    const fade = await host.evaluate(() => ({ ms: window.__pausedAt - window.__advanceAt, volume: window.__lastAudio.volume, before: window.__volumeBefore }));
    if (fade.ms < 800 || fade.ms > 2000) throw new Error(`l'extrait s'est arrêté après ${Math.round(fade.ms)} ms au lieu d'environ 1 s`);
    if (Math.abs(fade.volume - fade.before) > 0.01) throw new Error("le volume n'est pas revenu au réglage après le fondu");
    ok(`hôte : au joueur suivant, l'extrait s'éteint en fondu (arrêt après ${Math.round(fade.ms)} ms, volume rétabli)`);
  } else {
    ok("hôte : fondu non vérifié (l'extrait ne peut pas être relancé dans ce navigateur)");
  }
  await new Promise((r) => setTimeout(r, 400));
  if (await host.$(sel("advance"))) throw new Error("le double clic a fait avancer deux fois");
  if ((await ben.$(sel("leader-advance"))) !== null) throw new Error("Ben ne devrait pas pouvoir faire avancer la partie");
  if (await host.evaluate(() => document.body.innerText.includes("Rien à faire avancer"))) {
    throw new Error("le message en double a produit une erreur au lieu d'être ignoré");
  }
  ok("Ana (chef) : « Continuer » depuis son téléphone ; un double clic est ignoré sans erreur ; c'est le tour de Ben");
  await ben.click(sel("play-extract"));
  await ben.click(".slot");
  await ben.click(sel("place"));
  // Révélation de Ben : l'écran hôte réactive la suite automatique, personne ne touche « Continuer ».
  await host.waitForSelector(sel("auto-advance-live"));
  if ((await text(host, sel("advance"))) !== "Continuer") throw new Error("pas de décompte attendu, la suite automatique est coupée");
  await host.click(sel("auto-advance-live"));
  await host.waitForFunction((q) => /Continuer · [1-5] s/.test(document.querySelector(q).innerText), {}, sel("advance"));
  await ana.waitForFunction((q) => /Continuer · [1-5] s/.test(document.querySelector(q)?.innerText ?? ""), {}, sel("leader-advance"));
  await shot(host, "08b-host-reveal-auto");
  const autoFrom = Date.now();
  await host.waitForFunction(() => document.body.innerText.includes("Frises après le tour 1"), { timeout: 8000 });
  const autoMs = Date.now() - autoFrom;
  if (autoMs > 6000) throw new Error(`suite automatique après ${autoMs} ms au lieu de 5 s au plus`);
  ok(`suite automatique : réactivée depuis l'écran pendant la révélation, décompte sur l'écran et chez le chef, récapitulatif atteint seul (${(autoMs / 1000).toFixed(1)} s)`);
  // Récapitulatif : délai selon le nombre de joueurs (2 joueurs : 10 s), affiché aussi chez Ben ; puis
  // on coupe, le récapitulatif reste affiché.
  await host.waitForFunction((q) => /Tour suivant · ([6-9]|10) s/.test(document.querySelector(q).innerText), {}, sel("advance"));
  await ben.waitForFunction(() => /Suite dans ([6-9]|10) s/.test(document.querySelector('[data-testid="recap-wait"]')?.innerText ?? ""));
  await shot(host, "09-host-recap");
  await host.click(sel("auto-advance-live"));
  await host.waitForFunction((q) => document.querySelector(q).innerText.trim() === "Tour suivant", {}, sel("advance"));
  await ben.waitForFunction(() => document.querySelector('[data-testid="recap-wait"]')?.innerText.includes("En attente de la suite"));
  ok("suite automatique : au récapitulatif, décompte selon le nombre de joueurs (écran et Ben), coupée depuis l'écran");
  // Le récapitulatif tient dans l'écran, « Tour suivant » compris : la page ne défile jamais. Quand les
  // frises ne tiennent pas (beaucoup de joueurs, ici un écran bas), elles défilent toutes seules.
  const recapFits = (page) =>
    page.evaluate(() => {
      const b = document.querySelector('[data-testid="advance"]').getBoundingClientRect();
      return document.documentElement.scrollHeight <= innerHeight + 1 && b.bottom <= innerHeight && b.top >= 0;
    });
  if (!(await recapFits(host))) throw new Error("le récapitulatif de l'écran hôte dépasse de l'écran");
  await host.setViewport({ width: 1280, height: 420 });
  await sleep(300);
  if (!(await recapFits(host))) throw new Error("le récapitulatif dépasse d'un écran bas au lieu de défiler dans son panneau");
  const rowsBox = await host.$eval(sel("recap-rows"), (e) => ({ overflow: e.scrollHeight - e.clientHeight, top: e.scrollTop }));
  if (rowsBox.overflow <= 0) throw new Error("les frises devraient dépasser à 1280x420");
  await host.waitForFunction(() => document.querySelector('[data-testid="recap-rows"]').scrollTop > 20, { timeout: 8000 });
  await host.waitForFunction(
    (max) => document.querySelector('[data-testid="recap-rows"]').scrollTop >= max - 1,
    { timeout: 15000 },
    rowsBox.overflow,
  );
  await shot(host, "09c-host-recap-autoscroll");
  await host.setViewport({ width: 1280, height: 720 });
  ok(`hôte : récapitulatif tenu dans l'écran ; sur un écran bas, les frises défilent toutes seules (${rowsBox.overflow} px)`);
  await ana.waitForFunction(() => document.body.innerText.includes("Ta frise après le tour 1"));
  await assertFits(ana, "récapitulatif du téléphone", { vertical: true });
  await shot(ana, "09b-ana-recap");
  // Les noms des lignes, pas tout le texte : un artiste peut contenir « Ben » (Amel Bent).
  const recapNames = await ana.$$eval(".recap .name", (els) => els.map((e) => e.textContent.trim()));
  if (JSON.stringify(recapNames) !== '["Ana"]') throw new Error("le récapitulatif du téléphone d'Ana montre d'autres frises : " + recapNames);
  const recapText = await host.evaluate(() => document.body.innerText);
  if (!recapText.includes(`${anaOk ? 1 : 0} groove`)) throw new Error("le récapitulatif n'affiche pas les points groove de Ben");
  ok("Ana : le récapitulatif de son téléphone montre sa frise seulement ; l'écran affiche les points groove");

  // Portrait : l'overlay doit bloquer la manette
  await ana.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await ana.waitForFunction(() => document.body.innerText.includes("Tourne ton téléphone"));
  await shot(ana, "10-ana-portrait");
  ok("Ana : en portrait, l'écran « Tourne ton téléphone » s'affiche");
  await ana.setViewport(phone);
  await ana.waitForFunction(() => !document.body.innerText.includes("Tourne ton téléphone"));
  ok("Ana : l'overlay disparaît en paysage");

  // Rechargement de la manette : retour dans la partie avec le jeton
  await ana.reload();
  await ana.waitForFunction(() => !document.body.innerText.includes("Rejoindre une partie") && document.body.innerText.length > 20);
  const afterReload = await ana.evaluate(() => document.body.innerText);
  ok("Ana : après rechargement, " + (afterReload.includes("Rejoindre une partie") ? "ÉCHEC reprise" : "reprise de la partie"));
  if (afterReload.includes("Rejoindre une partie")) throw new Error("reprise impossible");
  await shot(ana, "11-ana-after-reload");

  // Le chef se déconnecte : Ben (premier joueur connecté) prend la relève et peut faire avancer la partie.
  await ana.close();
  await ben.waitForSelector(sel("leader-advance"));
  await shot(ben, "12-ben-new-leader");
  await ben.click(sel("leader-advance"));
  await host.waitForFunction(() => document.querySelector('[data-testid="turn-status"]'));
  ok("Ana déconnectée : Ben devient chef de partie et lance le tour suivant depuis son téléphone");

  // Quitter en pleine partie : bouton toujours visible, confirmation, puis la partie continue sans lui
  // (ici il ne reste qu'Ana, la partie s'arrête).
  await ben.waitForSelector(sel("leave-game"));
  await shot(ben, "13-ben-watch-leave-button");
  await ben.click(sel("leave-game"));
  await ben.waitForSelector(sel("leave-confirm-ok"));
  await shot(ben, "14-ben-leave-confirm");
  await ben.click(sel("leave-confirm-ok"));
  await ben.waitForSelector(sel("menu-host"));
  await host.waitForSelector(sel("replay"));
  if ((await host.evaluate(() => document.body.innerText)).includes("Ben")) throw new Error("Ben est encore affiché sur l'écran hôte");
  await shot(host, "15-host-finished-after-leave");
  ok("Ben quitte en pleine partie après confirmation : retour à l'accueil, la partie se termine sans lui");

  // Rejouer : retour au salon de la même salle, avec les joueurs restants (Ana, déconnectée) et les
  // mêmes réglages ; Ben, parti, n'y est plus.
  await host.click(sel("replay"));
  await host.waitForSelector(sel("start"));
  await painted(host, sel("room-code"), "salon après « Rejouer »");
  if ((await text(host, sel("room-code"))) !== code) throw new Error("« Rejouer » devrait garder le code de la salle");
  const replayText = await host.evaluate(() => document.body.innerText);
  if (!replayText.includes("Joueurs (1)") || !replayText.includes("Ana") || replayText.includes("Ben")) throw new Error("le salon après « Rejouer » devrait contenir Ana seule");
  if (!(await text(host, sel("info-goal"))).includes("5cartes")) throw new Error("l'objectif de 5 cartes devrait être gardé");
  await shot(host, "15b-host-replay-lobby");
  ok("hôte : « Rejouer avec les mêmes joueurs » ramène au salon de la même salle, réglages gardés, sans Ben");

  // Fin de partie par l'hôte depuis le salon : confirmation, puisqu'il reste un joueur.
  await host.click(sel("host-leave"));
  await host.waitForSelector(sel("host-leave-confirm-ok"));
  await sleep(300);
  await host.click(sel("host-leave-confirm-ok"));
  await host.waitForSelector(sel("menu-host"));
  ok("hôte : quitter le salon (après confirmation) ramène à l'accueil");

  // --- Solo ---------------------------------------------------------------------------------------
  // L'année du titre en cours n'est jamais envoyée : le test la retrouve dans le catalogue à partir
  // de l'adresse de l'extrait que l'appareil vient de jouer.
  const yearOf = new Map(JSON.parse(readFileSync(ROOT + "server/data/catalog.json", "utf8")).map((t) => [t.previewUrl, t.year]));
  /** Écoute le titre puis le place, juste ou faux (si une position fausse existe). Renvoie le verdict. */
  async function soloPlace(page, { wrong = false, clockShot } = {}) {
    await painted(page, sel("play-extract"), "tour solo");
    const before = await page.evaluate(() => window.__plays.length);
    await page.click(sel("play-extract"));
    await page.waitForFunction((n) => window.__plays.length > n, { timeout: 3000 }, before);
    if (clockShot) {
      // Le compte à rebours s'affiche dans le bouton dès que l'extrait joue sur l'appareil.
      await page.waitForFunction(() => /^\d+$/.test(document.querySelector('[data-testid="extract-clock"]')?.textContent.trim() ?? ""), { timeout: 8000 });
      await shot(page, clockShot);
    }
    const url = await page.evaluate(() => window.__plays.at(-1));
    const year = yearOf.get(url);
    if (year === undefined) throw new Error("solo : l'appareil n'a pas joué un extrait du catalogue : " + url);
    const years = await page.$$eval(".track-card .year", (els) => els.map((e) => Number(e.textContent)));
    const all = [...Array(years.length + 1).keys()];
    const good = all.filter((i) => (i === 0 || years[i - 1] <= year) && (i === years.length || year <= years[i]));
    const bad = all.filter((i) => !good.includes(i));
    const pos = wrong && bad.length ? bad[0] : good[0];
    await (await page.$$(".slot"))[pos].click();
    await page.click(sel("place"));
    await painted(page, sel("solo-advance"), "révélation solo");
    const glow = await page.$eval(sel("personal-result"), (e) => e.dataset.result);
    if (glow !== (good.includes(pos) ? "ok" : "ko")) throw new Error("solo : liseré " + glow + " pour un placement " + (good.includes(pos) ? "juste" : "faux"));
    return good.includes(pos);
  }
  /** Après la révélation : titre suivant ou fin de partie. Renvoie vrai si la partie est finie. */
  async function soloNext(page) {
    await page.click(sel("solo-advance"));
    await page.waitForFunction(() => document.querySelector('[data-testid="play-extract"]') || document.querySelector('[data-testid="solo-end-title"]'));
    await sleep(500);
    return !!(await page.$(sel("solo-end-title")));
  }

  const solo = await newPage("solo", { width: 1280, height: 720 });
  await go(solo, BASE);
  await painted(solo, sel("news"), "nouveautés (solo)");
  await solo.click(sel("news-close"));
  await solo.waitForFunction(() => !document.querySelector('[data-testid="news"]'));
  await solo.waitForSelector(sel("menu-solo"));
  await solo.click(sel("menu-solo"));
  // Menu solo : trois choses distinctes. À gauche la partie libre puis, dessous, la campagne ; à droite les scores.
  await painted(solo, sel("solo-free"), "menu solo");
  await painted(solo, sel("solo-campaign"), "entrée campagne");
  await painted(solo, sel("solo-leaderboard"), "scores");
  const soloLayout = await solo.evaluate(() => {
    const box = (id) => { const r = document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
    return { free: box("solo-free"), campaign: box("solo-campaign"), board: box("solo-leaderboard") };
  });
  if (!(soloLayout.campaign.top > soloLayout.free.bottom)) throw new Error("la campagne devrait être sous la partie libre : " + JSON.stringify(soloLayout));
  if (!(soloLayout.board.left > soloLayout.free.right && soloLayout.board.left > soloLayout.campaign.right)) throw new Error("les scores devraient être à droite : " + JSON.stringify(soloLayout));
  if (!(await solo.$(sel("solo-leaderboard-empty")))) throw new Error("sans score, les scores devraient inviter à jouer");
  /** Partie libre et campagne : même hauteur, et ensemble exactement la hauteur des scores. */
  const equalColumns = async () => {
    // Le pointeur resté sur une boîte la soulève de 3 px au survol : on l'écarte avant de mesurer.
    await solo.mouse.move(2, 2);
    await sleep(350);
    return solo.evaluate(() => {
    const card = (id) => document.querySelector(`[data-testid="${id}"]`).closest(".s-card").getBoundingClientRect();
    const f = card("solo-free"), c = card("solo-campaign"), b = document.querySelector('[data-testid="solo-leaderboard"]').getBoundingClientRect();
    return { same: Math.abs(f.height - c.height) <= 1, aligned: Math.abs(f.top - b.top) <= 1 && Math.abs(c.bottom - b.bottom) <= 1, f: Math.round(f.height), c: Math.round(c.height), left: [Math.round(f.top), Math.round(c.bottom)], right: [Math.round(b.top), Math.round(b.bottom)] };
  });
  };
  let cols = await equalColumns();
  if (!cols.same || !cols.aligned) throw new Error("partie libre et campagne devraient avoir la même hauteur, égale à celle des scores : " + JSON.stringify(cols));
  await assertFits(solo, "menu solo à 1280x720");
  await shot(solo, "16-solo-menu");
  // La campagne a sa propre page.
  await solo.click(sel("solo-campaign"));
  await painted(solo, sel("level-premiers-pas"), "campagne");
  if (await solo.$eval(sel("level-premiers-pas"), (e) => e.disabled)) throw new Error("le premier niveau devrait être ouvert");
  if (!(await solo.$eval(sel("level-tour-du-monde"), (e) => e.disabled))) throw new Error("le deuxième niveau devrait être fermé");
  if ((await text(solo, sel("campaign-total"))) !== "0/36") throw new Error("total d'étoiles inattendu : " + (await text(solo, sel("campaign-total"))));
  await assertFits(solo, "campagne à 1280x720");
  await shot(solo, "16a-campaign");
  ok("solo : partie libre, campagne dessous, scores à droite ; la campagne a sa page et n'ouvre que son premier niveau");

  // Campagne, niveau 1 (5 cartes) : une erreur volontaire, puis sans faute. Passer en mobile
  // recharge la page : on la rouvre explicitement avant de cliquer.
  await solo.setViewport(phone);
  await go(solo, BASE + "/solo");
  await painted(solo, sel("solo-campaign"), "menu solo sur téléphone");
  await assertFits(solo, "menu solo en paysage", { vertical: true });
  await shot(solo, "16b-solo-menu-phone");
  cols = await equalColumns();
  if (!cols.same || !cols.aligned) throw new Error("menu solo en paysage : cartes de même hauteur, alignées sur les scores : " + JSON.stringify(cols));
  // Même à 740x300 (barre d'adresse comprise) : le menu solo tient sans défilement.
  await solo.setViewport({ width: 740, height: 300, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await sleep(300);
  await assertFits(solo, "menu solo à 740x300", { vertical: true });
  await shot(solo, "16c-solo-menu-740x300");
  await solo.setViewport(phone);
  await go(solo, BASE + "/solo/campagne");
  await painted(solo, sel("level-premiers-pas"), "campagne sur téléphone");
  await assertFits(solo, "campagne en paysage");
  await solo.click(sel("level-premiers-pas"));
  // Un niveau démarre tout de suite : une fiche dit d'abord lequel c'est.
  await painted(solo, sel("solo-intro-go"), "présentation du niveau 1");
  if ((await text(solo, sel("solo-intro-number"))) !== "Niveau1/12") throw new Error("numéro de niveau inattendu : " + (await text(solo, sel("solo-intro-number"))));
  if ((await text(solo, sel("solo-intro-title"))) !== "Premierspas") throw new Error("titre de niveau inattendu : " + (await text(solo, sel("solo-intro-title"))));
  await assertFits(solo, "présentation du niveau en paysage", { vertical: true });
  await shot(solo, "16b-solo-intro");
  await solo.click(sel("solo-intro-go"));
  await painted(solo, sel("play-extract"), "niveau 1");
  if ((await text(solo, sel("solo-level-name"))) !== "Niv.1·Premierspas") throw new Error("nom du niveau absent du tour : " + (await text(solo, sel("solo-level-name"))));
  ok("solo : le niveau se présente avant le premier titre, puis son nom reste affiché");
  if ((await solo.evaluate(() => window.__wakeHeld)) !== 1) throw new Error("solo : l'écran devrait être gardé allumé pendant le niveau");
  if ((await text(solo, sel("solo-progress"))) !== "1/5cartes") throw new Error("progression inattendue : " + (await text(solo, sel("solo-progress"))));
  await shot(solo, "17-solo-turn");
  const firstOk = await soloPlace(solo, { wrong: true, clockShot: "17c-solo-extract-clock" });
  await shot(solo, "18-solo-reveal");
  const hearts = await solo.$$eval(`${sel("lives")} .full`, (els) => els.length);
  if (hearts !== (firstOk ? 3 : 2)) throw new Error(`vies après le premier titre : ${hearts}`);
  ok(`solo : l'appareil joue lui-même l'extrait, avec le temps restant dans le bouton ; ${firstOk ? "titre juste (années égales)" : "une erreur coûte une vie"}`);

  // Rechargement en pleine partie : on retrouve la révélation.
  await solo.reload();
  // L'adresse rechargée n'a pas ?nosplash : l'écran de démarrage passe d'abord par-dessus.
  await solo.waitForFunction(() => !document.querySelector('[data-testid="splash"]'), { timeout: 8000 });
  await painted(solo, sel("solo-advance"), "révélation après rechargement");
  ok("solo : un rechargement reprend la partie en cours");

  let finished = await soloNext(solo);
  let turns = 1;
  for (; !finished && turns < 12; turns++) {
    if (turns === 1) {
      await solo.setViewport({ width: 740, height: 300, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      await sleep(300);
      await assertFits(solo, "tour solo à 740x300", { vertical: true });
      await shot(solo, "17b-solo-turn-740x300");
      await solo.setViewport(phone);
    }
    await soloPlace(solo);
    finished = await soloNext(solo);
  }
  if (!finished) throw new Error("le niveau 1 aurait dû se terminer");
  const endTitle = await solo.$eval(sel("solo-end-title"), (e) => e.textContent.trim());
  const stars = await solo.$eval(sel("stars"), (e) => Number(e.dataset.stars));
  if (endTitle !== "Niveau réussi !" || stars !== (firstOk ? 3 : 2)) throw new Error(`fin de niveau inattendue : ${endTitle}, ${stars} étoiles`);
  await painted(solo, sel("solo-next"), "bouton Niveau suivant");
  await assertFits(solo, "fin de niveau en paysage", { vertical: true });
  await shot(solo, "19-solo-level-won");
  ok(`solo : niveau 1 réussi avec ${stars} étoiles`);
  await solo.waitForFunction(() => window.__wakeHeld === 0, { timeout: 3000 }).catch(() => { throw new Error("solo : le verrou de mise en veille devrait être lâché en fin de niveau"); });
  ok("solo : écran gardé allumé pendant le niveau (repris après le rechargement), relâché à la fin");

  // « Niveau suivant » lance le niveau 2 : sa fiche le présente. On l'abandonne pour revenir au menu.
  await solo.click(sel("solo-next"));
  await painted(solo, sel("solo-intro-go"), "présentation du niveau 2");
  if ((await text(solo, sel("solo-intro-title"))) !== "Tourdumonde") throw new Error("« Niveau suivant » devrait présenter le niveau 2 : " + (await text(solo, sel("solo-intro-title"))));
  ok("solo : « Niveau suivant » présente le niveau 2 (Tour du monde)");
  await solo.click(sel("solo-leave"));
  await painted(solo, sel("solo-leave-confirm-ok"), "confirmation d'abandon");
  // Le dialogue grandit en s'ouvrant : un clic trop tôt peut tomber sur le fond, ce qui l'annule.
  await sleep(300);
  await solo.click(sel("solo-leave-confirm-ok"));
  await painted(solo, sel("level-tour-du-monde"), "campagne après le niveau 1 (abandon ramène à la carte)");
  if (await solo.$eval(sel("level-tour-du-monde"), (e) => e.disabled)) throw new Error("le niveau 2 devrait être ouvert");
  if ((await text(solo, sel("campaign-total"))) !== `${stars}/36`) throw new Error("les étoiles du niveau 1 ne sont pas comptées");
  await assertFits(solo, "campagne en paysage");
  await shot(solo, "20-solo-menu-progress");
  ok("solo : le niveau 2 s'ouvre, les étoiles sont gardées");
  // Retour au menu solo par la flèche de la campagne.
  await solo.click(sel("campaign-back"));
  await painted(solo, sel("solo-free"), "menu solo depuis la campagne");

  // Partie libre : catégorie Français, un titre juste puis des erreurs volontaires.
  await solo.click(sel("solo-free"));
  await painted(solo, sel("solo-start"), "salon de la partie libre");
  const allCount = await text(solo, sel("solo-track-count"));
  await solo.click(sel("solo-category-fr"));
  await solo.waitForFunction((t) => document.querySelector('[data-testid="solo-track-count"]').textContent.replace(/\s+/g, "") !== t, {}, allCount);
  await shot(solo, "21-solo-free-lobby");
  await solo.click(sel("solo-start"));
  finished = false;
  for (turns = 0; !finished && turns < 20; turns++) {
    await soloPlace(solo, { wrong: turns > 0 });
    finished = await soloNext(solo);
  }
  if (!finished) throw new Error("la partie libre aurait dû s'arrêter à la troisième erreur");
  const freeEnd = await solo.$eval(sel("solo-end-detail"), (e) => e.textContent.replace(/\s+/g, " ").trim());
  if (!freeEnd.includes("nouveau record")) throw new Error("premier score : record attendu : " + freeEnd);
  await assertFits(solo, "fin de partie libre en paysage", { vertical: true });
  await shot(solo, "22-solo-free-end");
  ok(`solo : partie libre terminée à la troisième erreur (${freeEnd})`);
  await solo.click(sel("solo-menu"));
  await painted(solo, sel("solo-best"), "record sur le menu solo");
  await painted(solo, sel("solo-last"), "dernier score sur le menu solo");
  ok("solo : le meilleur score et le dernier score de la partie libre s'affichent sur le menu");

  // Rechargement : étoiles, meilleur score et dernier score sont gardés par le navigateur.
  await go(solo, BASE + "/solo");
  await painted(solo, sel("solo-last"), "dernier score après rechargement");
  if ((await text(solo, sel("solo-campaign-stars"))) !== `${stars}/36`) throw new Error("étoiles perdues au rechargement : " + (await text(solo, sel("solo-campaign-stars"))));
  if (!(await text(solo, sel("solo-best"))).includes("2cartes")) throw new Error("meilleur score perdu : " + (await text(solo, sel("solo-best"))));
  await shot(solo, "23-solo-menu-after-reload");
  await go(solo, BASE + "/solo/campagne");
  await painted(solo, sel("level-tour-du-monde"), "campagne après rechargement");
  if (await solo.$eval(sel("level-tour-du-monde"), (e) => e.disabled)) throw new Error("le niveau 2 s'est refermé au rechargement");
  ok("solo : après rechargement, étoiles, niveau ouvert, meilleur et dernier score sont toujours là");

  // --- Compte : création depuis l'accueil, reprise de la progression du navigateur, classement ---
  await solo.setViewport({ width: 1280, height: 720 });
  await go(solo, BASE);
  await painted(solo, sel("menu-account"), "bouton compte de l'accueil");
  const corner = await solo.evaluate(() => {
    const account = document.querySelector('[data-testid="menu-account"]').getBoundingClientRect();
    const music = document.querySelector('[data-testid="music-toggle"]').getBoundingClientRect();
    return { right: window.innerWidth - account.right, left: account.left, top: account.top, afterMusic: account.left >= music.right, sameHeight: Math.abs(account.height - music.height) <= 1 };
  });
  if (corner.right > 30 || corner.top > 40 || corner.left < 640 || !corner.afterMusic || !corner.sameHeight) throw new Error("le bouton compte devrait être tout à droite, après la musique, à la même hauteur : " + JSON.stringify(corner));
  await shot(solo, "24-home-account");
  await solo.click(sel("menu-account"));
  await painted(solo, sel("account-pseudo-input"), "formulaire de compte");
  await solo.click(sel("account-tab-register"));
  const fill = async (id, value) => {
    await solo.click(sel(id) + " input");
    await solo.$eval(sel(id) + " input", (e) => e.select());
    await solo.type(sel(id) + " input", value);
  };
  await fill("account-pseudo-input", "Putain");
  await fill("account-password-input", "motdepasse1");
  await solo.click(sel("account-submit"));
  await painted(solo, sel("account-error"), "pseudo refusé");
  if (!(await text(solo, sel("account-error"))).includes("pasaccepté")) throw new Error("message de refus inattendu : " + (await text(solo, sel("account-error"))));
  await shot(solo, "25-account-refused");
  ok("compte : un pseudo choquant est refusé avec un message");
  await fill("account-pseudo-input", "Testeur");
  await solo.click(sel("account-submit"));
  // Connecté : retour direct à l'accueil, où le bouton du compte porte le pseudo.
  await painted(solo, sel("menu-account"), "accueil après création");
  if (new URL(solo.url()).pathname !== "/") throw new Error("la création du compte devrait ramener à l'accueil : " + solo.url());
  if (!(await text(solo, sel("menu-account"))).includes("Testeur")) throw new Error("le bouton du compte devrait afficher le pseudo");
  await solo.click(sel("menu-account"));
  await painted(solo, sel("account-profile"), "profil du compte");
  if ((await text(solo, sel("account-pseudo"))) !== "Testeur") throw new Error("pseudo affiché inattendu");
  await painted(solo, sel("account-expiry"), "échéance de la connexion");
  if (!/^Connexionvalidejusqu'au\d{1,2}(er)?\D+\d{4}\.$/.test(await text(solo, sel("account-expiry")))) throw new Error("échéance inattendue : " + (await text(solo, sel("account-expiry"))));
  await painted(solo, sel("account-progress"), "progression du compte");
  if (await solo.$(sel("account-leaderboard"))) throw new Error("le classement ne devrait plus être dans le compte");
  await shot(solo, "26-account-profile");
  // La progression du navigateur (étoiles du niveau 1, record de partie libre) est dans le compte.
  const mine = await solo.evaluate(async () => {
    const { token } = JSON.parse(localStorage.getItem("flashback.account"));
    return (await fetch("/api/me", { headers: { Authorization: "Bearer " + token } })).json();
  });
  if (!(mine.progress.stars["premiers-pas"] >= 2) || !(Math.max(0, ...Object.values(mine.progress.records)) >= 2)) throw new Error("progression non reprise : " + JSON.stringify(mine));
  ok("compte : création depuis l'accueil, la campagne et le record du navigateur sont repris dans le compte");

  await go(solo, BASE + "/classement");
  // Un classement par sélection exacte : la partie libre a été jouée en « Français », le général reste vide.
  await painted(solo, sel("board-empty"), "classement général vide");
  if ((await text(solo, sel("board-title"))) !== "Général") throw new Error("le classement s'ouvre sur « Général »");
  // Grand écran : les filtres sont toujours affichés à droite des scores. Téléphone : un bouton ouvre un tiroir à droite.
  const disabled = (id) => solo.evaluate((q) => document.querySelector(q + " input").disabled, sel("board-check-" + id));
  await painted(solo, sel("board-check-fr"), "cases à cocher à droite des scores");
  if (await solo.$(sel("board-filters-open"))) throw new Error("pas de bouton « Filtres » sur grand écran : le panneau est toujours ouvert");
  const sideBySide = await solo.evaluate((a, b) => document.querySelector(a).getBoundingClientRect().right <= document.querySelector(b).getBoundingClientRect().left + 1, sel("board-empty"), sel("board-filters-panel"));
  if (!sideBySide) throw new Error("les filtres doivent être à droite des scores");
  await sleep(300);
  await shot(solo, "27a-leaderboard-filters");
  // Seule « Français » a été jouée : les catégories qui ne mènent à aucun classement sont grisées.
  if (await disabled("fr")) throw new Error("« Français » doit être cochable");
  if (!(await disabled("pop"))) throw new Error("« Pop » ne mène à aucun classement : la case doit être grisée");
  await solo.click(sel("board-check-fr"));
  await painted(solo, sel("board-rows"), "classement Français");
  if (!(await text(solo, sel("board-rows"))).includes("Testeur")) throw new Error("le joueur devrait être au classement Français");
  if (!(await disabled("pop"))) throw new Error("« Français + Pop » n'a jamais été joué : « Pop » reste grisée");
  await solo.click(sel("board-filters-clear"));
  await painted(solo, sel("board-empty"), "classement général après effacement");
  if ((await text(solo, sel("board-title"))) !== "Général") throw new Error("effacer les filtres revient au général");
  await solo.click(sel("board-check-fr"));
  await painted(solo, sel("board-rows"), "classement Français de nouveau");
  await shot(solo, "27-leaderboard");
  // Téléphone : même bouton, tiroir à droite ; le classement reste en haut. Le mode téléphone recharge la page (sélection remise à « Général »).
  const wide = solo.viewport();
  await solo.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await painted(solo, sel("board-filters-open"), "bouton des filtres sur téléphone");
  await shot(solo, "27b-leaderboard-phone");
  await solo.click(sel("board-filters-open"));
  await painted(solo, sel("board-check-fr"), "cases à cocher du tiroir");
  await sleep(400);
  await shot(solo, "27c-leaderboard-drawer");
  await solo.click(sel("board-check-fr"));
  await painted(solo, sel("board-rows"), "Français depuis le tiroir");
  if ((await text(solo, sel("board-title"))) !== "Français") throw new Error("titre après case cochée : " + (await text(solo, sel("board-title"))));
  await solo.click(sel("board-filters-clear"));
  await solo.click(sel("board-filters-done"));
  await sleep(400);
  if ((await text(solo, sel("board-title"))) !== "Général") throw new Error("effacer dans le tiroir revient au général");
  await solo.setViewport(wide);
  ok("compte : le record apparaît au classement");

  // Une partie libre connectée : le serveur inscrit le résultat au compte, sous son pseudo.
  await go(solo, BASE + "/solo");
  await painted(solo, sel("solo-free"), "menu solo connecté");
  await solo.click(sel("solo-free"));
  await painted(solo, sel("solo-start"), "salon de la partie libre");
  await solo.click(sel("solo-start"));
  await painted(solo, sel("play-extract"), "partie libre connectée");
  ok("compte : une partie libre démarre avec le compte connecté");

  // Déconnexion : l'accueil propose de nouveau de se connecter. (On oublie d'abord la partie en cours : un rechargement la reprendrait.)
  await solo.evaluate(() => localStorage.removeItem("flashback.session"));
  await go(solo, BASE + "/compte");
  await painted(solo, sel("account-logout"), "bouton de déconnexion");
  await solo.click(sel("account-logout"));
  await painted(solo, sel("account-pseudo-input"), "formulaire après déconnexion");
  ok("compte : la déconnexion ramène au formulaire");

  // Session morte côté serveur : le lancement d'une partie solo est refusé avec un avertissement, pour ne pas jouer sans que rien ne soit inscrit au compte.
  await fill("account-pseudo-input", "Testeur");
  await fill("account-password-input", "motdepasse1");
  await solo.click(sel("account-submit"));
  await painted(solo, sel("menu-account"), "accueil après reconnexion");
  await go(solo, BASE + "/solo");
  await painted(solo, sel("solo-free"), "menu solo avant expiration");
  await solo.evaluate(async () => {
    const { token } = JSON.parse(localStorage.getItem("flashback.account"));
    await fetch("/api/auth/logout", { method: "POST", headers: { Authorization: "Bearer " + token } });
  });
  await solo.click(sel("solo-free"));
  await painted(solo, sel("session-expired"), "avertissement de session expirée");
  await shot(solo, "28-session-expired");
  if (await solo.$(sel("solo-start"))) throw new Error("la partie solo ne devrait pas démarrer avec une session morte");
  if (new URL(solo.url()).pathname !== "/solo") throw new Error("on devrait rester sur le menu solo : " + solo.url());
  await solo.click(sel("session-expired-close"));
  await solo.waitForSelector(sel("session-expired"), { hidden: true });
  if (await solo.evaluate(() => localStorage.getItem("flashback.account"))) throw new Error("le jeton mort devrait être oublié");
  ok("compte : une session expirée prévient et empêche de jouer en solo pour rien");

  // Administration (lecture seule) : barrée par identifiant et mot de passe, le compte d'un joueur n'ouvre rien.
  await solo.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await go(solo, BASE + "/administration-flashback");
  await painted(solo, sel("admin-login"), "connexion de l'administration");
  if (await solo.$(sel("admin-tiles"))) throw new Error("le tableau de bord ne doit pas s'afficher sans connexion");
  await fill("admin-user", "Testeur");
  await fill("admin-password", "motdepasse1");
  await solo.click(sel("admin-submit"));
  await painted(solo, sel("admin-error"), "refus du compte d'un joueur");
  if (await solo.$(sel("admin-tiles"))) throw new Error("un compte de joueur ne doit pas ouvrir l'administration");
  await fill("admin-user", "patron");
  await fill("admin-password", "mot-de-passe-admin-e2e");
  await solo.click(sel("admin-submit"));
  await painted(solo, sel("admin-tiles"), "tableau de bord");
  await painted(solo, sel("admin-chart-days"), "graphique des parties par jour");
  await painted(solo, sel("admin-accounts"), "liste des comptes");
  if (!(await text(solo, sel("admin-accounts"))).includes("Testeur")) throw new Error("le compte Testeur devrait être dans la liste");
  if (Number(await text(solo, sel("admin-games"))) < 2) throw new Error("les parties lancées devraient être comptées");
  if (!(await text(solo, sel("admin-recent"))).includes("Testeur")) throw new Error("les dernières parties devraient lister Testeur");
  const adminText = await solo.evaluate(() => document.body.innerText);
  if (/\$2[aby]\$|password_hash/.test(adminText)) throw new Error("un hachage de mot de passe est affiché");
  if (await solo.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) throw new Error("l'administration déborde en largeur");
  await shot(solo, "29-admin");
  await solo.setViewport({ width: 390, height: 800 });
  if (await solo.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) throw new Error("l'administration déborde en largeur sur téléphone");
  await shot(solo, "30-admin-phone");
  await solo.setViewport({ width: 1280, height: 720 });
  ok("administration : refusée aux joueurs, tableau de bord pour l'administrateur (comptes, parties, graphiques)");
} catch (e) {
  console.log("✗ ÉCHEC :", e.message, (e.stack || "").split("\n").filter((l) => l.includes("flow.mjs")).join(" "));
  for (const [k, p] of Object.entries(pages)) await p.screenshot({ path: OUT + "fail-" + k + ".png" }).catch(() => {});
  console.log("HTML hôte:", (await pages["hôte"].evaluate(() => document.body.innerText)).slice(0, 600));
  process.exitCode = 1;
} finally {
  if (logs.length) console.log("\nLogs navigateur :\n" + logs.join("\n"));
  await browser.close();
  server.kill();
}
