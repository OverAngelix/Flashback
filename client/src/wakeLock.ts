/** Verrou tel que le rend `navigator.wakeLock.request("screen")`, réduit à ce qui sert ici. */
export interface WakeLockHandle {
  release(): Promise<void>;
  addEventListener(type: "release", listener: () => void): void;
}

/** Ce dont le contrôleur a besoin du navigateur (remplacé par un faux dans les tests). */
export interface WakeLockEnv {
  /** Demande le verrou ; rejette si le navigateur refuse (page cachée, économie d'énergie…). */
  request(): Promise<WakeLockHandle>;
  visible(): boolean;
  /** Abonne à `visibilitychange`, renvoie le désabonnement. */
  onVisibilityChange(listener: () => void): () => void;
}

export interface WakeLockController {
  /** Veut-on garder l'écran allumé en ce moment ? */
  set(wanted: boolean): void;
  dispose(): void;
}

/**
 * Garde l'écran allumé tant que `set(true)`. Le navigateur lâche le verrou dès que la page est cachée
 * (onglet changé, téléphone verrouillé) : on le redemande quand elle redevient visible. Un refus ne
 * conclut rien, on réessaie au prochain changement.
 */
export function createWakeLock(env: WakeLockEnv): WakeLockController {
  let wanted = false;
  let disposed = false;
  let handle: WakeLockHandle | null = null;
  let pending = false;

  function drop() {
    const h = handle;
    handle = null;
    void h?.release().catch(() => {});
  }

  function sync() {
    if (disposed || !wanted) return drop();
    if (handle || pending || !env.visible()) return;
    pending = true;
    env.request().then(
      (h) => {
        pending = false;
        if (disposed || !wanted) return void h.release().catch(() => {});
        handle = h;
        h.addEventListener("release", () => {
          if (handle === h) handle = null;
        });
      },
      () => {
        pending = false;
      },
    );
  }

  const unsubscribe = env.onVisibilityChange(sync);

  return {
    set(value) {
      wanted = value;
      sync();
    },
    dispose() {
      disposed = true;
      unsubscribe();
      drop();
    },
  };
}

/** L'API du navigateur, ou null si elle n'existe pas (navigateur ancien, page en http hors localhost). */
export function browserWakeLockEnv(): WakeLockEnv | null {
  if (typeof navigator === "undefined" || !("wakeLock" in navigator) || !window.isSecureContext) return null;
  return {
    request: () => navigator.wakeLock.request("screen"),
    visible: () => document.visibilityState === "visible",
    onVisibilityChange(listener) {
      document.addEventListener("visibilitychange", listener);
      return () => document.removeEventListener("visibilitychange", listener);
    },
  };
}
