<script setup lang="ts">
/** Commentateur de l'écran hôte (bêta), dans le salon (écran hôte et téléphone du chef). */
import SettingSwitch from "./SettingSwitch.vue";

defineProps<{ value: boolean; testid?: string; compact?: boolean }>();
const emit = defineEmits<{ toggle: [enabled: boolean] }>();
</script>

<template>
  <SettingSwitch
    :value="value"
    icon="mdi-microphone"
    icon-off="mdi-microphone-off"
    label="Commentateur"
    title-on="Couper le commentateur"
    title-off="Activer le commentateur"
    beta
    :compact="compact"
    :testid="testid ?? 'commentator'"
    @toggle="emit('toggle', $event)"
  />
</template>
