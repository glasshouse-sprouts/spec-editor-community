/**
 * Card 239 — "egen fil": reading the sections a fill would insert from
 * the user's own .moliospec. One work area is used as it is; with more,
 * the user picks one. Read-only: the source file is never written.
 */
import { copyFileSync, rmSync, statSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const handlers = vi.hoisted(
  () => new Map<string, (e: unknown, req: unknown) => Promise<unknown>>(),
);
vi.mock("electron", () => ({
  ipcMain: {
    handle: (ch: string, fn: (e: unknown, req: unknown) => Promise<unknown>) =>
      handlers.set(ch, fn),
  },
  app: { getPath: () => tmpdir() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import {
  openMoliospec,
  readMoliospec,
  workSpecMolioLinks,
} from "@molio2-editor/core";

import "../src/main/handlers/import.js";
import { Channels, type ReadFillSectionsResult } from "../src/shared/ipc.js";

const SHOWOFF = resolve(
  __dirname,
  "../../../0900 Examples/synthetic-showoff-project.moliospec",
);

let dir = "";
let source = "";
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "read-fill-"));
  source = join(dir, "egen fil æøå.moliospec");
  copyFileSync(SHOWOFF, source);
});
afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const read = (req: object) =>
  handlers.get(Channels.readFillSections)!(
    {},
    req,
  ) as Promise<ReadFillSectionsResult>;

describe("readFillSections (card 239)", () => {
  it("asks the user to pick when the file has several work areas", async () => {
    const res = await read({ sourcePath: source });
    expect(res.kind).toBe("pick");
    if (res.kind !== "pick") return;
    expect(res.workAreas.length).toBeGreaterThan(1);
  });

  it("returns the chosen work area's sections, without touching the file", async () => {
    const before = statSync(source).mtimeMs;
    const pick = await read({ sourcePath: source });
    if (pick.kind !== "pick") throw new Error("expected pick");
    let filled: ReadFillSectionsResult | null = null;
    for (const w of pick.workAreas) {
      const res = await read({ sourcePath: source, sourceWorkSpecId: w.id });
      if (res.kind === "ok") {
        filled = res;
        expect(res.source.name).toBe(w.workAreaName);
        break;
      }
      expect(res.kind).toBe("empty");
    }
    expect(filled?.kind).toBe("ok");
    if (filled?.kind === "ok") {
      expect(filled.sections.length).toBeGreaterThan(0);
      expect(filled.sections.every((s) => s.id > 0)).toBe(true);
    }
    expect(statSync(source).mtimeMs).toBe(before);
  });

  it("returns the work area's Molio links, which the fill takes over", async () => {
    const h = await openMoliospec(source);
    const ws = readMoliospec(h).workSpecs.find((w) => w.id === 1)!;
    await h.close();
    const res = await read({ sourcePath: source, sourceWorkSpecId: 1 });
    if (res.kind !== "ok") throw new Error("expected ok");
    expect(res.links).toEqual(workSpecMolioLinks(ws));
    // WA-01 in the sample links to a basis revision.
    expect(res.links.basisRevisionGuid).toBe(ws.molio_spec_revision_guid);
    expect(res.links.basisRevisionGuid).not.toBeNull();
  });

  it("says missing for a file that is gone, and refuses other extensions", async () => {
    expect(
      await read({ sourcePath: join(dir, "findes-ikke.moliospec") }),
    ).toEqual({ kind: "missing" });
    await expect(read({ sourcePath: join(dir, "x.txt") })).rejects.toThrow();
  });
});
