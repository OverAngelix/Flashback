<script setup lang="ts">
/** Pastille de rang d'un classement : or, argent et bronze pour le podium, verre pour les suivants. */
defineProps<{ rank: number }>();
</script>

<template>
  <span class="rank display" :class="{ gold: rank === 1, silver: rank === 2, bronze: rank === 3 }" :aria-label="`${rank}${rank === 1 ? 'er' : 'e'}`">{{ rank }}</span>
</template>

<style scoped>
.rank {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 30px;
  height: 30px;
  border: 1px solid var(--border);
  border-radius: 50%;
  background: var(--glass);
  font-size: 0.95rem;
  line-height: 1;
}
@media (max-height: 340px) {
  .rank {
    width: 24px;
    height: 24px;
    font-size: 0.8rem;
  }
}
.gold {
  border-color: transparent;
  background: linear-gradient(135deg, #ffe08a, #f5a524);
  color: #3b2600;
  box-shadow: 0 2px 10px rgba(245, 165, 36, 0.45);
}
.silver {
  border-color: transparent;
  background: linear-gradient(135deg, #f1f4f9, #a9b3c4);
  color: #232a36;
}
.bronze {
  border-color: transparent;
  background: linear-gradient(135deg, #f3b98a, #b86a34);
  color: #2e1606;
}
</style>
