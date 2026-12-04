<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useAccount } from "@/account";
import BrandMark from "@/components/BrandMark.vue";
import BoardFilters from "@/components/BoardFilters.vue";
import { canCheck, playedContaining, type PlayedSelection } from "@/boardSelections";
import RankBadge from "@/components/RankBadge.vue";
import { CATEGORIES, selectionKey, type CategorySummary } from "@server/catalog/types";

interface Entry {
  rank: number;
  pseudo: string;
  score: number;
}
interface Board {
  selection: string;
  entries: Entry[];
  selections: PlayedSelection[];
}

const router = useRouter();
const account = useAccount();

const categories = ref<CategorySummary[]>([]);
const chosen = ref<ReadonlySet<string>>(new Set());
const board = ref<Board | null>(null);
const failed = ref(false);
const open = ref(false);
/** Sélections qui ont un classement : elles décident des cases cochables. Gardées d'un chargement à l'autre. */
const played = ref<PlayedSelection[] | null>(null);
const allowed = (id: string) => canCheck(played.value, chosen.value, id);
/** Quand la sélection cochée n'a pas de classement : les sélections jouées qui la contiennent. */
const suggestions = computed(() => playedContaining(played.value, chosen.value));

/** Téléphone : tiroir à droite ; sinon panneau fixe à droite des scores (même contenu, `BoardFilters`). */
const phoneQuery = window.matchMedia("(max-width: 760px)");
const phone = ref(phoneQuery.matches);
const onQuery = () => (phone.value = phoneQuery.matches);
phoneQuery.addEventListener("change", onQuery);
onBeforeUnmount(() => phoneQuery.removeEventListener("change", onQuery));

/** Même clé que celle enregistrée à la fin d'une partie : seules les parties jouées avec exactement ces catégories comptent. */
const key = computed(() => selectionKey([...chosen.value]));
/** Rien de coché -> « Général ». */
const title = computed(() => (chosen.value.size === 0 ? "Général" : labelOf([...chosen.value].sort().join("+"))));

let latest = 0;
async function load() {
  const request = ++latest;
  failed.value = false;
  try {
    const response = await fetch(`/api/leaderboard?selection=${encodeURIComponent(key.value)}`);
    if (!response.ok) throw new Error(String(response.status));
    const data = (await response.json()) as Board;
    if (request === latest) {
      board.value = data;
      played.value = data.selections;
    }
  } catch {
    if (request === latest) failed.value = true;
  }
}

function toggle(id: string) {
  const next = new Set(chosen.value);
  if (!next.delete(id)) next.add(id);
  chosen.value = next;
  void load();
}
/** « fr+pop » -> « Français + Pop ». */
function labelOf(selection: string): string {
  return selection
    .split("+")
    .map((id) => CATEGORIES.find((c) => c.id === id)?.label ?? id)
    .join(" + ");
}
function pick(selection: string) {
  chosen.value = new Set(selection.split("+"));
  void load();
}
function clear() {
  chosen.value = new Set();
  void load();
}

onMounted(async () => {
  void load();
  try {
    const response = await fetch("/api/categories");
    if (response.ok) categories.value = (await response.json()) as CategorySummary[];
  } catch {
    // Sans la liste, le classement général reste consultable.
  }
});
</script>

<!-- Classement des meilleures frises en partie libre solo : un classement par sélection exacte de catégories. -->
<template>
  <div class="board">
    <header class="head">
      <v-btn icon="mdi-arrow-left" class="btn-ghost" size="default" title="Retour" aria-label="Retour" data-testid="board-back" @click="router.back()" />
      <BrandMark class="mark" />
      <h1 class="display t-md">Classement</h1>
    </header>

    <p class="muted">Les plus longues frises en partie libre. Il faut un compte pour y apparaître.</p>

    <div class="result-head">
      <h2 class="display sel" data-testid="board-title">{{ title }}</h2>
      <v-btn v-if="phone" class="btn-ghost open-filters" size="small" prepend-icon="mdi-filter-variant" :aria-expanded="open" data-testid="board-filters-open" @click="open = !open">
        Filtres<span v-if="chosen.size > 0" class="badge">{{ chosen.size }}</span>
      </v-btn>
    </div>

    <!-- Grand écran : les filtres sont toujours là, à droite des scores, qui bougent en direct sans défilement. -->
    <div class="layout" :class="{ split: !phone }">
      <section class="panel glass">
        <p v-if="failed" class="muted" data-testid="board-error">Le classement est indisponible pour le moment.</p>
        <template v-else-if="board && !board.entries.length">
          <p class="muted" data-testid="board-empty">Personne n'est encore classé ici : à toi de jouer !</p>
          <div v-if="suggestions.length" class="suggest" data-testid="board-suggestions">
            <span class="muted">Parties jouées qui contiennent cette sélection :</span>
            <button v-for="s in suggestions" :key="s.selection" type="button" class="chip" :data-testid="`board-suggestion-${s.selection}`" @click="pick(s.selection)">
              {{ labelOf(s.selection) }} · {{ s.players }} {{ s.players > 1 ? "joueurs" : "joueur" }}
            </button>
          </div>
        </template>
        <ol v-else-if="board" class="rows" data-testid="board-rows">
          <li v-for="e in board.entries" :key="e.rank" class="row" :class="{ me: e.pseudo === account.state.pseudo, top: e.rank <= 3 }">
            <RankBadge :rank="e.rank" />
            <span class="pseudo">{{ e.pseudo }}</span>
            <span class="score display">{{ e.score }} <span class="muted unit">cartes</span></span>
          </li>
        </ol>
      </section>
      <aside v-if="!phone" class="filters-panel glass" data-testid="board-filters-panel">
        <BoardFilters inline :categories="categories" :chosen="chosen" :allowed="allowed" @toggle="toggle" @clear="clear" @close="open = false" />
      </aside>
    </div>

    <!-- Téléphone : tiroir à droite, même contenu. -->
    <v-navigation-drawer v-if="phone" v-model="open" location="right" temporary width="300" data-testid="board-filters-panel">
      <BoardFilters :categories="categories" :chosen="chosen" :allowed="allowed" @toggle="toggle" @clear="clear" @close="open = false" />
    </v-navigation-drawer>

    <v-btn v-if="!account.state.pseudo" class="btn-primary" size="large" prepend-icon="mdi-account" to="/compte" data-testid="board-login">Me connecter pour apparaître</v-btn>
  </div>
</template>

<style scoped>
.board {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 1160px;
  margin: 0 auto;
  padding: 20px 16px 40px;
}
.head {
  display: flex;
  align-items: center;
  gap: 14px;
}
.head h1 {
  margin: 0;
}
.mark {
  width: 36px;
  height: 36px;
}
.muted {
  margin: 0;
}
.result-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.sel {
  margin: 0;
  min-width: 0;
  font-size: 1.3rem;
}
/* Même largeur que le menu solo : scores à gauche, filtres à droite, côte à côte. */
.layout.split {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  gap: 18px;
  align-items: start;
}
.filters-panel {
  position: sticky;
  top: 16px;
  max-height: calc(100dvh - 32px);
  overflow-y: auto;
  padding: 8px 18px 12px;
}

.suggest {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 0 0 14px;
}
.chip {
  padding: 4px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--glass);
  color: inherit;
  font-family: var(--font-display);
  cursor: pointer;
}
.open-filters {
  flex: none;
}
.badge {
  margin-left: 8px;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--grad);
  font-size: 0.75rem;
}
.panel {
  padding: 8px 18px;
}
.panel > p {
  padding: 14px 0;
}
.rows {
  margin: 0;
  padding: 0;
  list-style: none;
}
.row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 6px;
}
.row + .row {
  border-top: 1px solid var(--border);
}
.row.me {
  border-radius: 12px;
  background: rgba(124, 92, 255, 0.22);
}
.pseudo {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}
.top .pseudo {
  font-family: var(--font-display);
  font-size: 1.1rem;
}
.score {
  font-size: 1.15rem;
}
.unit {
  font-family: var(--font-body, inherit);
  font-size: 0.8rem;
}
</style>
