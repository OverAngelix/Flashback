import { describe, expect, it } from "vitest";
import { createWakeLock, type WakeLockEnv, type WakeLockHandle } from "./wakeLock";

class FakeHandle implements WakeLockHandle {
  released = false;
  private listeners: (() => void)[] = [];
  async release() {
    if (this.released) return;
    this.released = true;
    this.listeners.forEach((l) => l());
  }
  addEventListener(_type: "release", listener: () => void) {
    this.listeners.push(listener);
  }
}

/** Faux navigateur : chaque demande attend qu'on la résolve ou la rejette à la main. */
function fakeEnv() {
  const requests: { resolve: (h: FakeHandle) => void; reject: (e: Error) => void; handle: FakeHandle }[] = [];
  let visible = true;
  let onChange: (() => void) | null = null;
  const env: WakeLockEnv = {
    request: () =>
      new Promise((resolve, reject) => {
        const handle = new FakeHandle();
        requests.push({ resolve: () => resolve(handle), reject, handle });
      }),
    visible: () => visible,
    onVisibilityChange(listener) {
      onChange = listener;
      return () => (onChange = null);
    },
  };
  return {
    env,
    requests,
    /** Page cachée : le navigateur lâche le verrou de lui-même. */
    hide() {
      visible = false;
      requests.forEach((r) => void r.handle.release());
      onChange?.();
    },
    show() {
      visible = true;
      onChange?.();
    },
    get subscribed() {
      return onChange !== null;
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("verrou de mise en veille", () => {
  it("ne demande rien tant qu'on n'en veut pas", () => {
    const f = fakeEnv();
    createWakeLock(f.env);
    expect(f.requests).toHaveLength(0);
  });

  it("demande le verrou une seule fois, puis le lâche quand on n'en veut plus", async () => {
    const f = fakeEnv();
    const lock = createWakeLock(f.env);
    lock.set(true);
    lock.set(true);
    expect(f.requests).toHaveLength(1);
    f.requests[0]!.resolve(f.requests[0]!.handle);
    await flush();
    lock.set(true);
    expect(f.requests).toHaveLength(1);
    lock.set(false);
    expect(f.requests[0]!.handle.released).toBe(true);
  });

  it("lâche un verrou obtenu après qu'on n'en voulait plus", async () => {
    const f = fakeEnv();
    const lock = createWakeLock(f.env);
    lock.set(true);
    lock.set(false);
    f.requests[0]!.resolve(f.requests[0]!.handle);
    await flush();
    expect(f.requests[0]!.handle.released).toBe(true);
  });

  it("redemande le verrou quand la page redevient visible", async () => {
    const f = fakeEnv();
    const lock = createWakeLock(f.env);
    lock.set(true);
    f.requests[0]!.resolve(f.requests[0]!.handle);
    await flush();
    f.hide();
    expect(f.requests).toHaveLength(1);
    f.show();
    expect(f.requests).toHaveLength(2);
    lock.set(false);
    f.hide();
    f.show();
    expect(f.requests).toHaveLength(2);
  });

  it("attend que la page soit visible pour demander", () => {
    const f = fakeEnv();
    const lock = createWakeLock(f.env);
    f.hide();
    lock.set(true);
    expect(f.requests).toHaveLength(0);
    f.show();
    expect(f.requests).toHaveLength(1);
  });

  it("réessaie au prochain changement après un refus", async () => {
    const f = fakeEnv();
    const lock = createWakeLock(f.env);
    lock.set(true);
    f.requests[0]!.reject(new Error("NotAllowedError"));
    await flush();
    f.show();
    expect(f.requests).toHaveLength(2);
    lock.dispose();
  });

  it("dispose lâche le verrou et se désabonne", async () => {
    const f = fakeEnv();
    const lock = createWakeLock(f.env);
    lock.set(true);
    f.requests[0]!.resolve(f.requests[0]!.handle);
    await flush();
    lock.dispose();
    expect(f.requests[0]!.handle.released).toBe(true);
    expect(f.subscribed).toBe(false);
    lock.set(true);
    expect(f.requests).toHaveLength(1);
  });
});
