import { onMounted, onUnmounted, watch, type WatchSource } from "vue";
import { browserWakeLockEnv, createWakeLock, type WakeLockController } from "@/wakeLock";

/** Empêche la mise en veille de l'écran tant que `active` est vrai et que le composant est monté. */
export function useWakeLock(active: WatchSource<boolean>) {
  let lock: WakeLockController | null = null;
  onMounted(() => {
    const env = browserWakeLockEnv();
    if (!env) return;
    lock = createWakeLock(env);
    watch(active, (on) => lock?.set(on), { immediate: true });
  });
  onUnmounted(() => {
    lock?.dispose();
    lock = null;
  });
}
