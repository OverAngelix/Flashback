<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { audio, extractSnapshot, fadeOutExtract, playExtract, stopExtract, unlockAudio } from "@/audio";
import DiscoBall from "@/components/DiscoBall.vue";
import AutoAdvanceToggle from "@/components/AutoAdvanceToggle.vue";
import AvatarBadge from "@/components/AvatarBadge.vue";
import BrandMark from "@/components/BrandMark.vue";
import ConfirmDialog from "@/components/ConfirmDialog.vue";
import Equalizer from "@/components/Equalizer.vue";
import ExtractRing from "@/components/ExtractRing.vue";
import HostLobby from "@/components/HostLobby.vue";
import MusicLoader from "@/components/MusicLoader.vue";
import PlayersBar from "@/components/PlayersBar.vue";
import RecapPanel from "@/components/RecapPanel.vue";
import RevealPanel from "@/components/RevealPanel.vue";
import TimelineStrip from "@/components/TimelineStrip.vue";
import VinylDisc from "@/components/VinylDisc.vue";
import { useAutoAdvance, withCountdown } from "@/composables/useAutoAdvance";
import { useCommentator } from "@/composables/useCommentator";
import { useControls } from "@/composables/useControls";
import { useGame } from "@/composables/useGame";
import { useRevealDelay } from "@/composables/useRevealDelay";
import { useWakeLock } from "@/composables/useWakeLock";
import { extractClock, formatSeconds } from "@/extractClock";
import { joinBase, joinLink } from "@/joinUrl";
import { qrDataUrl } from "@/qr";

const router = useRouter();
const { connection, view, active } = useGame();
const { setAutoAdvance, advance, skipTurn, replay } = useControls();
const revealReady = useRevealDelay();
/** Secondes avant la suite automatique (révélation, récapitulatif), null si elle est coupée. */
const autoSeconds = useAutoAdvance();
// La télé ou le PC affiche le code puis la partie : il ne doit pas se mettre en veille entre deux gestes.
useWakeLock(() => !!view.value);
useCommentator(view);

const joinUrls = ref<string[]>([]);
const lastAudioUrl = ref<string>();
let offAudio: (() => void) | undefined;

function onKey(e: KeyboardEvent) {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    if (revealReady.value) advance();
  }
}

onMounted(async () => {
  // Une salle se crée depuis le menu (« Héberger »), dont le clic débloque aussi le son. Un rechargement
  // reprend la partie mémorisée ; sans rien de tout cela, on revient au menu.
  if (!connection.state.session && connection.state.status === "idle" && !connection.resume()) {
    await router.replace("/");
    return;
  }
  offAudio = connection.onAudioPlay((url) => {
    lastAudioUrl.value = url;
    extractTurn = turnKey.value;
    playExtract(url);
  });
  window.addEventListener("keydown", onKey);
  try {
    const res = await fetch("/api/network");
    joinUrls.value = ((await res.json()) as { urls: string[] }).urls;
  } catch {
    joinUrls.value = [];
  }
});
onUnmounted(() => {
  offAudio?.();
  stopExtract();
  window.removeEventListener("keydown", onKey);
});

/** Adresse que les téléphones peuvent joindre (jamais localhost) : texte à taper et QR code. */
const base = computed(() => joinBase(location, joinUrls.value));
const joinUrl = computed(() => `${base.value}/play`);
const qrLink = computed(() => (view.value ? joinLink(base.value, view.value.code) : null));
const qr = ref<string>();
watch(
  qrLink,
  async (link) => {
    qr.value = link ? await qrDataUrl(link) : undefined;
  },
  { immediate: true },
);

/** Où en est le tour : avant l'écoute, pendant l'extrait, puis pendant que le joueur place son titre. */
const status = computed(() => {
  const name = active.value?.name ?? "";
  if (!view.value?.listened) return `${name}, lance l'extrait depuis ton écran`;
  if (audio.loading) return "Chargement de l'extrait…";
  return audio.playing ? "Écoute…" : `${name} place le titre dans sa frise`;
});

/** Anneau autour du disque : vide avant l'écoute, qui tourne pendant le chargement, puis plein à la fin. */
const clock = computed(() => extractClock(audio.position, audio.duration));
const ringProgress = computed(() => (!view.value?.listened ? 0 : audio.loading ? null : clock.value.progress));

/**
 * Les téléphones affichent le même chrono : à chaque démarrage ou arrêt de la lecture (fin, attente du
 * réseau), l'écran dit au serveur où en est l'extrait. Le serveur ignore ce qui ne concerne pas l'écoute en cours.
 */
watch(
  () => audio.playing && !audio.loading,
  (playing) => {
    if (view.value?.phase !== "awaiting-placement" || !view.value.listened) return;
    connection.send({ type: "host:extract", ...extractSnapshot(), playing });
  },
);

/**
 * Récapitulatif et fin : tout tient dans la hauteur de l'écran, bouton compris ; les frises défilent
 * toutes seules dans le panneau quand il y a beaucoup de joueurs.
 */
const fitScreen = computed(() => view.value?.phase === "round-recap" || view.value?.phase === "finished");

/** Change à chaque phase et à chaque tour : déclenche la transition entre écrans. */
const stageKey = computed(() => (view.value ? `${view.value.phase}-${view.value.round}-${view.value.activePlayerId}` : "loading"));

function reactivateSound() {
  unlockAudio();
  if (lastAudioUrl.value) playExtract(lastAudioUrl.value);
}
/** Quitter l'écran met fin à la partie pour tous : confirmation dès qu'il y a des joueurs. */
const askLeave = ref(false);
function requestLeave() {
  if (view.value && view.value.phase !== "finished" && view.value.players.length > 0) askLeave.value = true;
  else leave();
}
function leave() {
  connection.leave();
  router.push("/");
}

/**
 * L'extrait appartient au tour pendant lequel il a été lancé. Dès qu'on en sort (joueur suivant,
 * récapitulatif, fin de partie, départ du joueur actif), il s'éteint en une seconde.
 */
const turnKey = computed(() => {
  const v = view.value;
  return v && (v.phase === "awaiting-placement" || v.phase === "reveal") ? `${v.round}-${v.activePlayerId}` : null;
});
let extractTurn: string | null = null;
watch(turnKey, (key) => {
  if (extractTurn === null || key === extractTurn) return;
  extractTurn = null;
  fadeOutExtract(1000);
});
</script>

<template>
  <div class="host" :class="{ fit: fitScreen, lobby: view?.phase === 'lobby' }" @click="audio.blocked && reactivateSound()">
    <header class="top">
      <div class="brand"><BrandMark class="mark" /><span class="display">Flashback</span></div>
      <v-btn v-if="view" icon="mdi-exit-to-app" class="btn-ghost" size="default" title="Mettre fin à la partie" data-testid="host-leave" @click.stop="requestLeave" />
    </header>
    <ConfirmDialog
      v-model="askLeave"
      title="Mettre fin à la partie ?"
      text="La partie s'arrête pour tout le monde : les joueurs reviennent à l'accueil."
      confirm-label="Mettre fin"
      testid="host-leave-confirm"
      @confirm="leave"
    />

    <v-alert v-if="audio.blocked" type="warning" variant="flat" icon="mdi-volume-off" class="mb-4 sound-alert">Touche l'écran pour activer le son.</v-alert>
    <v-alert v-if="connection.state.status === 'reconnecting'" type="warning" variant="tonal" class="mb-4">Connexion au serveur perdue, nouvelle tentative…</v-alert>

    <Transition name="phase" mode="out-in">
      <div :key="stageKey" class="stage">
        <div v-if="!view" class="loading">
          <MusicLoader :size="110" />
          <div class="muted">Création de la salle…</div>
        </div>

        <!-- Salon : la télé ne règle rien, le chef de partie pilote depuis son téléphone -->
        <HostLobby v-else-if="view.phase === 'lobby'" :view="view" :qr="qr" :qr-link="qrLink" :join-url="joinUrl" />

        <!-- Un joueur écoute et place son titre -->
        <section v-else-if="view.phase === 'awaiting-placement' && active" class="turn">
          <PlayersBar :players="view.players" :active-id="view.activePlayerId" :leader-id="view.leaderId" groove :guessed-ids="view.grooveGuessIds" />
          <div class="spotlight">
            <ExtractRing :progress="ringProgress" :size="270" :thickness="7" data-testid="extract-ring">
              <VinylDisc :size="240" :spinning="audio.playing" />
            </ExtractRing>
            <div class="info">
              <div class="who">
                <AvatarBadge :avatar="active.avatar" :size="84" />
                <div>
                  <div class="muted">Tour {{ view.round }}</div>
                  <div class="display t-lg">{{ active.name }}</div>
                </div>
              </div>
              <div class="status display t-md" data-testid="turn-status">{{ status }}</div>
              <div class="eq-row">
                <Equalizer :active="audio.playing" />
                <span v-if="audio.playing" class="h-clock display" data-testid="extract-clock">{{ formatSeconds(clock.remaining) }}</span>
                <span class="muted">{{ view.listened ? "Une seule écoute par tour." : "Une seule écoute : bien écouter !" }}</span>
              </div>
              <div class="groove-hint" data-testid="groove-hint">
                <DiscoBall :size="30" />
                <span>
                  Les autres : placez aussi ce titre dans cette frise depuis votre écran, avant {{ active.name }}, pour un point groove.
                  <strong v-if="view.grooveGuessIds.length">{{ view.grooveGuessIds.length }}/{{ view.players.length - 1 }} ont placé.</strong>
                </span>
              </div>
            </div>
          </div>
          <TimelineStrip :cards="active.timeline" />
          <v-alert v-if="!active.connected" type="warning" variant="tonal">
            {{ active.name }} est déconnecté.
            <template #append><v-btn class="btn-ghost" size="small" @click="skipTurn">Passer son tour</v-btn></template>
          </v-alert>
        </section>

        <!-- Révélation -->
        <section v-else-if="view.phase === 'reveal'" class="h-reveal">
          <PlayersBar :players="view.players" :active-id="view.activePlayerId" :leader-id="view.leaderId" groove />
          <RevealPanel :view="view" />
          <div class="next-row">
            <v-btn class="btn-primary" size="x-large" append-icon="mdi-arrow-right" :disabled="!revealReady" data-testid="advance" @click="advance">{{ withCountdown("Continuer", autoSeconds) }}</v-btn>
            <AutoAdvanceToggle :value="view.autoAdvance" compact testid="auto-advance-live" @toggle="setAutoAdvance" />
            <span class="muted">Entrée ou Espace · le chef de partie peut aussi continuer depuis son écran</span>
          </div>
        </section>

        <!-- Récapitulatif de fin de tour -->
        <section v-else-if="view.phase === 'round-recap'" class="h-recap">
          <RecapPanel :view="view" fill />
          <div class="next-row">
            <v-btn class="btn-primary" size="x-large" append-icon="mdi-arrow-right" data-testid="advance" @click="advance">{{ withCountdown("Tour suivant", autoSeconds) }}</v-btn>
            <AutoAdvanceToggle :value="view.autoAdvance" compact testid="auto-advance-live" @toggle="setAutoAdvance" />
          </div>
        </section>

        <!-- Fin de partie -->
        <section v-else-if="view.phase === 'finished'" class="h-recap">
          <RecapPanel :view="view" final fill />
          <div class="next-row">
            <v-btn class="btn-primary" size="x-large" prepend-icon="mdi-replay" data-testid="replay" @click="replay">Rejouer avec les mêmes joueurs</v-btn>
            <v-btn class="btn-ghost" size="x-large" prepend-icon="mdi-home" data-testid="host-home" @click="leave">Retour au menu</v-btn>
          </div>
        </section>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.host {
  min-height: 100dvh;
  padding: 20px clamp(16px, 3vw, 44px) 40px;
}
.host.fit {
  display: flex;
  flex-direction: column;
  height: 100dvh;
  padding-bottom: 20px;
  overflow: hidden;
}
.fit .stage,
.fit .h-recap {
  flex: 1;
  min-height: 0;
}
/* Salon sur grand écran : tout tient dans la hauteur, sans défilement ; en dessous, la page défile. */
@media (min-width: 900px) and (min-height: 660px) {
  .host.lobby {
    display: flex;
    flex-direction: column;
    height: 100dvh;
    padding-bottom: 20px;
    overflow: hidden;
  }
  .lobby .stage {
    flex: 1;
    min-height: 0;
  }
}
.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 1.5rem;
}
.mark {
  width: 34px;
  height: 34px;
}
.sound-alert {
  font-family: var(--font-display);
  font-size: 1.2rem;
}
.stage {
  display: flex;
  flex-direction: column;
  gap: 22px;
}
.loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
  padding: 12vh 0;
}

.next-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 18px;
}

/* Tour */
.turn {
  display: flex;
  flex-direction: column;
  gap: 24px;
}
.spotlight {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: clamp(24px, 5vw, 64px);
}
.info {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 18px;
  min-width: 280px;
}
.who {
  display: flex;
  align-items: center;
  gap: 18px;
}
.status {
  line-height: 1.2;
}
.eq-row {
  display: flex;
  align-items: center;
  gap: 14px;
}
.h-clock {
  min-width: 2.6em;
  font-size: 1.6rem;
  font-variant-numeric: tabular-nums;
}
.groove-hint {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  max-width: 620px;
  font-size: 1.05rem;
  line-height: 1.35;
}
.groove-hint strong {
  color: var(--gold);
}
.h-reveal,
.h-recap {
  display: flex;
  flex-direction: column;
  gap: 22px;
}
</style>
