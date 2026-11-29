<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useAccount } from "@/account";
import BrandMark from "@/components/BrandMark.vue";
import RankBadge from "@/components/RankBadge.vue";
import { CATEGORIES } from "@server/catalog/types";

interface Entry {
  rank: number;
  pseudo: string;
  score: number;
}
interface Board {
  selection: string;
  entries: Entry[];
  selections: { selection: string; players: number }[];
}

const router = useRouter();
const account = useAccount();

const selection = ref("all");
const board = ref<Board | null>(null);
const failed = ref(false);

/** « fr+pop » -> « Français + Pop » ; « all » -> « Tout le catalogue ». */
function label(key: string): string {
  if (key === "all") return "Tout le catalogue";
  return key
    .split("+")
    .map((id) => CATEGORIES.find((c) => c.id === id)?.label ?? id)
    .join(" + ");
}

async function load(key: string) {
  selection.value = key;
  failed.value = false;
  try {
    const response = await fetch(`/api/leaderboard?selection=${encodeURIComponent(key)}`);
    if (!response.ok) throw new Error(String(response.status));
    board.value = (await response.json()) as Board;
  } catch {
    failed.value = true;
  }
}
// Rien au classement du catalogue entier mais d'autres sélections jouées : on ouvre la plus jouée plutôt qu'une page vide.
onMounted(async () => {
  await load("all");
  const first = board.value?.selections[0]?.selection;
  if (board.value && !board.value.entries.length && first) await load(first);
});

/** « Tout le catalogue » d'abord, même sans score : c'est le classement de référence. */
const tabs = computed(() => {
  const others = (board.value?.selections ?? []).filter((s) => s.selection !== "all").map((s) => s.selection);
  return ["all", ...others];
});
</script>

<!-- Classement des meilleures frises en partie libre solo, par sélection de catégories. -->
<template>
  <div class="board">
    <header class="head">
      <v-btn icon="mdi-arrow-left" class="btn-ghost" size="default" title="Retour" aria-label="Retour" data-testid="board-back" @click="router.back()" />
      <BrandMark class="mark" />
      <h1 class="display t-md">Classement</h1>
    </header>

    <p class="muted">Les plus longues frises en partie libre. Il faut un compte pour y apparaître.</p>

    <div class="tabs" role="tablist">
      <button
        v-for="key in tabs"
        :key="key"
        type="button"
        class="tab"
        :class="{ on: key === selection }"
        role="tab"
        :aria-selected="key === selection"
        :data-testid="`board-tab-${key}`"
        @click="load(key)"
      >
        {{ label(key) }}
      </button>
    </div>

    <section class="panel glass">
      <p v-if="failed" class="muted" data-testid="board-error">Le classement est indisponible pour le moment.</p>
      <p v-else-if="board && !board.entries.length" class="muted" data-testid="board-empty">Personne n'est encore classé ici : à toi de jouer !</p>
      <ol v-else-if="board" class="rows" data-testid="board-rows">
        <li v-for="e in board.entries" :key="e.rank" class="row" :class="{ me: e.pseudo === account.state.pseudo, top: e.rank <= 3 }">
          <RankBadge :rank="e.rank" />
          <span class="pseudo">{{ e.pseudo }}</span>
          <span class="score display">{{ e.score }} <span class="muted unit">cartes</span></span>
        </li>
      </ol>
    </section>

    <v-btn v-if="!account.state.pseudo" class="btn-primary" size="large" prepend-icon="mdi-account" to="/compte" data-testid="board-login">Me connecter pour apparaître</v-btn>
  </div>
</template>

<style scoped>
.board {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 640px;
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
/* Pastilles sans flou (voir CLAUDE.md : .glass est réservé aux grands panneaux). */
.tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.tab {
  padding: 6px 14px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--glass);
  color: inherit;
  font-family: var(--font-display);
  cursor: pointer;
}
.tab.on {
  border-color: transparent;
  background: var(--grad);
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
