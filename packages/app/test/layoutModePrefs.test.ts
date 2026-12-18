import { describe, expect, it } from "vitest";

import {
  LAYOUT_MODE_DEFAULT_V2_KEY,
  LAYOUT_MODE_KEY,
  readLayoutMode,
  writeLayoutMode,
  type KeyValueStore,
} from "../src/renderer/src/layoutModePrefs.js";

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

/** A store where the one-time move to "print" has already run. */
function movedStore(value?: string): ReturnType<typeof fakeStore> {
  return fakeStore({
    [LAYOUT_MODE_DEFAULT_V2_KEY]: "true",
    ...(value === undefined ? {} : { [LAYOUT_MODE_KEY]: value }),
  });
}

describe("layoutModePrefs", () => {
  it('defaults to "print" when nothing is stored (new user)', () => {
    const s = fakeStore();
    expect(readLayoutMode(s)).toBe("print");
    expect(s.map.get(LAYOUT_MODE_KEY)).toBe("print");
    expect(s.map.get(LAYOUT_MODE_DEFAULT_V2_KEY)).toBe("true");
  });

  it('moves an existing user with "web" stored to "print" once', () => {
    const s = fakeStore({ [LAYOUT_MODE_KEY]: "web" });
    expect(readLayoutMode(s)).toBe("print");
    expect(s.map.get(LAYOUT_MODE_KEY)).toBe("print");
  });

  it('keeps "web" when the user chooses it after the move', () => {
    const s = fakeStore({ [LAYOUT_MODE_KEY]: "web" });
    readLayoutMode(s);
    writeLayoutMode(s, "web");
    expect(readLayoutMode(s)).toBe("web");
    expect(readLayoutMode(s)).toBe("web");
  });

  it('reads a saved "web" / "print" after the move', () => {
    expect(readLayoutMode(movedStore("web"))).toBe("web");
    expect(readLayoutMode(movedStore("print"))).toBe("print");
  });

  it('treats a missing or unknown value as "print" after the move', () => {
    expect(readLayoutMode(movedStore())).toBe("print");
    expect(readLayoutMode(movedStore(""))).toBe("print");
    expect(readLayoutMode(movedStore("WEB"))).toBe("print");
    expect(readLayoutMode(movedStore("true"))).toBe("print");
  });

  it("round-trips through write + read", () => {
    const s = fakeStore();
    writeLayoutMode(s, "print");
    expect(readLayoutMode(s)).toBe("print");
    writeLayoutMode(s, "web");
    expect(readLayoutMode(s)).toBe("web");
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
    expect(() => readLayoutMode(broken)).not.toThrow();
    expect(readLayoutMode(broken)).toBe("print");
    expect(() => writeLayoutMode(broken, "print")).not.toThrow();
  });
});
