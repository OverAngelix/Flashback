<script setup lang="ts">
import { computed } from "vue";
import type { CategorySummary } from "@server/catalog/types";
import { AXES } from "@/categories";

const props = defineProps<{
  categories: CategorySummary[];
  chosen: ReadonlySet<string>;
  /** Catégories cochables (celles qui mènent à une sélection jouée) ; absent = tout. */
  allowed?: (id: string) => boolean;
  /** Dans un panneau repliable : ni titre ni boutons de fermeture. */
  inline?: boolean;
}>();
const emit = defineEmits<{ toggle: [id: string]; clear: []; close: [] }>();

/** Une liste de cases par axe, dans l'ordre d'une partie libre. */
const groups = computed(() => AXES.map((axis) => ({ ...axis, items: props.categories.filter((c) => c.axis === axis.id) })).filter((g) => g.items.length > 0));
</script>

<!-- Contenu des filtres du classement : tiroir sur téléphone, panneau à droite des scores sur grand écran. -->
<template>
  <div class="filters" :class="{ inline }">
    <div v-if="!inline" class="head">
      <h2 class="display">Filtres</h2>
      <v-btn icon="mdi-close" variant="text" size="small" aria-label="Fermer" data-testid="board-filters-close" @click="emit('close')" />
    </div>
    <div v-else class="head inline-head">
      <h2 class="display">Filtres</h2>
      <v-btn v-if="chosen.size > 0" class="btn-ghost" size="small" prepend-icon="mdi-filter-off-outline" data-testid="board-filters-clear" @click="emit('clear')">Effacer les filtres</v-btn>
    </div>
    <p class="muted hint">Seules les parties jouées avec exactement cette sélection comptent. Les cases grisées ne mènent à aucun classement.</p>
    <div class="groups">
      <div v-for="g in groups" :key="g.id" class="group">
        <div class="display axis">{{ g.label }}</div>
        <div class="items">
          <v-checkbox
            v-for="c in g.items"
            :key="c.id"
            :model-value="chosen.has(c.id)"
            :label="c.label"
            :disabled="allowed ? !allowed(c.id) : false"
            density="compact"
            hide-details
            color="primary"
            :data-testid="`board-check-${c.id}`"
            @update:model-value="emit('toggle', c.id)"
          />
        </div>
      </div>
    </div>
    <div v-if="!inline" class="actions">
      <v-btn class="btn-ghost" :disabled="chosen.size === 0" prepend-icon="mdi-filter-off-outline" data-testid="board-filters-clear" @click="emit('clear')">Effacer les filtres</v-btn>
      <v-btn class="btn-primary" data-testid="board-filters-done" @click="emit('close')">Voir le classement</v-btn>
    </div>
  </div>
</template>

<style scoped>
.filters {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 16px;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.head h2 {
  margin: 0;
  font-size: 1.2rem;
}
.hint {
  margin: 0;
  font-size: 0.9rem;
}
/* Grand écran : un axe par ligne, ses cases côte à côte ; téléphone : tout en liste. */
.groups {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin-top: 6px;
}
.axis {
  margin-bottom: 2px;
  font-size: 0.95rem;
}
.items {
  display: flex;
  flex-wrap: wrap;
  gap: 0 20px;
}
@media (max-width: 760px) {
  .items {
    flex-direction: column;
  }
  /* Téléphone : toute la ligne se coche, pas seulement la case et le libellé. */
  .group :deep(.v-selection-control) {
    width: 100%;
  }
  .group :deep(.v-label) {
    flex: 1;
  }
}
.group :deep(.v-label) {
  opacity: 1;
}
.actions {
  position: sticky;
  bottom: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 0 max(24px, env(safe-area-inset-bottom));
  background: rgb(var(--v-theme-surface));
}
.filters.inline {
  gap: 6px;
  padding: 2px 0 0;
}
.inline-head {
  min-height: 34px;
}
/* Panneau à côté des scores : cases un peu plus serrées pour tenir sans défiler. */
.inline .group :deep(.v-selection-control) {
  min-height: 32px;
}
.inline .groups {
  gap: 8px;
}
@media (min-width: 761px) {
  .actions {
    flex-direction: row;
    justify-content: flex-end;
    padding-bottom: 8px;
  }
}
</style>
