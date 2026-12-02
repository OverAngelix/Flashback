import { reactive } from "vue";
import type { SoloProgress } from "@/soloProgress";
import { CAMPAIGN } from "@server/game/campaign";

/** Ce que le serveur garde d'un compte : étoiles de campagne et meilleures frises en partie libre. */
export interface AccountProgress {
  stars: Record<string, number>;
  records: Record<string, number>;
}

interface Stored {
  token: string;
  pseudo: string;
  /** Échéance de la session (date ISO), connue depuis la connexion ou la dernière vérification. */
  expiresAt?: string;
}

const KEY = "flashback.account";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Fetch = (input: string, init?: RequestInit) => Promise<Pick<Response, "ok" | "status" | "json">>;

export interface AccountDeps {
  storage: Store | null;
  fetch: Fetch;
}

/** « 28 février 2027 » : la date d'échéance d'une session, null si elle est absente ou illisible. */
export function expiryDate(iso: string | null | undefined): string | null {
  const t = Date.parse(iso ?? "");
  return Number.isNaN(t) ? null : new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

/** Erreur lisible, déjà prête à afficher. */
export class AccountFailure extends Error {}

/** Étoiles et records du compte dans la progression locale, en gardant le meilleur de chaque. Renvoie ce qui a changé. */
export function mergeProgress(local: SoloProgress, remote: AccountProgress): { levels: number; records: number } {
  let levels = 0;
  let records = 0;
  for (const level of CAMPAIGN) {
    const n = remote.stars[level.id] ?? 0;
    if (n > (local.stars[level.id] ?? 0)) {
      local.stars[level.id] = n;
      levels++;
    }
  }
  for (const [key, n] of Object.entries(remote.records)) {
    if (n > (local.records[key] ?? 0)) {
      local.records[key] = n;
      records++;
    }
  }
  return { levels, records };
}

const readStored = (storage: Store | null): Stored | null => {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(KEY) ?? "null");
    const s = parsed as Partial<Stored> | null;
    return s && typeof s.token === "string" && typeof s.pseudo === "string"
      ? { token: s.token, pseudo: s.pseudo, ...(typeof s.expiresAt === "string" ? { expiresAt: s.expiresAt } : {}) }
      : null;
  } catch {
    return null;
  }
};

/**
 * Compte du joueur (facultatif) : pseudo et jeton de session gardés dans le navigateur. Connecté, le
 * joueur voit sa progression de campagne et ses records suivre d'un appareil à l'autre ; à la
 * connexion, ce que le navigateur avait déjà est repris dans le compte.
 */
export function createAccount(deps: AccountDeps) {
  const initial = readStored(deps.storage);
  const state = reactive({ token: initial?.token ?? null as string | null, pseudo: initial?.pseudo ?? null as string | null, expiresAt: initial?.expiresAt ?? null as string | null, busy: false, expired: false });

  const remember = () => {
    try {
      if (state.token && state.pseudo) deps.storage?.setItem(KEY, JSON.stringify({ token: state.token, pseudo: state.pseudo, expiresAt: state.expiresAt ?? undefined }));
      else deps.storage?.removeItem(KEY);
    } catch {
      // Stockage refusé : on reste connecté jusqu'au rechargement seulement.
    }
  };

  async function call<T>(path: string, init: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<{ status: number; data: T }> {
    let response;
    try {
      response = await deps.fetch(path, {
        method: init.method ?? (init.body === undefined ? "GET" : "POST"),
        headers: {
          ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(init.auth && state.token ? { Authorization: `Bearer ${state.token}` } : {}),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      });
    } catch {
      throw new AccountFailure("Serveur injoignable, réessaie dans un instant.");
    }
    const data = (await response.json().catch(() => ({}))) as T & { error?: string };
    // Un refus avec jeton : la session est morte, on prévient au lieu de laisser croire que le compte suit.
    if (response.status === 401 && init.auth && state.token) expire();
    if (!response.ok) throw new AccountFailure(data.error ?? "Une erreur est survenue.");
    return { status: response.status, data };
  }

  /** Envoie la progression locale au compte et reprend la fusion. */
  async function sync(local: SoloProgress): Promise<{ levels: number; records: number; sent: number }> {
    const { data } = await call<AccountProgress>("/api/me/progress", { auth: true, body: { stars: local.stars, records: local.records } });
    const sent = Object.keys(local.stars).length + Object.keys(local.records).length;
    return { ...mergeProgress(local, data), sent };
  }

  async function enter(path: string, pseudo: string, password: string, local: SoloProgress) {
    state.busy = true;
    try {
      const { data } = await call<{ token: string; pseudo: string; expiresAt?: string }>(path, { body: { pseudo, password } });
      state.token = data.token;
      state.pseudo = data.pseudo;
      state.expiresAt = data.expiresAt ?? null;
      state.expired = false;
      remember();
      // Le compte est ouvert même si la reprise de la progression échoue : elle se refera à la prochaine connexion.
      return await sync(local).catch(() => ({ levels: 0, records: 0, sent: 0 }));
    } finally {
      state.busy = false;
    }
  }

  function forget() {
    state.token = null;
    state.pseudo = null;
    state.expiresAt = null;
    remember();
  }

  /** Session refusée par le serveur : déconnecte et lève `expired`, que la fenêtre d'avertissement lit. */
  function expire() {
    forget();
    state.expired = true;
  }

  return {
    state,
    get loggedIn() {
      return !!state.token;
    },
    register: (pseudo: string, password: string, local: SoloProgress) => enter("/api/auth/register", pseudo, password, local),
    login: (pseudo: string, password: string, local: SoloProgress) => enter("/api/auth/login", pseudo, password, local),
    async logout() {
      const token = state.token;
      forget();
      if (token) await deps.fetch("/api/auth/logout", { method: "POST", headers: { Authorization: `Bearer ${token}` } }).catch(() => undefined);
    },
    /** Supprime le compte (mot de passe demandé) ; la progression du navigateur reste. */
    async remove(password: string) {
      await call("/api/me", { method: "DELETE", auth: true, body: { password } });
      forget();
    },
    /**
     * Le jeton est-il encore bon ? Un refus du serveur (401) déconnecte et lève `expired`, une panne
     * réseau non (on suppose le jeton bon). Faux seulement si la session vient de mourir.
     */
    async check(): Promise<boolean> {
      if (!state.token) return true;
      let response;
      try {
        response = await deps.fetch("/api/me", { headers: { Authorization: `Bearer ${state.token}` } });
      } catch {
        return true;
      }
      if (response.status === 401) {
        expire();
        return false;
      }
      // Un jeton connu avant l'ajout de l'échéance la découvre ici ; elle ne bouge plus ensuite (session fixe).
      const data = (await response.json().catch(() => ({}))) as { expiresAt?: unknown };
      if (response.ok && typeof data.expiresAt === "string" && data.expiresAt !== state.expiresAt && state.token) {
        state.expiresAt = data.expiresAt;
        remember();
      }
      return true;
    },
    /** Ferme l'avertissement de session expirée. */
    dismissExpired() {
      state.expired = false;
    },
    sync,
  };
}

export type Account = ReturnType<typeof createAccount>;

let instance: Account | undefined;
/** Compte unique de l'application, relu au premier appel. */
export function useAccount(): Account {
  if (!instance) {
    let storage: Store | null = null;
    try {
      storage = window.localStorage;
    } catch {
      storage = null;
    }
    instance = createAccount({ storage, fetch: (input, init) => window.fetch(input, init) });
  }
  return instance;
}
