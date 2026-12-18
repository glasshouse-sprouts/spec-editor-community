import { describe, expect, it } from "vitest";

import {
  readSidebarCollapsed,
  SIDEBAR_COLLAPSED_KEY,
  SIDEBAR_DEFAULT_V2_KEY,
  writeSidebarCollapsed,
  type KeyValueStore,
} from "../src/renderer/src/sidebarPrefs.js";

/** Tiny Map-backed KeyValueStore stand-in for tests. */
function fakeStore(initial: Record<string, string> = {}): KeyValueStore & {
  map: Map<string, string>;
} {
  const m = new Map(Object.entries(initial));
  return {
    map: m,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
  };
}

/** A store where the one-time move to collapsed has already run. */
function movedStore(value?: string): ReturnType<typeof fakeStore> {
  return fakeStore({
    [SIDEBAR_DEFAULT_V2_KEY]: "true",
    ...(value === undefined ? {} : { [SIDEBAR_COLLAPSED_KEY]: value }),
  });
}

describe("sidebarPrefs", () => {
  it("defaults to collapsed (true) when nothing is stored (new user)", () => {
    const s = fakeStore();
    expect(readSidebarCollapsed(s)).toBe(true);
    expect(s.map.get(SIDEBAR_COLLAPSED_KEY)).toBe("true");
    expect(s.map.get(SIDEBAR_DEFAULT_V2_KEY)).toBe("true");
  });

  it('moves an existing user with "false" stored to collapsed once', () => {
    const s = fakeStore({ [SIDEBAR_COLLAPSED_KEY]: "false" });
    expect(readSidebarCollapsed(s)).toBe(true);
    expect(s.map.get(SIDEBAR_COLLAPSED_KEY)).toBe("true");
  });

  it("keeps expanded when the user chooses it after the move", () => {
    const s = fakeStore({ [SIDEBAR_COLLAPSED_KEY]: "false" });
    readSidebarCollapsed(s);
    writeSidebarCollapsed(s, false);
    expect(readSidebarCollapsed(s)).toBe(false);
    expect(readSidebarCollapsed(s)).toBe(false);
  });

  it('reads a saved "true" / "false" after the move', () => {
    expect(readSidebarCollapsed(movedStore("true"))).toBe(true);
    expect(readSidebarCollapsed(movedStore("false"))).toBe(false);
  });

  it("treats a missing or unknown value as collapsed after the move", () => {
    expect(readSidebarCollapsed(movedStore())).toBe(true);
    expect(readSidebarCollapsed(movedStore(""))).toBe(true);
    expect(readSidebarCollapsed(movedStore("1"))).toBe(true);
  });

  it("round-trips through write + read", () => {
    const s = fakeStore();
    writeSidebarCollapsed(s, true);
    expect(readSidebarCollapsed(s)).toBe(true);
    writeSidebarCollapsed(s, false);
    expect(readSidebarCollapsed(s)).toBe(false);
  });

  it("swallows storage errors gracefully", () => {
    const broken: KeyValueStore = {
      getItem: () => {
        throw new Error("boom");
      },
      setItem: () => {
        throw new Error("boom");
      },
    };
    // Should NOT throw — UI would otherwise crash when localStorage is
    // disabled (incognito, sandboxed contexts).
    expect(() => readSidebarCollapsed(broken)).not.toThrow();
    expect(readSidebarCollapsed(broken)).toBe(true);
    expect(() => writeSidebarCollapsed(broken, true)).not.toThrow();
  });
});
