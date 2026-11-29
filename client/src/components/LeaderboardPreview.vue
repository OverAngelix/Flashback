<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useAccount } from "@/account";
import RankBadge from "@/components/RankBadge.vue";

interface Entry {
  rank: number;
  pseudo: string;
  score: number;
}

const account = useAccount();
const entries = ref<Entry[] | null>(null);
const failed = ref(false);

/** Les cinq meilleures frises en partie libre sur tout le catalogue ; un clic ouvre le classement complet. */
onMounted(async () => {
  try {
    const response = await fetch("/api/leaderboard?selection=all");
    if (!response.ok) throw new Error(String(response.status));
    entries.value = ((await response.json()) as { entries: Entry[] }).entries.slice(0, 5);
  } catch {
    failed.value = true;
  }
});
</script>

<template>
  <router-link to="/classement" class="lb glass" aria-label="Voir le classement complet" data-testid="solo-leaderboard">
    <div class="lb-head">
      <v-icon icon="mdi-trophy" color="warning" size="26" />
      <h2 class="display t-md">Scores</h2>
    </div>
    <p class="muted lb-sub">Les plus longues frises en partie libre.</p>

    <p v-if="failed" class="muted lb-empty">Classement indisponible.</p>
    <p v-else-if="entries && !entries.length" class="muted lb-empty" data-testid="solo-leaderboard-empty">Personne n'est encore classé : à toi de jouer !</p>
    <ol v-else-if="entries" class="lb-rows" data-testid="solo-leaderboard-rows">
      <li v-for="e in entries" :key="e.rank" class="lb-row" :class="{ me: e.pseudo === account.state.pseudo }">
        <RankBadge :rank="e.rank" />
        <span class="lb-pseudo">{{ e.pseudo }}</span>
        <span class="lb-score display">{{ e.score }}</span>
      </li>
    </ol>

    <span class="lb-more">Voir tout le classement <v-icon icon="mdi-chevron-right" size="18" /></span>
  </router-link>
</template>

<style scoped>
.lb {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 18px 20px;
  color: inherit;
  text-decoration: none;
  transition: transform 0.15s ease, border-color 0.2s;
}
.lb:hover {
  transform: translateY(-3px);
  border-color: rgba(255, 255, 255, 0.32);
}
.lb-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.lb-head h2 {
  margin: 0;
}
.lb-sub,
.lb-empty {
  margin: 0;
  font-size: 0.9rem;
}
.lb-rows {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}
.lb-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 6px;
}
.lb-row + .lb-row {
  border-top: 1px solid var(--border);
}
.lb-row.me {
  border-radius: 10px;
  background: rgba(124, 92, 255, 0.22);
}
.lb-pseudo {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}
.lb-score {
  font-size: 1.1rem;
}
/* Téléphone en paysage (environ 390 px de haut) : la carte reste entière à l'écran. */
@media (max-height: 500px) {
  .lb {
    gap: 4px;
    padding: 12px 16px;
  }
  .lb-sub {
    display: none;
  }
  .lb-row {
    padding: 4px 4px;
  }
}
.lb-more {
  display: inline-flex;
  align-items: center;
  align-self: flex-end;
  margin-top: 4px;
  font-size: 0.9rem;
  color: var(--cyan);
}
/* Vraiment court : le lien disparaît (toute la carte reste cliquable), les lignes se resserrent. */
@media (max-height: 340px) {
  .lb-row {
    padding: 2px 4px;
  }
  .lb-more {
    display: none;
  }
}
</style>
