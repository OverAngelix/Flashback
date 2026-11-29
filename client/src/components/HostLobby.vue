<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import type { GameView } from "@server/net/protocol";
import { MAX_PLAYERS } from "@server/game/types";
import { categoryIcon } from "@/categories";
import { useControls } from "@/composables/useControls";
import AvatarBadge from "./AvatarBadge.vue";
import ChipMarquee from "./ChipMarquee.vue";
import CopyLinkButton from "./CopyLinkButton.vue";
import MusicLoader from "./MusicLoader.vue";

/**
 * Salon de l'écran hôte, façon Jackbox : la télé ne règle rien (le chef de partie le fait depuis son téléphone),
 * elle montre le code et le QR code, les joueurs, et les réglages de la partie en lecture seule.
 */
const props = defineProps<{ view: GameView; qr?: string; qrLink: string | null; joinUrl: string }>();
const { leader, canStart, startBlocker, start, kick } = useControls();

/** Emplacements libres, affichés dès le départ : la salle accepte MAX_PLAYERS joueurs. */
const freeSlots = computed(() => Math.max(0, MAX_PLAYERS - props.view.players.length));

/** Catégories cochées (rien de coché = tout le catalogue), réparties sur deux rangées de même longueur. */
const rows = computed(() => {
  const chosen = new Set(props.view.categories);
  const items = props.view.availableCategories
    .filter((c) => chosen.has(c.id))
    .map((c) => ({ id: c.id, label: c.label, icon: categoryIcon(c.id) }));
  if (items.length === 0) return [[{ id: "all", label: "Tout le catalogue", icon: "mdi-music-box-multiple-outline" }]];
  return [items.filter((_, i) => i % 2 === 0), items.filter((_, i) => i % 2 === 1)].filter((r) => r.length > 0);
});

/** Avatars proportionnels à la hauteur de l'écran : grands sur une télé, raisonnables sur un portable. */
const vh = ref(typeof window === "undefined" ? 720 : window.innerHeight);
const vw = ref(typeof window === "undefined" ? 1280 : window.innerWidth);
const onResize = () => {
  vh.value = window.innerHeight;
  vw.value = window.innerWidth;
};
onMounted(() => window.addEventListener("resize", onResize));
onUnmounted(() => window.removeEventListener("resize", onResize));
/** Même seuil que la media query `max-width: 899px` : en dessous, tout est empilé (tablette en portrait). */
const wide = computed(() => vw.value >= 900);
/** 65 px à 720 de haut, puis de plus en plus grands sur une télé ; plafonnés par la largeur d'une tuile (cinq par rangée). */
const avatarSize = computed(() => {
  if (!wide.value) return Math.max(48, Math.min(104, Math.round(vh.value * 0.09)));
  const byHeight = vh.value * 0.09 + Math.max(0, vh.value - 720) * 0.04;
  return Math.max(48, Math.min(150, Math.round(byHeight), Math.round(vw.value * 0.058)));
});
</script>

<template>
  <section class="l-lobby">
    <div class="l-join glass">
      <div v-if="qr" class="l-qr">
        <img :src="qr" :data-join-url="qrLink" alt="QR code pour rejoindre la partie" data-testid="qr" />
        <div class="l-qr-label display">Scanne pour rejoindre</div>
      </div>
      <div class="l-how">
        <div class="display l-how-title">Rejoins la partie</div>
        <p class="muted">
          Scanne le QR code avec ton téléphone, ou ouvre
          <span class="grad-text l-url" data-testid="join-url">{{ joinUrl }}</span>
          et entre le code.
        </p>
        <CopyLinkButton v-if="qrLink && !wide" :link="qrLink" />
      </div>
      <div class="l-code-block">
        <div v-if="!wide" class="muted l-label">Code de la partie</div>
        <div class="l-code" data-testid="room-code"><span v-for="(ch, i) in view.code.split('')" :key="i" class="l-tile display" :style="{ '--i': i }">{{ ch }}</span></div>
        <CopyLinkButton v-if="qrLink && wide" :link="qrLink" />
      </div>
    </div>

    <div class="l-cols">
      <div class="l-panel glass">
        <h2 class="display l-title">Joueurs ({{ view.players.length }})</h2>
        <TransitionGroup name="l-pop" tag="div" class="l-players" :style="{ '--min': `${avatarSize + 24}px` }">
          <div
            v-for="p in view.players"
            :key="p.id"
            class="l-player"
            :class="{ off: !p.connected, lead: p.id === view.leaderId }"
            :title="p.id === view.leaderId ? 'Chef de partie' : undefined"
            data-testid="lobby-player"
          >
            <AvatarBadge :avatar="p.avatar" :size="avatarSize" />
            <span class="display l-pname text-truncate">{{ p.name }}</span>
            <v-btn icon="mdi-close" size="x-small" class="btn-ghost l-kick" title="Exclure" @click.stop="kick(p.id)" />
          </div>
          <div v-for="k in freeSlots" :key="`free-${view.players.length + k}`" class="l-player l-free" data-testid="lobby-free">
            <span class="l-ghost" :style="{ width: `${avatarSize}px`, height: `${avatarSize}px` }"><v-icon icon="mdi-account-plus-outline" :size="avatarSize * 0.42" /></span>
            <span class="display l-pname">Libre</span>
          </div>
        </TransitionGroup>
      </div>

      <div class="l-panel glass">
        <div class="l-head">
          <MusicLoader :size="44" />
          <div class="min-width-0">
            <h2 class="display l-title l-prep">{{ leader ? `${leader.name} prépare la partie…` : "En attente des joueurs…" }}</h2>
            <div v-if="leader" class="muted l-sub">Les réglages se font depuis son téléphone.</div>
          </div>
        </div>

        <div class="l-chips" data-testid="lobby-categories">
          <ChipMarquee v-for="(row, i) in rows" :key="i" :items="row" :reverse="i % 2 === 1" />
        </div>

        <div class="l-pills">
          <span class="l-pill display" data-testid="info-goal"><v-icon icon="mdi-cards-outline" size="1.2em" />{{ view.cardsToWin }} cartes</span>
          <span class="l-pill display" :class="{ off: !view.autoAdvance }" :data-on="view.autoAdvance" data-testid="info-auto-advance">
            <v-icon :icon="view.autoAdvance ? 'mdi-timer-play-outline' : 'mdi-timer-pause-outline'" size="1.2em" />Suite auto {{ view.autoAdvance ? "activée" : "coupée" }}
          </span>
          <span class="l-pill display" :class="{ off: !view.commentator }" :data-on="view.commentator" data-testid="info-commentator">
            <v-icon :icon="view.commentator ? 'mdi-microphone' : 'mdi-microphone-off'" size="1.2em" />Commentateur {{ view.commentator ? "activé" : "coupé" }}
          </span>
        </div>

        <div class="l-launch">
          <v-btn class="btn-success l-start" size="x-large" prepend-icon="mdi-play" :disabled="!canStart" data-testid="start" @click="start">Lancer la partie</v-btn>
          <span class="muted l-count">{{ startBlocker ?? `${view.trackCount} titres dans le paquet` }}</span>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.l-lobby {
  display: flex;
  flex-direction: column;
  gap: clamp(14px, 3dvh, 28px);
}

/*
 * Dans l'ordre où on s'en sert : le QR code à scanner, les instructions, puis le code à entrer. En large, le QR
 * code est à gauche et les instructions et le code forment une colonne à sa droite (le code juste sous « et entre
 * le code ») ; en étroit, tout est centré l'un sous l'autre.
 */
.l-join {
  display: grid;
  grid-template-columns: auto auto;
  justify-content: center;
  align-items: center;
  gap: clamp(8px, 1.6dvh, 16px) clamp(24px, 3.4vw, 56px);
  padding: clamp(12px, 2.4dvh, 24px) clamp(16px, 2.6vw, 34px);
  background: linear-gradient(135deg, rgba(255, 61, 154, 0.22), rgba(124, 92, 255, 0.22));
  border-color: rgba(255, 255, 255, 0.22);
}
.l-label {
  margin-bottom: 8px;
  font-size: clamp(0.85rem, 1.8dvh, 1.1rem);
}
.l-code-block {
  grid-column: 2;
  grid-row: 2;
  display: flex;
  align-items: center;
  gap: clamp(12px, 1.6vw, 24px);
}
.l-code {
  display: flex;
  justify-content: center;
  gap: clamp(4px, 0.7vw, 10px);
}
.l-tile {
  display: grid;
  place-items: center;
  width: clamp(30px, min(4.3vw, 8.4dvh), 120px);
  height: clamp(40px, min(5.6vw, 11dvh), 156px);
  border-radius: clamp(10px, 1.3vw, 16px);
  background: #fff;
  color: #1a1340;
  font-size: clamp(1.4rem, min(3.4vw, 6.6dvh), 5.4rem);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.35);
  animation: l-drop 0.6s cubic-bezier(0.2, 1.3, 0.4, 1) both;
  animation-delay: calc(var(--i) * 70ms);
}
.l-qr {
  grid-column: 1;
  grid-row: 1 / span 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 10px 10px 8px;
  border-radius: 22px;
  background: #fff;
  color: #1a1340;
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.4);
}
.l-qr img {
  display: block;
  width: clamp(110px, 21dvh, 240px);
  height: auto;
  aspect-ratio: 1;
  border-radius: 10px;
}
.l-qr-label {
  font-size: clamp(0.8rem, 1.7dvh, 1.1rem);
}
.l-how {
  grid-column: 2;
  grid-row: 1;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  max-width: 440px;
  min-width: 0;
  text-align: left;
  align-self: end;
}
.l-how-title {
  font-size: clamp(1.3rem, 3.4dvh, 2rem);
}
.l-how p {
  margin: 0;
  font-size: clamp(0.9rem, 2dvh, 1.1rem);
  line-height: 1.45;
}
.l-url {
  display: block;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: clamp(1rem, 2.3dvh, 1.3rem);
  word-break: break-all;
}

/* Joueurs et réglages : deux panneaux de même taille. */
.l-cols {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: minmax(0, 1fr);
  gap: clamp(14px, 2.4vw, 32px);
}
.l-panel {
  display: flex;
  flex-direction: column;
  gap: clamp(10px, 2dvh, 20px);
  min-height: 0;
  padding: clamp(14px, 2.4dvh, 26px) clamp(16px, 2vw, 28px);
}
.l-title {
  margin: 0;
  font-size: clamp(1.2rem, 3.4dvh, 2rem);
}
.l-players {
  position: relative;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(var(--min, 90px), 1fr));
  gap: clamp(8px, 1.4dvh, 14px);
  align-content: start;
  flex: 0 1 auto;
  min-height: 0;
  overflow-y: auto;
  /* Marge pour que la bordure d'or du chef ne soit pas rognée par la zone défilante. */
  padding: 5px;
  margin: -5px;
}
.l-player {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: clamp(6px, 1.2dvh, 14px) 4px 8px;
  border: 1px solid var(--border);
  border-radius: 18px;
  background: var(--glass);
}
.l-player.off {
  opacity: 0.5;
}
/* Le chef de partie : bordure d'or (la couronne se voyait mal, coupée par le bord de la tuile). */
.l-player.lead {
  border-color: var(--gold);
  background: rgba(255, 201, 77, 0.1);
  box-shadow: 0 0 0 2px var(--gold), 0 0 4px 2px rgba(255, 201, 77, 0.35);
}
.l-pname {
  max-width: 100%;
  font-size: clamp(0.9rem, 2.1dvh, 1.3rem);
}
.l-kick {
  position: absolute;
  top: 4px;
  left: 4px;
  opacity: 0;
  transition: opacity 0.2s ease;
}
.l-player:hover .l-kick,
.l-kick:focus-visible {
  opacity: 0.8;
}
/* Emplacement libre : tuile et avatar en pointillés, discrets. */
.l-free {
  border-style: dashed;
  background: transparent;
  color: rgba(255, 255, 255, 0.3);
}
.l-ghost {
  display: grid;
  place-items: center;
  border: 2px dashed rgba(255, 255, 255, 0.22);
  border-radius: 50%;
}

.l-head {
  display: flex;
  align-items: center;
  gap: 14px;
}
.l-prep {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.l-sub {
  font-size: clamp(0.8rem, 1.8dvh, 1.05rem);
}
.l-chips {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.l-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.l-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 0.5em 1em;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--glass);
  font-size: clamp(0.85rem, 1.9dvh, 1.15rem);
  font-weight: 600;
  white-space: nowrap;
}
.l-pill.off {
  color: rgba(255, 255, 255, 0.5);
}
.l-launch {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 18px;
  margin-top: clamp(4px, 1.5dvh, 14px);
}
.l-count {
  font-size: 0.95rem;
}

@keyframes l-drop {
  from {
    opacity: 0;
    transform: translateY(-28px) rotate(-6deg);
  }
}
.l-pop-enter-active {
  transition: all 0.45s cubic-bezier(0.2, 1.4, 0.4, 1);
}
.l-pop-enter-from {
  opacity: 0;
  transform: scale(0.5);
}
.l-pop-leave-active {
  transition: all 0.25s ease;
  position: absolute;
}
.l-pop-leave-to {
  opacity: 0;
  transform: scale(0.7);
}

/*
 * Large : le cadre garde toute la largeur, QR code et infos collés à gauche, alignés sur les panneaux du dessous.
 * Sur grand écran (télé), tout grandit avec la hauteur de la fenêtre ; en dessous de 900 px (tablette en
 * portrait), les tailles de base ci-dessus restent inchangées.
 */
@media (min-width: 900px) {
  .l-join {
    justify-content: start;
    padding-inline: clamp(16px, 2vw, 28px);
  }
  .l-qr img {
    width: clamp(110px, calc(21dvh + max(0px, 100dvh - 720px) * 0.16), 340px);
  }
  .l-qr-label {
    font-size: clamp(0.8rem, 1.7dvh, 1.7rem);
  }
  .l-how {
    max-width: clamp(440px, 28vw, 700px);
  }
  .l-how-title {
    font-size: clamp(1.3rem, 3.4dvh, 3.2rem);
  }
  .l-how p {
    font-size: clamp(0.9rem, 2dvh, 1.8rem);
  }
  .l-url {
    font-size: clamp(1rem, 2.3dvh, 2.1rem);
  }
  .l-title {
    font-size: clamp(1.2rem, 3.4dvh, 3.2rem);
  }
  .l-pname {
    font-size: clamp(0.9rem, 2.1dvh, 2rem);
  }
  .l-sub {
    font-size: clamp(0.8rem, 1.8dvh, 1.6rem);
  }
  .l-pill {
    font-size: clamp(0.85rem, 1.9dvh, 1.8rem);
  }
  .l-count {
    font-size: clamp(0.95rem, 1.9dvh, 1.6rem);
  }
  .l-players {
    gap: clamp(8px, 1.4dvh, 22px);
  }
  .l-player {
    padding: clamp(6px, 1.2dvh, 22px) 4px clamp(8px, 1dvh, 16px);
  }
  .l-panel {
    gap: clamp(10px, 2dvh, 34px);
    padding: clamp(14px, 2.4dvh, 40px) clamp(16px, 2vw, 40px);
  }
  /* Le bouton grandit avec l'écran (56 px à 720 de haut). */
  .l-start {
    --v-btn-height: clamp(56px, 7.8dvh, 96px);
    padding-inline: clamp(24px, 2.4dvh, 44px) !important;
    font-size: clamp(1rem, 2.2dvh, 1.9rem) !important;
  }
}
/* Écran large (télé, PC) : tout tient dans la hauteur, les deux panneaux se partagent la place restante. */
@media (min-width: 900px) and (min-height: 660px) {
  .l-lobby {
    height: 100%;
  }
  .l-cols {
    flex: 0 1 auto;
    min-height: 0;
  }
  /* Dix joueurs au plus : deux rangées de cinq, comme sur Jackbox. */
  .l-players {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
}
/* Écran étroit : un panneau sous l'autre, la page défile. */
@media (max-width: 899px) {
  /* Étroit (tablette en portrait) : le QR code en haut, le code dessous, puis le texte, tous centrés. */
  .l-join {
    display: flex;
    flex-direction: column;
    flex-wrap: nowrap;
    gap: 14px 20px;
    text-align: center;
  }
  .l-code-block {
    display: block;
  }
  .l-tile {
    width: clamp(38px, 8vw, 60px);
    height: clamp(50px, 10.4vw, 78px);
    font-size: clamp(1.6rem, 4.6vw, 2.6rem);
  }
  .l-how {
    align-self: center;
    align-items: center;
    max-width: 460px;
    text-align: center;
  }
  .l-cols {
    grid-template-columns: minmax(0, 1fr);
    grid-auto-rows: auto;
  }
  .l-players {
    overflow: visible;
  }
}
</style>
