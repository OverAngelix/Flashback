<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { useAdmin } from "@/admin";
import AdminBars, { type Bar } from "@/components/AdminBars.vue";
import BrandMark from "@/components/BrandMark.vue";

// Administration en lecture seule (/administration-flashback) : rien ici ne modifie quoi que ce soit.
// L'accès demande l'identifiant et le mot de passe de l'administrateur, définis dans l'environnement du serveur.
const router = useRouter();
const admin = useAdmin();
const o = computed(() => admin.state.overview);

const user = ref("");
const password = ref("");
const showPassword = ref(false);
const filter = ref("");

// Couleurs des modes : trois premières places de la palette catégorielle (version sombre), validées ensemble.
const MODE_SERIES = [
  { name: "Solo", color: "#338ced" },
  { name: "Campagne", color: "#e76624" },
  { name: "Multijoueur", color: "#00a888" },
];
const SIGNUP_SERIES = [{ name: "Comptes créés", color: "#e24d8b" }];
const GAMES_SERIES = [{ name: "Parties", color: "#9887ef" }];

const n = (v: number) => v.toLocaleString("fr-FR");
const tz = computed(() => o.value?.timeZone ?? "Europe/Paris");
const dateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("fr-FR", { timeZone: tz.value, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "–";
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("fr-FR", { timeZone: tz.value, day: "numeric", month: "short", year: "numeric" }) : "–");
const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const uptime = (s: number) => {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d} j ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
};
const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

const dayBars = computed<Bar[]>(() =>
  (o.value?.days ?? []).map((d, i, all) => ({ label: dayLabel(d.day), tick: (all.length - 1 - i) % 5 === 0 ? String(Number(d.day.slice(8))) : "", values: [d.solo, d.campaign, d.multi] })),
);
const signupBars = computed<Bar[]>(() =>
  (o.value?.days ?? []).map((d, i, all) => ({ label: dayLabel(d.day), tick: (all.length - 1 - i) % 5 === 0 ? String(Number(d.day.slice(8))) : "", values: [d.signups] })),
);
const hourBars = computed<Bar[]>(() => (o.value?.byHour ?? []).map((v, h) => ({ label: `${h} h`, tick: h % 3 === 0 ? `${h}h` : "", values: [v] })));
const WEEKDAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const weekdayBars = computed<Bar[]>(() => (o.value?.byWeekday ?? []).map((v, i) => ({ label: WEEKDAYS[i]!, tick: WEEKDAYS[i]!.slice(0, 3), values: [v] })));

const maxCategory = computed(() => Math.max(1, ...(o.value?.topCategories ?? []).map((c) => c.games)));
const maxSize = computed(() => Math.max(1, ...(o.value?.multiSizes ?? []).map((c) => c.games)));
const maxLevelGames = computed(() => Math.max(1, ...(o.value?.levels ?? []).map((l) => l.games)));

const accounts = computed(() => {
  const q = filter.value.trim().toLowerCase();
  const all = o.value?.accounts ?? [];
  return q ? all.filter((a) => a.pseudo.toLowerCase().includes(q)) : all;
});

const MODE_LABEL = { solo: "Solo", campaign: "Campagne", multi: "Multijoueur" } as const;
const PHASES: Record<string, string> = {
  lobby: "Salon",
  "awaiting-placement": "Placement",
  reveal: "Révélation",
  recap: "Récapitulatif",
  finished: "Terminées",
};

async function submit() {
  try {
    await admin.login(user.value, password.value);
    password.value = "";
    await admin.load();
  } catch {
    // Le message est dans admin.state.error.
  }
}

// Mise à jour automatique toutes les minutes, tant que l'onglet est visible.
let timer: ReturnType<typeof setInterval> | undefined;
const refresh = () => {
  if (admin.loggedIn && document.visibilityState === "visible") void admin.load();
};

let robots: HTMLMetaElement | undefined;
onMounted(() => {
  // Page privée : on demande aux moteurs de recherche de ne pas l'indexer.
  robots = document.createElement("meta");
  robots.name = "robots";
  robots.content = "noindex, nofollow";
  document.head.appendChild(robots);
  refresh();
  timer = setInterval(refresh, 60_000);
  document.addEventListener("visibilitychange", refresh);
});
onUnmounted(() => {
  robots?.remove();
  clearInterval(timer);
  document.removeEventListener("visibilitychange", refresh);
});
watch(() => admin.state.token, (t) => !t && (filter.value = ""));
</script>

<template>
  <div class="admin">
    <header class="head">
      <BrandMark class="mark" />
      <h1 class="display t-md">Administration</h1>
      <div v-if="admin.loggedIn" class="head-actions">
        <span v-if="o" class="muted updated" data-testid="admin-updated">Mis à jour à {{ new Date(o.generatedAt).toLocaleTimeString("fr-FR", { timeZone: tz, hour: "2-digit", minute: "2-digit" }) }}</span>
        <v-btn class="btn-ghost" size="default" prepend-icon="mdi-refresh" :loading="admin.state.busy" data-testid="admin-refresh" @click="admin.load()">Actualiser</v-btn>
        <v-btn class="btn-ghost" size="default" prepend-icon="mdi-logout" data-testid="admin-logout" @click="admin.logout()">Quitter</v-btn>
      </div>
      <v-btn v-else class="btn-ghost leave" icon="mdi-home" size="default" title="Accueil" aria-label="Accueil" @click="router.push('/')" />
    </header>

    <!-- Connexion -->
    <section v-if="!admin.loggedIn" class="panel login" data-testid="admin-login">
      <h2 class="display t-sm">Connexion</h2>
      <p class="muted">Réservé à l'administrateur du jeu.</p>
      <form class="form" @submit.prevent="submit">
        <v-text-field v-model="user" label="Identifiant" autocomplete="username" autocapitalize="off" data-testid="admin-user" />
        <v-text-field
          v-model="password"
          label="Mot de passe"
          :type="showPassword ? 'text' : 'password'"
          :append-inner-icon="showPassword ? 'mdi-eye-off' : 'mdi-eye'"
          autocomplete="current-password"
          data-testid="admin-password"
          @click:append-inner="showPassword = !showPassword"
        />
        <v-alert v-if="admin.state.error" type="error" variant="tonal" density="compact" data-testid="admin-error">{{ admin.state.error }}</v-alert>
        <v-btn type="submit" class="btn-primary" size="large" :loading="admin.state.busy" :disabled="!user || !password" data-testid="admin-submit">Entrer</v-btn>
      </form>
    </section>

    <template v-else>
      <v-alert v-if="admin.state.error" type="warning" variant="tonal" density="compact" data-testid="admin-error">{{ admin.state.error }}</v-alert>
      <p v-if="!o && !admin.state.error" class="muted">Chargement…</p>

      <template v-if="o">
        <!-- Chiffres clés -->
        <section class="tiles" data-testid="admin-tiles">
          <div class="tile">
            <div class="label">Comptes</div>
            <div class="value display" data-testid="admin-users">{{ n(o.totals.users) }}</div>
            <div class="sub">+{{ o.totals.usersToday }} aujourd'hui · +{{ o.totals.usersLast7d }} sur 7 jours</div>
          </div>
          <div class="tile">
            <div class="label">Parties lancées</div>
            <div class="value display" data-testid="admin-games">{{ n(o.totals.games) }}</div>
            <div class="sub">{{ o.totals.gamesToday }} aujourd'hui · {{ o.totals.gamesLast7d }} sur 7 jours</div>
          </div>
          <div class="tile">
            <div class="label">En ce moment</div>
            <div class="value display" data-testid="admin-live">{{ o.live.rooms }}<small> / {{ o.live.maxRooms }}</small></div>
            <div class="sub">{{ o.live.multi }} salon(s) · {{ o.live.solo }} solo · {{ o.live.players }} joueur(s)</div>
          </div>
          <div class="tile">
            <div class="label">Connexions actives</div>
            <div class="value display">{{ n(o.totals.activeSessions) }}</div>
            <div class="sub">sessions de comptes encore valides</div>
          </div>
        </section>

        <section class="panel">
          <h2 class="display t-sm">Parties par jour</h2>
          <AdminBars title="30 derniers jours (heure de Paris)" :bars="dayBars" :series="MODE_SERIES" testid="admin-chart-days" />
          <p class="muted note">
            Une partie compte au lancement, qu'elle soit terminée ou non.
            <template v-if="o.totals.firstGameAt">Les parties sont enregistrées depuis le {{ date(o.totals.firstGameAt) }}.</template>
          </p>
          <ul class="modes">
            <li v-for="(s, i) in MODE_SERIES" :key="s.name">
              <i :style="{ background: s.color }" />{{ s.name }} :
              <strong>{{ n(Object.values(o.totals.byMode)[i]!) }}</strong>
              <span class="muted">({{ percent(Object.values(o.totals.byMode)[i]!, o.totals.games) }} %)</span>
            </li>
          </ul>
        </section>

        <div class="two">
          <section class="panel">
            <h2 class="display t-sm">Inscriptions</h2>
            <AdminBars title="Comptes créés par jour" unit="comptes" :bars="signupBars" :series="SIGNUP_SERIES" testid="admin-chart-signups" />
          </section>
          <section class="panel">
            <h2 class="display t-sm">Quand on joue</h2>
            <AdminBars title="Par heure (heure de Paris)" :bars="hourBars" :series="GAMES_SERIES" />
            <AdminBars title="Par jour de la semaine" :bars="weekdayBars" :series="GAMES_SERIES" />
          </section>
        </div>

        <div class="two">
          <section class="panel">
            <h2 class="display t-sm">Catégories les plus choisies</h2>
            <p class="muted note">30 derniers jours. Une partie compte pour chaque catégorie cochée.</p>
            <ul v-if="o.topCategories.length" class="rank" data-testid="admin-categories">
              <li v-for="c in o.topCategories" :key="c.label">
                <span class="name">{{ c.label }}</span>
                <span class="track"><i :style="{ width: `${(c.games / maxCategory) * 100}%` }" /></span>
                <span class="num">{{ n(c.games) }}</span>
              </li>
            </ul>
            <p v-else class="muted">Aucune partie sur la période.</p>
          </section>
          <section class="panel">
            <h2 class="display t-sm">Taille des salons</h2>
            <p class="muted note">Parties à plusieurs, 30 derniers jours : nombre de joueurs au lancement.</p>
            <ul v-if="o.multiSizes.length" class="rank">
              <li v-for="s in o.multiSizes" :key="s.players">
                <span class="name">{{ s.players }} joueur{{ s.players > 1 ? "s" : "" }}</span>
                <span class="track"><i :style="{ width: `${(s.games / maxSize) * 100}%` }" /></span>
                <span class="num">{{ n(s.games) }}</span>
              </li>
            </ul>
            <p v-else class="muted">Aucune partie à plusieurs sur la période.</p>
            <template v-if="o.live.rooms">
              <h3 class="sub-title">Salles ouvertes par phase</h3>
              <ul class="phases">
                <li v-for="(count, phase) in o.live.byPhase" :key="phase">{{ PHASES[phase] ?? phase }} <strong>{{ count }}</strong></li>
              </ul>
            </template>
          </section>
        </div>

        <section class="panel">
          <h2 class="display t-sm">Campagne</h2>
          <p class="muted note">Parties lancées par niveau (tous joueurs) et résultat des comptes : un niveau où peu de comptes réussissent est trop dur.</p>
          <div class="scroll">
            <table data-testid="admin-levels">
              <thead>
                <tr><th>Niveau</th><th>Objectif</th><th>Parties lancées</th><th>Réussi</th><th>★</th><th>★★</th><th>★★★</th></tr>
              </thead>
              <tbody>
                <tr v-for="l in o.levels" :key="l.id">
                  <th>{{ l.title }}</th>
                  <td>{{ l.goal }} cartes</td>
                  <td class="bar-cell"><span class="track"><i :style="{ width: `${(l.games / maxLevelGames) * 100}%` }" /></span>{{ n(l.games) }}</td>
                  <td>{{ percent(l.stars[1] + l.stars[2] + l.stars[3], o.totals.users) }} %</td>
                  <td>{{ l.stars[1] }}</td>
                  <td>{{ l.stars[2] }}</td>
                  <td>{{ l.stars[3] }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="panel">
          <div class="row-head">
            <h2 class="display t-sm">Comptes <span class="muted">({{ n(o.totals.users) }})</span></h2>
            <v-text-field v-model="filter" label="Chercher un pseudo" density="compact" hide-details clearable prepend-inner-icon="mdi-magnify" class="search" data-testid="admin-filter" />
          </div>
          <div class="scroll tall">
            <table data-testid="admin-accounts">
              <thead>
                <tr><th>Pseudo</th><th>Créé le</th><th>Session ouverte</th><th>Étoiles</th><th>Niveaux</th><th>Meilleure frise</th><th>Classements</th></tr>
              </thead>
              <tbody>
                <tr v-for="a in accounts" :key="a.id">
                  <th>{{ a.pseudo }}</th>
                  <td>{{ date(a.createdAt) }}</td>
                  <td>{{ a.lastSessionAt ? dateTime(a.lastSessionAt) : "–" }}</td>
                  <td>{{ a.stars }} / 36</td>
                  <td>{{ a.levelsDone }} / 12</td>
                  <td>{{ a.bestFrieze || "–" }}</td>
                  <td>{{ a.rankedSelections || "–" }}</td>
                </tr>
                <tr v-if="!accounts.length"><td colspan="7" class="muted">Aucun compte.</td></tr>
              </tbody>
            </table>
          </div>
          <p class="muted note">« Session ouverte » : la connexion la plus récente encore valide ; vide si le joueur s'est déconnecté. Mots de passe et jetons ne sont jamais lus.</p>
        </section>

        <section class="panel">
          <h2 class="display t-sm">Dernières parties</h2>
          <div class="scroll tall">
            <table data-testid="admin-recent">
              <thead>
                <tr><th>Lancée le</th><th>Mode</th><th>Joueurs</th><th>Catégories</th></tr>
              </thead>
              <tbody>
                <tr v-for="(g, i) in o.recentGames" :key="i">
                  <th>{{ dateTime(g.playedAt) }}</th>
                  <td>{{ MODE_LABEL[g.mode] }}<template v-if="g.level"> · {{ g.level }}</template></td>
                  <td>{{ g.players.join(", ") || "–" }}</td>
                  <td>{{ g.categories.length ? g.categories.join(", ") : "Tout le catalogue" }}</td>
                </tr>
                <tr v-if="!o.recentGames.length"><td colspan="4" class="muted">Aucune partie enregistrée.</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="panel">
          <h2 class="display t-sm">Serveur</h2>
          <dl class="facts" data-testid="admin-server">
            <div><dt>En marche depuis</dt><dd>{{ uptime(o.server.uptimeSeconds) }}</dd></div>
            <div><dt>Titres jouables</dt><dd>{{ n(o.server.tracks) }}</dd></div>
            <div><dt>Titres indisponibles</dt><dd>{{ n(o.server.unavailable) }}</dd></div>
            <div><dt>Liens Apple vérifiés</dt><dd>{{ dateTime(o.server.linksCheckedAt) }}</dd></div>
            <div><dt>Base de données</dt><dd>{{ n(o.server.dbSizeKb) }} Ko</dd></div>
            <div><dt>Mémoire</dt><dd>{{ o.server.memoryMb }} Mo</dd></div>
            <div><dt>Node</dt><dd>{{ o.server.node }}</dd></div>
          </dl>
        </section>
      </template>
    </template>
  </div>
</template>

<style scoped>
.admin {
  display: flex;
  flex-direction: column;
  gap: 18px;
  max-width: 1100px;
  margin: 0 auto;
  padding: 20px 16px 48px;
}
.head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px 14px;
}
.head h1 {
  margin: 0;
}
.mark {
  width: 36px;
  height: 36px;
}
.head-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-left: auto;
}
.leave {
  margin-left: auto;
}
.updated {
  font-size: 0.85rem;
}
.panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  padding: 20px 22px;
  border: 1px solid var(--border);
  border-radius: 18px;
  background: var(--glass);
}
.panel h2,
.panel p {
  margin: 0;
}
.login {
  max-width: 440px;
  width: 100%;
  margin: 0 auto;
}
.form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.note {
  font-size: 0.85rem;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
}
.tile {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 16px 18px;
  border: 1px solid var(--border);
  border-radius: 16px;
  background: var(--glass);
}
.tile .label {
  font-size: 0.85rem;
  color: rgba(255, 255, 255, 0.7);
}
.tile .value {
  font-size: 2.2rem;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}
.tile .value small {
  font-size: 1rem;
  opacity: 0.6;
}
.tile .sub {
  font-size: 0.82rem;
  color: rgba(255, 255, 255, 0.65);
}
.two {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}
@media (max-width: 800px) {
  .two {
    grid-template-columns: minmax(0, 1fr);
  }
}
.modes,
.phases {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 22px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 0.92rem;
}
.modes li {
  display: flex;
  align-items: center;
  gap: 6px;
}
.modes i {
  width: 10px;
  height: 10px;
  border-radius: 3px;
}
.sub-title {
  margin: 4px 0 0;
  font-size: 0.95rem;
}
.rank {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.rank li {
  display: grid;
  grid-template-columns: minmax(90px, 36%) 1fr 3.2em;
  align-items: center;
  gap: 10px;
  font-size: 0.9rem;
}
.rank .name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rank .num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.track {
  display: block;
  height: 10px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.07);
  overflow: hidden;
}
.track i {
  display: block;
  height: 100%;
  min-width: 2px;
  border-radius: 3px;
  background: #9887ef;
}
.row-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
}
.search {
  max-width: 260px;
}
.scroll {
  overflow: auto;
}
.scroll.tall {
  max-height: 420px;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.88rem;
  font-variant-numeric: tabular-nums;
}
th,
td {
  padding: 7px 14px 7px 0;
  text-align: left;
  font-weight: 400;
  white-space: nowrap;
  border-bottom: 1px solid var(--border);
}
tbody th {
  font-weight: 600;
}
thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: #1a1040;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.75);
}
td:last-child,
th:last-child {
  padding-right: 0;
}
.bar-cell {
  display: flex;
  align-items: center;
  gap: 10px;
  border-bottom: 0;
}
.bar-cell .track {
  width: 90px;
}
.facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 12px 18px;
  margin: 0;
}
.facts dt {
  font-size: 0.82rem;
  color: rgba(255, 255, 255, 0.65);
}
.facts dd {
  margin: 2px 0 0;
  font-weight: 600;
}
</style>
