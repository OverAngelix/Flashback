import { describe, expect, it, vi } from "vitest";
import type { SoloProgress } from "@/soloProgress";
import { AccountFailure, createAccount, expiryDate, mergeProgress } from "./account";

const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
};
const reply = (status: number, body: unknown = {}) => ({ ok: status < 400, status, json: async () => body });
const local = (): SoloProgress => ({ stars: { "premiers-pas": 1 }, records: { all: 4 }, lastScore: null });

describe("mergeProgress", () => {
  it("garde le meilleur de chaque côté et compte ce que le compte apporte", () => {
    const progress = local();
    const gained = mergeProgress(progress, { stars: { "premiers-pas": 3, pop: 2, inconnu: 3 }, records: { all: 2, fr: 5 } });
    expect(gained).toEqual({ levels: 2, records: 1 });
    expect(progress.stars).toEqual({ "premiers-pas": 3, pop: 2 });
    expect(progress.records).toEqual({ all: 4, fr: 5 });
  });
});

describe("expiryDate", () => {
  it("écrit la date en français, null si elle manque ou est illisible", () => {
    expect(expiryDate("2027-02-28T12:00:00.000Z")).toBe("28 février 2027");
    expect(expiryDate(null)).toBeNull();
    expect(expiryDate("pas une date")).toBeNull();
  });
});

describe("compte", () => {
  it("retient l'échéance de la session à la connexion et la découvre à la vérification pour un ancien jeton", async () => {
    const storage = memory();
    const login = createAccount({
      storage,
      fetch: vi.fn().mockResolvedValueOnce(reply(200, { token: "t", pseudo: "Ana", expiresAt: "2027-02-28T12:00:00.000Z" })).mockResolvedValueOnce(reply(200, { stars: {}, records: {} })),
    });
    await login.login("ana", "motdepasse", local());
    expect(login.state.expiresAt).toBe("2027-02-28T12:00:00.000Z");
    expect(JSON.parse(storage.data.get("flashback.account")!).expiresAt).toBe("2027-02-28T12:00:00.000Z");

    // Jeton mémorisé avant l'ajout de l'échéance : la vérification au démarrage l'apprend.
    const old = memory();
    old.setItem("flashback.account", JSON.stringify({ token: "t", pseudo: "Ana" }));
    const account = createAccount({ storage: old, fetch: vi.fn().mockResolvedValue(reply(200, { pseudo: "Ana", expiresAt: "2027-01-01T00:00:00.000Z" })) });
    expect(account.state.expiresAt).toBeNull();
    expect(await account.check()).toBe(true);
    expect(account.state.expiresAt).toBe("2027-01-01T00:00:00.000Z");
    expect(JSON.parse(old.data.get("flashback.account")!).expiresAt).toBe("2027-01-01T00:00:00.000Z");

    // Déconnecté (session expirée) : l'échéance est oubliée avec le jeton.
    const dead = createAccount({ storage: old, fetch: vi.fn().mockResolvedValue(reply(401)) });
    await dead.check();
    expect(dead.state.expiresAt).toBeNull();
  });

  it("se connecte, retient le jeton, reprend la progression du navigateur et la fusionne", async () => {
    const storage = memory();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(reply(200, { token: "jeton", pseudo: "Ana" }))
      .mockResolvedValueOnce(reply(200, { stars: { "premiers-pas": 2, pop: 3 }, records: { all: 4 } }));
    const account = createAccount({ storage, fetch });
    const progress = local();
    const result = await account.login("ana", "motdepasse", progress);

    expect(account.state).toMatchObject({ token: "jeton", pseudo: "Ana" });
    expect(JSON.parse(storage.data.get("flashback.account")!)).toEqual({ token: "jeton", pseudo: "Ana" });
    expect(result).toEqual({ levels: 2, records: 0, sent: 2 });
    expect(progress.stars).toEqual({ "premiers-pas": 2, pop: 3 });
    // La progression locale est envoyée avec le jeton.
    const [url, init] = fetch.mock.calls[1]!;
    expect(url).toBe("/api/me/progress");
    expect(init.headers.Authorization).toBe("Bearer jeton");
    expect(JSON.parse(init.body)).toEqual({ stars: { "premiers-pas": 1 }, records: { all: 4 } });
  });

  it("affiche le message du serveur quand la connexion est refusée, sans rien retenir", async () => {
    const storage = memory();
    const account = createAccount({ storage, fetch: vi.fn().mockResolvedValue(reply(401, { error: "Pseudo ou mot de passe incorrect." })) });
    await expect(account.login("ana", "faux", local())).rejects.toThrow("Pseudo ou mot de passe incorrect.");
    expect(account.state.token).toBeNull();
    expect(storage.data.size).toBe(0);
    expect(account.state.busy).toBe(false);
  });

  it("garde le compte ouvert si la reprise de la progression échoue", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(reply(201, { token: "t", pseudo: "Ana" })).mockRejectedValueOnce(new Error("réseau"));
    const account = createAccount({ storage: memory(), fetch });
    expect(await account.register("Ana", "motdepasse", local())).toEqual({ levels: 0, records: 0, sent: 0 });
    expect(account.loggedIn).toBe(true);
  });

  it("signale un serveur injoignable", async () => {
    const account = createAccount({ storage: memory(), fetch: vi.fn().mockRejectedValue(new TypeError("fetch")) });
    await expect(account.login("a", "b", local())).rejects.toBeInstanceOf(AccountFailure);
  });

  it("se déconnecte tout de suite, même si le serveur ne répond pas", async () => {
    const storage = memory();
    storage.setItem("flashback.account", JSON.stringify({ token: "t", pseudo: "Ana" }));
    const fetch = vi.fn().mockRejectedValue(new Error("réseau"));
    const account = createAccount({ storage, fetch });
    expect(account.loggedIn).toBe(true);
    await account.logout();
    expect(account.loggedIn).toBe(false);
    expect(storage.data.size).toBe(0);
  });

  it("à la vérification, un 401 déconnecte mais une panne réseau non", async () => {
    const stored = JSON.stringify({ token: "t", pseudo: "Ana" });
    const down = memory();
    down.setItem("flashback.account", stored);
    const a = createAccount({ storage: down, fetch: vi.fn().mockRejectedValue(new Error("réseau")) });
    await a.check();
    expect(a.loggedIn).toBe(true);

    const expired = memory();
    expired.setItem("flashback.account", stored);
    const b = createAccount({ storage: expired, fetch: vi.fn().mockResolvedValue(reply(401)) });
    expect(await b.check()).toBe(false);
    expect(b.loggedIn).toBe(false);
    expect(b.state.expired).toBe(true);
    expect(expired.data.size).toBe(0);
    b.dismissExpired();
    expect(b.state.expired).toBe(false);
  });

  it("une panne réseau ou un jeton bon ne lève pas l'avertissement", async () => {
    const storage = memory();
    storage.setItem("flashback.account", JSON.stringify({ token: "t", pseudo: "Ana" }));
    const account = createAccount({ storage, fetch: vi.fn().mockRejectedValue(new Error("réseau")) });
    expect(await account.check()).toBe(true);
    expect(account.state.expired).toBe(false);
    expect(await createAccount({ storage: memory(), fetch: vi.fn() }).check()).toBe(true);
  });

  it("un 401 en envoyant la progression déconnecte et prévient ; un mauvais mot de passe non", async () => {
    const storage = memory();
    storage.setItem("flashback.account", JSON.stringify({ token: "t", pseudo: "Ana" }));
    const account = createAccount({ storage, fetch: vi.fn().mockResolvedValue(reply(401, { error: "Non connecté." })) });
    await expect(account.sync(local())).rejects.toThrow("Non connecté.");
    expect(account.loggedIn).toBe(false);
    expect(account.state.expired).toBe(true);

    const wrong = createAccount({ storage: memory(), fetch: vi.fn().mockResolvedValue(reply(401, { error: "Pseudo ou mot de passe incorrect." })) });
    await expect(wrong.login("a", "b", local())).rejects.toThrow();
    expect(wrong.state.expired).toBe(false);
  });

  it("ignore un contenu mémorisé illisible", () => {
    const storage = memory();
    storage.setItem("flashback.account", "{pas du json");
    expect(createAccount({ storage, fetch: vi.fn() }).loggedIn).toBe(false);
  });
});
