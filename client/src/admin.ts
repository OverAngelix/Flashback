import { reactive } from "vue";
import type { AdminOverview } from "@server/admin/types";

const KEY = "flashback.admin";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Fetch = (input: string, init?: RequestInit) => Promise<Pick<Response, "ok" | "status" | "json">>;

export interface AdminDeps {
  /** sessionStorage : le jeton disparaît à la fermeture de l'onglet, rien n'est gardé dans localStorage. */
  storage: Store | null;
  fetch: Fetch;
}

/** Erreur lisible, déjà prête à afficher. */
export class AdminFailure extends Error {}

/**
 * Administration en lecture seule : connexion de l'administrateur (identifiants du serveur, sans lien
 * avec les comptes des joueurs) puis lecture du tableau de bord. Le jeton est gardé pour l'onglet.
 */
export function createAdmin(deps: AdminDeps) {
  const read = (): string | null => {
    try {
      return deps.storage?.getItem(KEY) ?? null;
    } catch {
      return null;
    }
  };
  const state = reactive({ token: read(), overview: null as AdminOverview | null, busy: false, error: "" });

  const remember = () => {
    try {
      if (state.token) deps.storage?.setItem(KEY, state.token);
      else deps.storage?.removeItem(KEY);
    } catch {
      // Stockage refusé : connecté jusqu'au rechargement seulement.
    }
  };

  const forget = () => {
    state.token = null;
    state.overview = null;
    remember();
  };

  async function call<T>(path: string, init: RequestInit & { auth?: boolean }): Promise<T> {
    let response;
    try {
      response = await deps.fetch(path, {
        method: init.method ?? "GET",
        headers: { ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.auth && state.token ? { Authorization: `Bearer ${state.token}` } : {}) },
        body: init.body,
      });
    } catch {
      throw new AdminFailure("Serveur injoignable, réessaie dans un instant.");
    }
    const data = (await response.json().catch(() => ({}))) as T & { error?: string };
    if (response.status === 404) throw new AdminFailure("Administration indisponible.");
    if (response.status === 401 && init.auth) {
      forget();
      throw new AdminFailure("Session expirée, reconnecte-toi.");
    }
    if (!response.ok) throw new AdminFailure(data.error ?? "Une erreur est survenue.");
    return data;
  }

  return {
    state,
    get loggedIn() {
      return !!state.token;
    },
    async login(user: string, password: string): Promise<void> {
      state.busy = true;
      state.error = "";
      try {
        const data = await call<{ token: string }>("/api/admin/login", { method: "POST", body: JSON.stringify({ user, password }) });
        state.token = data.token;
        remember();
      } catch (e) {
        state.error = e instanceof AdminFailure ? e.message : "Une erreur est survenue.";
        throw e;
      } finally {
        state.busy = false;
      }
    },
    /** Relit le tableau de bord. Une erreur (session morte comprise) est dans `state.error`. */
    async load(): Promise<void> {
      if (!state.token) return;
      state.busy = true;
      try {
        state.overview = await call<AdminOverview>("/api/admin/overview", { auth: true });
        state.error = "";
      } catch (e) {
        state.error = e instanceof AdminFailure ? e.message : "Une erreur est survenue.";
      } finally {
        state.busy = false;
      }
    },
    async logout(): Promise<void> {
      const token = state.token;
      forget();
      if (token) await deps.fetch("/api/admin/logout", { method: "POST", headers: { Authorization: `Bearer ${token}` } }).catch(() => undefined);
    },
  };
}

export type Admin = ReturnType<typeof createAdmin>;

let instance: Admin | undefined;
export function useAdmin(): Admin {
  if (!instance) {
    let storage: Store | null = null;
    try {
      storage = window.sessionStorage;
    } catch {
      storage = null;
    }
    instance = createAdmin({ storage, fetch: (input, init) => window.fetch(input, init) });
  }
  return instance;
}
