<script setup lang="ts">
import { computed } from "vue";
import { useRouter } from "vue-router";
import { useAccount } from "@/account";

/**
 * Avertit que la session du compte a expiré (jeton refusé par le serveur) : sans elle, une partie
 * solo ne serait pas inscrite au compte. Le joueur se reconnecte ou continue sans compte.
 */
const account = useAccount();
const router = useRouter();

const open = computed({
  get: () => account.state.expired,
  set: (v) => {
    if (!v) account.dismissExpired();
  },
});

async function login() {
  account.dismissExpired();
  await router.push("/compte");
}
</script>

<template>
  <v-dialog v-model="open" max-width="440">
    <div class="expired glass" data-testid="session-expired">
      <v-icon icon="mdi-account-clock" size="48" />
      <div class="display t-md grad-text">Session expirée</div>
      <p class="muted">Tu as été déconnecté de ton compte. Ta progression et tes records ne sont plus enregistrés tant que tu ne t'es pas reconnecté.</p>
      <div class="actions">
        <v-btn class="btn-primary" size="large" prepend-icon="mdi-account" data-testid="session-expired-login" @click="login">Me reconnecter</v-btn>
        <v-btn class="btn-ghost" size="default" data-testid="session-expired-close" @click="open = false">Continuer sans compte</v-btn>
      </div>
    </div>
  </v-dialog>
</template>

<style scoped>
.expired {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: clamp(16px, 3dvh, 26px) 22px;
  text-align: center;
  /* La boîte flotte au-dessus d'un fond animé : plus opaque que le verre habituel. */
  background: rgba(24, 14, 48, 0.95);
}
.expired p {
  margin: 0;
}
.actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
}
</style>
