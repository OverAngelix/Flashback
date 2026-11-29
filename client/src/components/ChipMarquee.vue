<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";

/** Une rangée de pastilles en lecture seule. Si elles dépassent la largeur, la rangée glisse toute seule d'un bout à l'autre (aller-retour, pause aux extrémités). */
const props = defineProps<{ items: { id: string; label: string; icon?: string }[]; reverse?: boolean }>();

const box = ref<HTMLElement>();
const track = ref<HTMLElement>();
/** Pixels à parcourir pour voir la fin de la rangée ; 0 quand tout tient. */
const shift = ref(0);

function measure() {
  if (!box.value || !track.value) return;
  shift.value = Math.max(0, Math.ceil(track.value.offsetWidth - box.value.clientWidth));
}

let observer: ResizeObserver | undefined;
onMounted(() => {
  measure();
  if (typeof ResizeObserver !== "undefined" && box.value && track.value) {
    observer = new ResizeObserver(measure);
    observer.observe(box.value);
    observer.observe(track.value);
  }
});
onBeforeUnmount(() => observer?.disconnect());
watch(() => props.items, () => nextTick(measure), { deep: true });
</script>

<template>
  <div ref="box" class="marquee" :class="{ moving: shift > 0 }" data-testid="chip-row">
    <div
      ref="track"
      class="track"
      :style="{ '--shift': `${shift}px`, '--dur': `${Math.max(6, shift / 36 + 3)}s`, animationDirection: reverse ? 'alternate-reverse' : 'alternate' }"
    >
      <span v-for="c in items" :key="c.id" class="chip display" data-testid="chip">
        <v-icon v-if="c.icon" :icon="c.icon" size="1.1em" />
        {{ c.label }}
      </span>
    </div>
  </div>
</template>

<style scoped>
.marquee {
  overflow: hidden;
}
.marquee.moving {
  -webkit-mask-image: linear-gradient(90deg, transparent, #000 28px, #000 calc(100% - 28px), transparent);
  mask-image: linear-gradient(90deg, transparent, #000 28px, #000 calc(100% - 28px), transparent);
}
.track {
  display: flex;
  gap: 8px;
  width: max-content;
  padding: 3px 2px;
}
.moving .track {
  animation: slide var(--dur) ease-in-out infinite;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0.35em 0.95em;
  border-radius: 999px;
  background: var(--grad);
  box-shadow: 0 4px 14px rgba(255, 61, 154, 0.28);
  font-size: clamp(0.85rem, 1.7dvh, 1.2rem);
  font-weight: 600;
  white-space: nowrap;
}
/* Grand écran : pastilles plus grandes. */
@media (min-width: 900px) {
  .chip {
    font-size: clamp(0.85rem, 1.8dvh, 1.9rem);
  }
}
@keyframes slide {
  0%,
  10% {
    transform: translateX(0);
  }
  90%,
  100% {
    transform: translateX(calc(var(--shift) * -1));
  }
}
</style>
