<script setup lang="ts">
/**
 * Interrupteur d'un réglage de la salle (commentateur, suite automatique), dans le salon (écran hôte et
 * téléphone du chef) ; `compact` pour une ligne de boutons en cours de partie.
 */
defineProps<{
  value: boolean;
  icon: string;
  iconOff: string;
  label: string;
  /** Texte de l'état : « activé » / « coupé » par défaut. */
  onText?: string;
  offText?: string;
  /** Infobulle selon l'état. */
  titleOn: string;
  titleOff: string;
  beta?: boolean;
  compact?: boolean;
  testid: string;
}>();
const emit = defineEmits<{ toggle: [enabled: boolean] }>();
</script>

<template>
  <button
    type="button"
    role="switch"
    class="setting display"
    :class="{ on: value, compact }"
    :aria-checked="value"
    :title="value ? titleOn : titleOff"
    :data-testid="testid"
    @click="emit('toggle', !value)"
  >
    <v-icon :icon="value ? icon : iconOff" :size="compact ? 18 : 22" />
    <span>{{ label }}</span>
    <span class="state">{{ value ? (onText ?? "activé") : (offText ?? "coupé") }}</span>
    <span v-if="beta" class="beta">Bêta</span>
  </button>
</template>

<style scoped>
/* Sans .glass : son flou d'arrière-plan coûte cher sur téléphone (voir CategoryPicker). */
.setting {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 48px;
  padding: 0 18px;
  border: 1px solid var(--border);
  border-radius: 24px;
  background: var(--glass);
  color: inherit;
  font-size: 1.05rem;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.2s ease, box-shadow 0.2s ease, transform 0.1s ease;
}
.setting.compact {
  gap: 6px;
  height: 38px;
  padding: 0 14px;
  font-size: 0.92rem;
}
.setting:active {
  transform: scale(0.97);
}
.setting.on {
  border-color: transparent;
  background: var(--grad);
  box-shadow: 0 0 0 2px var(--pink), 0 8px 22px rgba(255, 61, 154, 0.3);
}
/* Même pastille que « Bientôt » du menu. */
.beta {
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--gold);
  color: #3a2600;
  font-size: 0.72rem;
}
.state {
  font-family: var(--font-body);
  font-size: 0.85rem;
  font-weight: 500;
  opacity: 0.8;
}
</style>
