<script setup lang="ts">
/**
 * Suite automatique : la partie avance seule après chaque résultat et chaque récapitulatif. Dans le
 * salon (écran hôte et téléphone du chef), et sur l'écran hôte en cours de partie (`compact`), où elle
 * sert aussi de pause.
 */
import SettingSwitch from "./SettingSwitch.vue";

defineProps<{ value: boolean; testid?: string; compact?: boolean }>();
const emit = defineEmits<{ toggle: [enabled: boolean] }>();
</script>

<template>
  <SettingSwitch
    :value="value"
    icon="mdi-timer-play-outline"
    icon-off="mdi-timer-pause-outline"
    label="Suite auto"
    on-text="activée"
    off-text="coupée"
    title-on="Couper la suite automatique : il faudra appuyer sur « Continuer »"
    title-off="La partie avancera seule après chaque résultat"
    :compact="compact"
    :testid="testid ?? 'auto-advance'"
    @toggle="emit('toggle', $event)"
  />
</template>
