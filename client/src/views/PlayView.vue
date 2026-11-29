<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import AutoAdvanceToggle from "@/components/AutoAdvanceToggle.vue";
import AvatarBadge from "@/components/AvatarBadge.vue";
import CommentatorToggle from "@/components/CommentatorToggle.vue";
import CategoryPicker from "@/components/CategoryPicker.vue";
import GoalPicker from "@/components/GoalPicker.vue";
import ConfirmDialog from "@/components/ConfirmDialog.vue";
import CopyLinkButton from "@/components/CopyLinkButton.vue";
import MusicLoader from "@/components/MusicLoader.vue";
import PlayGroove from "@/components/PlayGroove.vue";
import PlayJoin from "@/components/PlayJoin.vue";
import PlayTurn from "@/components/PlayTurn.vue";
import PlayersBar from "@/components/PlayersBar.vue";
import RecapPanel from "@/components/RecapPanel.vue";
import RevealPanel from "@/components/RevealPanel.vue";
import RotateOverlay from "@/components/RotateOverlay.vue";
import { useAutoAdvance, withCountdown } from "@/composables/useAutoAdvance";
import { useControls } from "@/composables/useControls";
import { useGame } from "@/composables/useGame";
import { usePortraitPhone } from "@/composables/useOrientation";
import { useRevealDelay } from "@/composables/useRevealDelay";
import { useWakeLock } from "@/composables/useWakeLock";
import { joinLink } from "@/joinUrl";

const props = defineProps<{ code?: string }>();

const router = useRouter();
const { connection, view, me, active, isMyTurn } = useGame();
const { chosen, isLeader, leader, canStart, startBlocker, toggleCategory, clearCategories, setCardsToWin, setCommentator, setAutoAdvance, start, advance, skipTurn, replay } = useControls();
const revealReady = useRevealDelay();
const autoSeconds = useAutoAdvance();
/** Ce que voient les joueurs qui ne pilotent pas, après un résultat ou un récapitulatif. */
const waitNote = computed(() => (autoSeconds.value === null ? "En attente de la suite…" : `Suite dans ${autoSeconds.value} s…`));
/** Le téléphone a déjà ouvert la page sur une adresse joignable par les autres (réseau local ou domaine). */
const origin = location.origin;
const portrait = usePortraitPhone();
// Un téléphone posé pendant le tour des autres ne doit pas se verrouiller (salon compris : le chef y règle la partie).
useWakeLock(() => !!view.value && !!me.value && view.value.phase !== "finished");

onMounted(() => {
  // Un lien /join/CODE vers une autre salle l'emporte sur une ancienne session mémorisée.
  const wanted = props.code?.toUpperCase();
  const current = connection.state.session;
  if (wanted && current && current.code !== wanted) connection.leave();
  else if (!current) connection.resume();
});

// Une partie solo reprise depuis le menu (rechargement) a son propre écran.
watch(view, (v) => v?.solo && void router.replace("/solo/play"), { immediate: true });

// En partie, le téléphone doit être en paysage ; le salon et la saisie du nom restent possibles en portrait.
const inGame = computed(() => !!view.value && view.value.phase !== "lobby");
const stageKey = computed(() => (view.value ? `${view.value.phase}-${view.value.round}-${view.value.activePlayerId}` : "loading"));

/** Pendant la partie, quitter retire le joueur et sa frise : on demande confirmation. */
const canLeaveInGame = computed(() => inGame.value && view.value?.phase !== "finished");
const askLeave = ref(false);

function leave() {
  connection.leave();
  router.push("/");
}
</script>

<template>
  <div class="screen">
    <RotateOverlay v-if="portrait && inGame" />

    <template v-if="canLeaveInGame && me">
      <v-btn icon="mdi-exit-to-app" class="btn-ghost exit" size="small" title="Quitter la partie" aria-label="Quitter la partie" data-testid="leave-game" @click="askLeave = true" />
      <ConfirmDialog
        v-model="askLeave"
        title="Quitter la partie ?"
        text="Ta frise sera perdue et tu ne pourras pas revenir dans cette partie. Les autres continuent sans toi."
        confirm-label="Quitter"
        testid="leave-confirm"
        @confirm="leave"
      />
    </template>

    <PlayJoin v-if="!connection.state.session" :initial-code="code" />

    <div v-else-if="!view || !me" class="loading">
      <MusicLoader :size="96" />
      <div class="muted">Connexion à la partie…</div>
    </div>

    <Transition v-else name="phase" mode="out-in">
      <div :key="stageKey" class="play" :class="{ 'in-game': canLeaveInGame }">
        <div v-if="connection.state.status === 'reconnecting'" class="reconnect glass"><MusicLoader :size="22" /> Reconnexion…</div>

        <!-- Salon -->
        <section v-if="view.phase === 'lobby'" class="p-lobby">
          <header class="me-head">
            <AvatarBadge :avatar="me.avatar" :size="76" :leader="isLeader" />
            <div class="min-width-0">
              <div class="display t-md text-truncate">{{ me.name }}</div>
              <div class="muted">Partie <span class="display">{{ view.code }}</span></div>
            </div>
            <CopyLinkButton :link="joinLink(origin, view.code)" size="small" testid="player-copy-link" class="p-copy" />
          </header>

          <template v-if="isLeader">
            <div class="banner glass" data-testid="leader-banner">
              <v-icon icon="mdi-crown" color="warning" size="28" />
              <div>
                <div class="display">Tu es le chef de partie</div>
                <div class="muted small">Choisis les catégories, le nombre de cartes, le commentateur et la suite auto, puis lance la partie quand tout le monde est là.</div>
              </div>
            </div>
            <CategoryPicker :categories="view.availableCategories" :chosen="chosen" testid-prefix="leader-category" @toggle="toggleCategory" @clear="clearCategories" />
            <div class="muted label">Cartes pour gagner</div>
            <GoalPicker :value="view.cardsToWin" testid-prefix="leader-goal" @pick="setCardsToWin" />
            <div class="p-settings">
              <CommentatorToggle :value="view.commentator" testid="leader-commentator" @toggle="setCommentator" />
              <AutoAdvanceToggle :value="view.autoAdvance" testid="leader-auto-advance" @toggle="setAutoAdvance" />
            </div>
            <v-btn class="btn-success w-100" size="x-large" prepend-icon="mdi-play" :disabled="!canStart" data-testid="leader-start" @click="start">Lancer la partie</v-btn>
            <div class="muted small text-center" data-testid="leader-track-count">{{ startBlocker ?? `${view.trackCount} titres dans le paquet` }}</div>
          </template>
          <div v-else class="wait glass" data-testid="wait">
            <MusicLoader :size="56" />
            <div>
              <div class="display">En attente du lancement…</div>
              <div v-if="leader" class="muted small">{{ leader.name }} lance la partie.</div>
              <div class="muted small" data-testid="goal-info">Premier à {{ view.cardsToWin }} cartes</div>
            </div>
          </div>

          <div class="muted label">Joueurs ({{ view.players.length }})</div>
          <PlayersBar :players="view.players" :leader-id="view.leaderId" compact no-count />
          <v-btn class="btn-ghost" size="default" prepend-icon="mdi-exit-to-app" @click="leave">Quitter</v-btn>
        </section>

        <!-- Mon tour -->
        <PlayTurn v-else-if="view.phase === 'awaiting-placement' && isMyTurn" :me="me" :listened="view.listened" :leader="isLeader" :groove-count="view.grooveGuessIds.length" />

        <!-- Le tour d'un autre : sa frise, pour la placer avant lui (point groove) -->
        <PlayGroove
          v-else-if="view.phase === 'awaiting-placement' && active"
          :me="me"
          :active="active"
          :listened="view.listened"
          :guessed="view.grooveGuessIds.includes(me.id)"
          :leader="isLeader"
          @skip="skipTurn"
        />

        <!-- Révélation : le chef peut continuer depuis son téléphone -->
        <section v-else-if="view.phase === 'reveal'" class="p-reveal">
          <RevealPanel :view="view" compact :viewer-id="me.id" :note="isLeader ? undefined : waitNote">
            <template #action>
              <v-btn v-if="isLeader" class="btn-primary" size="default" append-icon="mdi-arrow-right" :disabled="!revealReady" data-testid="leader-advance" @click="advance">{{ withCountdown("Continuer", autoSeconds) }}</v-btn>
            </template>
          </RevealPanel>
        </section>

        <section v-else-if="view.phase === 'round-recap'" class="p-recap">
          <RecapPanel :view="view" :viewer-id="me.id" />
          <v-btn v-if="isLeader" class="btn-primary w-100" size="x-large" append-icon="mdi-arrow-right" data-testid="leader-advance" @click="advance">{{ withCountdown("Tour suivant", autoSeconds) }}</v-btn>
          <div v-else class="muted text-center small" data-testid="recap-wait">{{ waitNote }}</div>
        </section>

        <section v-else-if="view.phase === 'finished'" class="p-recap">
          <RecapPanel :view="view" final :viewer-id="me.id" />
          <div class="p-end">
            <v-btn v-if="isLeader" class="btn-primary" prepend-icon="mdi-replay" data-testid="leader-replay" @click="replay">Rejouer avec les mêmes joueurs</v-btn>
            <v-btn :class="isLeader ? 'btn-ghost' : 'btn-primary'" prepend-icon="mdi-home" data-testid="player-home" @click="leave">Retour à l'accueil</v-btn>
          </div>
          <div v-if="!isLeader && leader" class="muted text-center small" data-testid="replay-wait">{{ leader.name }} peut relancer une partie avec les mêmes joueurs.</div>
        </section>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
/* Les interrupteurs gardent leur taille : pleine largeur, ils ressembleraient au bouton de lancement. */
.p-settings {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  padding: 24vh 16px 0;
}
.play {
  position: relative;
}
/* Toujours accessible pendant la partie, dans le coin laissé libre par chaque écran. */
.exit.v-btn {
  position: fixed;
  top: 8px;
  right: 8px;
  z-index: 50;
}
.reconnect {
  position: fixed;
  top: 10px;
  left: 50%;
  z-index: 100;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 14px;
  border-radius: 999px;
  transform: translateX(-50%);
  font-size: 0.85rem;
}
.p-lobby,
.p-reveal,
.p-recap {
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-width: 920px;
  margin: 0 auto;
  padding: 16px;
}
.p-reveal {
  /* Sur un PC, la frise a la place de s'étaler au lieu de défiler ; le tout est centré dans l'écran. */
  max-width: 1400px;
  min-height: 100dvh;
  justify-content: center;
  gap: 6px;
  padding: 10px 12px;
}
/* Récapitulatif et fin de partie : centrés au milieu de l'écran, en hauteur aussi. */
.p-recap {
  min-height: 100dvh;
  justify-content: center;
}
/* Marge symétrique de celle du bouton Quitter, pour un centrage exact. */
.in-game > .p-recap {
  padding-left: 56px;
}
.in-game > section {
  padding-right: 56px;
}
.me-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
  padding-top: 18px;
}
.p-copy {
  flex-shrink: 0;
  margin-left: auto;
}
.banner,
.wait {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 18px;
}
.banner {
  background: linear-gradient(135deg, rgba(255, 201, 77, 0.18), rgba(255, 61, 154, 0.14));
}
.small {
  font-size: 0.9rem;
}
.p-end {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}
.label {
  margin-top: 4px;
}
</style>
