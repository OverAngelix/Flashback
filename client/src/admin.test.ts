import { describe, expect, it } from "vitest";
import { createAdmin } from "./admin";

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), data };
};
const reply = (status: number, body: unknown) => Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });

describe("administration", () => {
  it("se connecte, garde le jeton pour l'onglet et envoie le jeton à la lecture", async () => {
    const storage = memory();
    const calls: { path: string; init?: RequestInit }[] = [];
    const admin = createAdmin({
      storage,
      fetch: (path, init) => {
        calls.push({ path, init });
        return path.endsWith("/login") ? reply(200, { token: "T1" }) : reply(200, { totals: { users: 3 } });
      },
    });
    await admin.login("patron", "secret");
    expect(admin.loggedIn).toBe(true);
    expect(storage.data.get("flashback.admin")).toBe("T1");
    expect(JSON.parse(calls[0]!.init!.body as string)).toEqual({ user: "patron", password: "secret" });
    await admin.load();
    expect((calls[1]!.init!.headers as Record<string, string>).Authorization).toBe("Bearer T1");
    expect(admin.state.overview?.totals.users).toBe(3);
  });

  it("affiche l'erreur du serveur et ne garde rien si la connexion échoue", async () => {
    const storage = memory();
    const admin = createAdmin({ storage, fetch: () => reply(401, { error: "Identifiant ou mot de passe incorrect." }) });
    await expect(admin.login("a", "b")).rejects.toThrow();
    expect(admin.state.error).toBe("Identifiant ou mot de passe incorrect.");
    expect(admin.loggedIn).toBe(false);
    expect(storage.data.size).toBe(0);
  });

  it("une session refusée (401) déconnecte et le dit", async () => {
    const storage = memory();
    storage.setItem("flashback.admin", "vieux");
    const admin = createAdmin({ storage, fetch: () => reply(401, { error: "Non connecté." }) });
    expect(admin.loggedIn).toBe(true);
    await admin.load();
    expect(admin.loggedIn).toBe(false);
    expect(admin.state.error).toMatch(/expirée/);
    expect(storage.data.size).toBe(0);
  });

  it("dit que l'administration est indisponible quand le serveur ne la connaît pas (404)", async () => {
    const admin = createAdmin({ storage: null, fetch: () => reply(404, { error: "Introuvable." }) });
    await expect(admin.login("a", "b")).rejects.toThrow();
    expect(admin.state.error).toBe("Administration indisponible.");
  });

  it("une panne réseau ne déconnecte pas", async () => {
    const storage = memory();
    storage.setItem("flashback.admin", "T");
    const admin = createAdmin({ storage, fetch: () => Promise.reject(new Error("réseau")) });
    await admin.load();
    expect(admin.loggedIn).toBe(true);
    expect(admin.state.error).toMatch(/injoignable/);
  });

  it("la déconnexion oublie le jeton et prévient le serveur", async () => {
    const storage = memory();
    storage.setItem("flashback.admin", "T");
    const calls: string[] = [];
    const admin = createAdmin({ storage, fetch: (path) => { calls.push(path); return reply(204, {}); } });
    await admin.logout();
    expect(admin.loggedIn).toBe(false);
    expect(storage.data.size).toBe(0);
    expect(calls).toEqual(["/api/admin/logout"]);
  });
});
