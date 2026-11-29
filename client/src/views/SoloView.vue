<script setup lang="ts">
import { computed } from "vue";
import { CAMPAIGN } from "@server/game/campaign";
import LeaderboardPreview from "@/components/LeaderboardPreview.vue";
import { useSoloStart } from "@/composables/useSoloStart";
import { useSoloProgress } from "@/soloProgress";

const progress = useSoloProgress();
const startSolo = useSoloStart();

const totalStars = computed(() => CAMPAIGN.reduce((sum, level) => sum + (progress.stars[level.id] ?? 0), 0));
/** Meilleure frise en partie libre, toutes sélections confondues. */
const bestRecord = computed(() => Math.max(0, ...Object.values(progress.records)));
</script>

<!--
  Menu solo : trois choses distinctes. À gauche, la partie libre (on lance une partie) puis la
  campagne (ses niveaux ont leur propre page) ; à droite, les scores.
-->
<template>
  <div class="s-menu">
    <header class="s-top">
      <v-btn icon="mdi-arrow-left" class="btn-ghost" size="default" to="/" title="Retour au menu" aria-label="Retour au menu" data-testid="solo-back" />
      <h1 class="display t-lg grad-text">Solo</h1>
    </header>

    <div class="s-layout">
      <div class="s-main">
        <section class="s-card glass">
          <span class="s-ico free"><v-icon icon="mdi-infinity" size="34" /></span>
          <div class="s-text">
            <div class="display t-md">Partie libre</div>
            <div class="muted">Choisis tes catégories et va le plus loin possible. La partie s'arrête à la troisième erreur.</div>
            <div class="s-meta">
              <span v-if="bestRecord" class="muted" data-testid="solo-best">Meilleur score : <span class="display">{{ bestRecord }} cartes</span></span>
              <span v-if="progress.lastScore" class="muted last" data-testid="solo-last">Dernière partie : {{ progress.lastScore }} carte{{ progress.lastScore > 1 ? "s" : "" }}</span>
            </div>
          </div>
          <v-btn class="btn-primary" size="large" prepend-icon="mdi-play" data-testid="solo-free" @click="startSolo(null)">Jouer</v-btn>
        </section>

        <section class="s-card glass">
          <span class="s-ico campaign"><v-icon icon="mdi-flag-checkered" size="34" /></span>
          <div class="s-text">
            <div class="display t-md">Campagne</div>
            <div class="muted">{{ CAMPAIGN.length }} niveaux à thème : une étoile par vie restante, un niveau réussi ouvre le suivant.</div>
            <div class="s-meta">
              <span class="s-total display" data-testid="solo-campaign-stars"><v-icon icon="mdi-star" color="warning" size="20" /> {{ totalStars }} / {{ CAMPAIGN.length * 3 }}</span>
            </div>
          </div>
          <v-btn class="btn-ghost" size="large" append-icon="mdi-chevron-right" to="/solo/campagne" data-testid="solo-campaign">Niveaux</v-btn>
        </section>
      </div>

      <LeaderboardPreview class="s-side" />
    </div>
  </div>
</template>

<style scoped>
.s-menu {
  display: flex;
  flex-direction: column;
  gap: 18px;
  max-width: 1160px;
  margin: 0 auto;
  padding: 18px clamp(16px, 4vw, 40px) 40px;
}
.s-top {
  display: flex;
  align-items: center;
  gap: 14px;
}
.s-top h1 {
  margin: 0;
}
/* Deux tiers pour jouer, un tiers pour les scores. Les colonnes ont la même hauteur : la partie libre
   et la campagne se partagent à parts égales celle des scores. */
.s-layout {
  display: grid;
  grid-template-columns: 2fr 1fr;
  align-items: stretch;
  gap: 18px;
}
.s-main {
  display: grid;
  grid-template-rows: 1fr 1fr;
  gap: 18px;
  min-width: 0;
}
.s-card {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 18px 22px;
}
.s-ico {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 60px;
  height: 60px;
  border-radius: 20px;
}
.s-ico.free {
  background: var(--grad);
  box-shadow: 0 8px 26px rgba(255, 61, 154, 0.4);
}
.s-ico.campaign {
  background: linear-gradient(135deg, var(--violet), var(--cyan));
  box-shadow: 0 8px 26px rgba(124, 92, 255, 0.4);
}
.s-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.s-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  font-size: 0.9rem;
}
.s-total {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 14px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--glass);
}
/* Téléphone en paysage (environ 300 à 390 px de haut) : tout tient à l'écran, sans défilement. */
@media (max-height: 500px) {
  .s-menu {
    gap: 8px;
    padding: 8px clamp(12px, 3vw, 24px) 8px;
  }
  .s-top {
    gap: 10px;
  }
  .s-top h1 {
    font-size: 1.6rem;
  }
  .s-layout,
  .s-main {
    gap: 8px;
  }
  .s-card {
    gap: 12px;
    padding: 10px 14px;
  }
  .s-ico {
    width: 44px;
    height: 44px;
    border-radius: 14px;
  }
  .s-text {
    gap: 2px;
  }
  .s-text .t-md {
    font-size: 1.2rem;
  }
  .s-text .muted {
    display: -webkit-box;
    overflow: hidden;
    font-size: 0.82rem;
    line-height: 1.25;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }
  .s-meta {
    gap: 8px;
    font-size: 0.82rem;
  }
  .s-total {
    padding: 1px 10px;
  }
  .s-card .v-btn {
    --v-btn-height: 38px;
  }
}
/* Vraiment court (téléphone en paysage avec barre d'adresse) : on garde le titre et l'essentiel. */
@media (max-height: 340px) {
  .s-menu {
    gap: 6px;
    padding-top: 6px;
    padding-bottom: 6px;
  }
  .s-top h1 {
    font-size: 1.4rem;
  }
  /* Titre et un seul chiffre : le meilleur score (partie libre), le total d'étoiles (campagne). */
  .s-text > .muted,
  .s-meta .last {
    display: none;
  }
  .s-card {
    padding: 8px 14px;
  }
}
/* Petit écran en portrait : une colonne, partie libre, campagne, puis les scores. Dès 700 px de large
   (téléphone en paysage compris) : deux colonnes. */
@media (max-width: 699px) and (min-height: 501px) {
  .s-layout {
    grid-template-columns: 1fr;
  }
  .s-card {
    flex-wrap: wrap;
  }
  .s-card .v-btn {
    width: 100%;
  }
}
</style>
