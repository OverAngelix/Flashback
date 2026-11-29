<script setup lang="ts">
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import { AccountFailure, useAccount } from "@/account";
import BrandMark from "@/components/BrandMark.vue";
import { useSoloProgress } from "@/soloProgress";
import { MAX_NAME_LENGTH } from "@server/game/types";

const router = useRouter();
const account = useAccount();
const progress = useSoloProgress();

const mode = ref<"login" | "register">("login");
const pseudo = ref("");
const password = ref("");
const error = ref("");
const notice = ref("");
const showPassword = ref(false);

const registering = computed(() => mode.value === "register");

function plural(n: number, one: string, many: string) {
  return `${n} ${n > 1 ? many : one}`;
}

async function submit() {
  error.value = "";
  notice.value = "";
  try {
    const enter = registering.value ? account.register : account.login;
    const result = await enter(pseudo.value, password.value, progress);
    password.value = "";
    const parts: string[] = [];
    if (result.levels) parts.push(plural(result.levels, "niveau récupéré", "niveaux récupérés"));
    if (result.records) parts.push(plural(result.records, "record récupéré", "records récupérés"));
    notice.value = result.sent
      ? `Ta progression de ce navigateur a été reprise dans ton compte${parts.length ? ` (${parts.join(", ")} depuis ton compte)` : ""}.`
      : parts.length
        ? `Progression récupérée : ${parts.join(", ")}.`
        : "";
  } catch (e) {
    error.value = e instanceof AccountFailure ? e.message : "Une erreur est survenue.";
  }
}

async function logout() {
  await account.logout();
  notice.value = "";
}

// Suppression du compte : le mot de passe est redemandé.
const askDelete = ref(false);
const deletePassword = ref("");
const deleteError = ref("");
async function remove() {
  deleteError.value = "";
  try {
    await account.remove(deletePassword.value);
    askDelete.value = false;
    deletePassword.value = "";
    notice.value = "Compte supprimé. Ta progression reste dans ce navigateur.";
  } catch (e) {
    deleteError.value = e instanceof AccountFailure ? e.message : "Une erreur est survenue.";
  }
}
</script>

<!-- Compte facultatif : pseudo et mot de passe, sans adresse e-mail. -->
<template>
  <div class="account">
    <header class="head">
      <v-btn icon="mdi-arrow-left" class="btn-ghost" size="default" title="Retour" aria-label="Retour" data-testid="account-back" @click="router.back()" />
      <BrandMark class="mark" />
      <h1 class="display t-md">Compte</h1>
    </header>

    <section v-if="account.state.pseudo" class="panel glass" data-testid="account-profile">
      <div class="who">
        <v-icon icon="mdi-account-circle" size="48" />
        <div>
          <div class="display t-md" data-testid="account-pseudo">{{ account.state.pseudo }}</div>
          <div class="muted">Connecté. Tes parties solo comptent pour ton compte.</div>
        </div>
      </div>
      <p v-if="notice" class="notice" data-testid="account-notice">{{ notice }}</p>
      <div class="actions">
        <v-btn class="btn-primary" size="default" prepend-icon="mdi-trophy" to="/classement" data-testid="account-leaderboard">Classement</v-btn>
        <v-btn class="btn-ghost" size="default" prepend-icon="mdi-logout" data-testid="account-logout" @click="logout">Se déconnecter</v-btn>
        <v-btn class="btn-ghost" size="default" prepend-icon="mdi-delete" data-testid="account-delete" @click="askDelete = true">Supprimer mon compte</v-btn>
      </div>
    </section>

    <section v-else class="panel glass">
      <v-btn-toggle v-model="mode" mandatory divided color="primary" class="tabs" density="comfortable">
        <v-btn value="login" data-testid="account-tab-login">Connexion</v-btn>
        <v-btn value="register" data-testid="account-tab-register">Créer un compte</v-btn>
      </v-btn-toggle>

      <p class="muted intro">
        {{ registering ? "Un pseudo et un mot de passe suffisent : pas d'adresse e-mail. Ton pseudo apparaît au classement." : "Retrouve ta campagne et tes records." }}
        La progression déjà gagnée dans ce navigateur est reprise dans ton compte.
      </p>

      <form class="form" @submit.prevent="submit">
        <v-text-field
          v-model="pseudo"
          label="Pseudo"
          :maxlength="MAX_NAME_LENGTH"
          :counter="registering ? MAX_NAME_LENGTH : undefined"
          autocomplete="username"
          autocapitalize="off"
          :hint="registering ? 'De 3 à 16 caractères : lettres, chiffres, espaces, « _ », « - » et « . ».' : undefined"
          persistent-hint
          data-testid="account-pseudo-input"
        />
        <v-text-field
          v-model="password"
          label="Mot de passe"
          :type="showPassword ? 'text' : 'password'"
          :append-inner-icon="showPassword ? 'mdi-eye-off' : 'mdi-eye'"
          :autocomplete="registering ? 'new-password' : 'current-password'"
          :hint="registering ? 'Au moins 8 caractères. Il n\'est jamais conservé en clair. Il n\'y a pas d\'e-mail : en cas d\'oubli, contacte l\'éditeur pour le réinitialiser.' : undefined"
          persistent-hint
          data-testid="account-password-input"
          @click:append-inner="showPassword = !showPassword"
        />
        <v-alert v-if="error" type="error" variant="tonal" density="compact" data-testid="account-error">{{ error }}</v-alert>
        <v-btn type="submit" class="btn-primary" size="large" :loading="account.state.busy" :disabled="!pseudo || !password" data-testid="account-submit">
          {{ registering ? "Créer mon compte" : "Me connecter" }}
        </v-btn>
      </form>
    </section>

    <p v-if="!account.state.pseudo && !registering" class="muted foot">Mot de passe oublié ? Contacte l'éditeur (<router-link to="/legal#contact">Contact</router-link>) : il peut le réinitialiser.</p>
    <p class="muted foot">Ce que le jeu garde de ton compte est détaillé dans les <router-link to="/legal#confidentialite">mentions légales</router-link>.</p>

    <v-dialog v-model="askDelete" max-width="420">
      <div class="confirm glass" data-testid="account-delete-dialog">
        <div class="display t-md">Supprimer ton compte ?</div>
        <p class="muted">Ta campagne et tes records en ligne seront effacés, ainsi que ta place au classement. Ta progression locale reste dans ce navigateur.</p>
        <v-text-field v-model="deletePassword" label="Mot de passe" type="password" autocomplete="current-password" :error-messages="deleteError" data-testid="account-delete-password" />
        <div class="actions">
          <v-btn class="btn-ghost" size="default" @click="askDelete = false">Annuler</v-btn>
          <v-btn class="btn-danger" size="default" prepend-icon="mdi-delete" :disabled="!deletePassword" data-testid="account-delete-ok" @click="remove">Supprimer</v-btn>
        </div>
      </div>
    </v-dialog>
  </div>
</template>

<style scoped>
.account {
  display: flex;
  flex-direction: column;
  gap: 18px;
  max-width: 560px;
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
.panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px 22px;
}
.tabs {
  align-self: center;
}
.intro,
.foot {
  margin: 0;
  font-size: 0.92rem;
}
.form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.who {
  display: flex;
  align-items: center;
  gap: 14px;
}
.notice {
  margin: 0;
  padding: 10px 14px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--glass);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.confirm {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 20px 22px;
  background: rgba(24, 14, 48, 0.94);
}
.confirm p {
  margin: 0;
}
</style>
