<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch, watchEffect } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppBackground from "@/components/AppBackground.vue";
import NewsDialog from "@/components/NewsDialog.vue";
import SessionExpiredDialog from "@/components/SessionExpiredDialog.vue";
import SplashScreen from "@/components/SplashScreen.vue";
import { useAccount } from "@/account";
import { menuMusic } from "@/menuMusic";
import { useConnection } from "@/net/connection";
import { useSettings } from "@/settings";

const connection = useConnection();
const route = useRoute();
const router = useRouter();
const settings = useSettings();

const error = computed({
  get: () => connection.state.error?.message ?? null,
  set: (v) => {
    if (v === null) connection.clearError();
  },
});

// Un téléphone qui se réveille doit se reconnecter tout de suite plutôt qu'attendre le prochain essai.
const onVisible = () => document.visibilityState === "visible" && connection.wake();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Écran de démarrage : visible au moins un instant, le temps de charger les polices. */
const booting = ref(settings.splash && !new URLSearchParams(location.search).has("nosplash"));

// La musique joue dans les menus, le salon de l'écran hôte et celui du solo, jamais en partie.
// Une manette d'une partie à plusieurs reste toujours muette, formulaire pour rejoindre compris :
// c'est l'écran hôte qui joue la musique (dix téléphones dans la pièce, sinon dix musiques).
const quiet = computed(() => {
  if (route.path === "/play" || route.path.startsWith("/join/") || route.path === "/administration-flashback") return true;
  const view = connection.state.view;
  if (!view || !["/host", "/solo/play"].includes(route.path)) return false;
  return view.phase !== "lobby";
});
watchEffect(() => {
  if (settings.music && !quiet.value) menuMusic.start(settings.musicVolume);
  else menuMusic.stop();
});
watch(() => settings.musicVolume, (v) => menuMusic.setVolume(v));
watchEffect(() => document.documentElement.classList.toggle("reduce-motion", settings.reducedMotion));

onMounted(async () => {
  document.addEventListener("visibilitychange", onVisible);
  // Le jeton du compte a-t-il expiré depuis la dernière visite ?
  void useAccount().check();
  // Page rechargée en cours de partie : on reprend là où on était.
  const resumed = connection.resume();
  if (resumed && route.path === "/") {
    await router.replace(connection.state.session?.role === "host" ? "/host" : "/play");
  }
  if (booting.value) {
    await Promise.all([sleep(resumed ? 700 : 1700), Promise.race([document.fonts?.ready, sleep(2500)])]);
    booting.value = false;
  }
});
onUnmounted(() => document.removeEventListener("visibilitychange", onVisible));
</script>

<template>
  <v-app>
    <AppBackground />
    <v-main>
      <router-view v-slot="{ Component }">
        <Transition name="page" mode="out-in">
          <component :is="Component" />
        </Transition>
      </router-view>
    </v-main>
    <!-- Nouveautés : sur le menu, une fois l'écran de démarrage parti. -->
    <NewsDialog v-if="!booting && route.path === '/'" />
    <SessionExpiredDialog v-if="!booting" />
    <Transition name="splash">
      <SplashScreen v-if="booting" data-testid="splash" />
    </Transition>
    <v-snackbar :model-value="error !== null" color="error" :timeout="4500" location="top" rounded="pill" @update:model-value="error = null">
      {{ error }}
    </v-snackbar>
  </v-app>
</template>

<style>
.splash-leave-active {
  transition: opacity 0.6s ease, transform 0.6s ease;
}
.splash-leave-to {
  opacity: 0;
  transform: scale(1.04);
}
</style>
