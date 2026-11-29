import { computed, onScopeDispose, ref, watch } from "vue";
import { useGame } from "./useGame";

/**
 * Secondes avant la suite automatique (révélation, récapitulatif), null s'il n'y en a pas. Chaque vue
 * porte le délai restant à l'instant de son envoi (`GameView.autoAdvanceIn`) : l'échéance est fixée à
 * son arrivée, puis décomptée localement.
 */
export function useAutoAdvance() {
  const { view } = useGame();
  const deadline = ref<number | null>(null);
  const now = ref(performance.now());
  let timer: ReturnType<typeof setInterval> | undefined;

  watch(
    view,
    (v) => {
      clearInterval(timer);
      timer = undefined;
      now.value = performance.now();
      deadline.value = v?.autoAdvanceIn == null ? null : now.value + v.autoAdvanceIn;
      if (deadline.value !== null) timer = setInterval(() => (now.value = performance.now()), 200);
    },
    { immediate: true },
  );
  onScopeDispose(() => clearInterval(timer));

  return computed(() => (deadline.value === null ? null : Math.max(0, Math.ceil((deadline.value - now.value) / 1000))));
}

/** Libellé d'un bouton de suite, avec le décompte quand la partie avancera seule : « Continuer · 4 s ». */
export function withCountdown(label: string, seconds: number | null): string {
  return seconds === null ? label : `${label} · ${seconds} s`;
}
