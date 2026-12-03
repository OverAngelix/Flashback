import { createRouter, createWebHistory } from "vue-router";
import AdminView from "@/views/AdminView.vue";
import CampaignView from "@/views/CampaignView.vue";
import AccountView from "@/views/AccountView.vue";
import HomeView from "@/views/HomeView.vue";
import HostView from "@/views/HostView.vue";
import LeaderboardView from "@/views/LeaderboardView.vue";
import LegalView from "@/views/LegalView.vue";
import PlayView from "@/views/PlayView.vue";
import SettingsView from "@/views/SettingsView.vue";
import SoloPlayView from "@/views/SoloPlayView.vue";
import SoloView from "@/views/SoloView.vue";

export default createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", component: HomeView },
    { path: "/host", component: HostView },
    { path: "/play", component: PlayView },
    { path: "/settings", component: SettingsView },
    { path: "/solo", component: SoloView },
    { path: "/solo/campagne", component: CampaignView },
    { path: "/solo/play", component: SoloPlayView },
    { path: "/compte", component: AccountView },
    { path: "/classement", component: LeaderboardView },
    { path: "/legal", component: LegalView },
    // Administration en lecture seule : aucun lien n'y mène, identifiant et mot de passe du serveur.
    { path: "/administration-flashback", component: AdminView },
    // Lien direct vers une salle : /join/ABC234 pré-remplit le code.
    { path: "/join/:code", component: PlayView, props: true },
    { path: "/:rest(.*)*", redirect: "/" },
  ],
});
