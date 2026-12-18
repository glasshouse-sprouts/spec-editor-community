/**
 * `openMoliospecBytes` (card 202): the open path from bytes in memory,
 * used by the online reader. It must do exactly what `openMoliospec`
 * does from a path, with the same checks and the same zip-bomb cap.
 *
 * This file also runs against the SQLite-wasm adapter (the web
 * package's core-on-wasm test run), so both engines are covered.
 */

import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CURRENT_DB_VERSION,
  openMoliospec,
  readMoliospec,
} from "../src/index.js";
import { openMoliospecBytes } from "../src/io.js";
import { findAllSamples } from "./samples.js";

const samples = findAllSamples().filter((s) =>
  /\.(moliospec|sqlite)$/.test(s.path),
);
const legacy = samples.find((s) =>
  s.label.includes("synthetic-legacy-01-00-00"),
);

const SQLITE_HEADER = new TextEncoder().encode("SQLite format 3\u0000");

function bytesOf(path: string): Uint8Array {
  return new Uint8Array(readFileSync(path));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("openMoliospecBytes gives what openMoliospec gives", () => {
  it("has samples to compare", () => {
    expect(samples.length).toBeGreaterThan(0);
  });

  for (const sample of samples) {
    it(`reads the same data: ${sample.label}`, async () => {
      const fromPath = await openMoliospec(sample.path, { migrate: true });
      const fromBytes = await openMoliospecBytes(
        "sample",
        bytesOf(sample.path),
        { migrate: true },
      );
      try {
        expect(readMoliospec(fromBytes)).toEqual(readMoliospec(fromPath));
        expect(fromBytes.wasGzipped).toBe(fromPath.wasGzipped);
        expect(fromBytes.migration).toEqual(fromPath.migration);
      } finally {
        await fromPath.close();
        await fromBytes.close();
      }
    });
  }
});

describe("openMoliospecBytes options and limits", () => {
  it("only upgrades an old schema when asked to", async () => {
    expect(legacy, "legacy 01.00.00 fixture").toBeDefined();
    const bytes = bytesOf(legacy!.path);

    const plain = await openMoliospecBytes("old", bytes);
    expect(plain.migration).toBeNull();
    expect(readMoliospec(plain).dbVersion).not.toBe(CURRENT_DB_VERSION);
    await plain.close();

    const upgraded = await openMoliospecBytes("old", bytes, { migrate: true });
    expect(upgraded.migration?.migrated).toBe(true);
    expect(readMoliospec(upgraded).dbVersion).toBe(CURRENT_DB_VERSION);
    await upgraded.close();
  });

  it("never changes the bytes it was given", async () => {
    const bytes = bytesOf(legacy!.path);
    const copy = bytes.slice();
    const h = await openMoliospecBytes("old", bytes, { migrate: true });
    await h.close();
    expect(bytes).toEqual(copy);
  });

  it("stops a zip bomb with DecompressionStream", async () => {
    const bomb = new Uint8Array(gzipSync(Buffer.alloc(1024 * 1024, 0)));
    await expect(
      openMoliospecBytes("bomb", bomb, { maxDecompressedBytes: 4096 }),
    ).rejects.toThrow(/MOLIO_ERR:IO_DECOMPRESS_TOO_LARGE/);
  });

  it("stops a zip bomb with node:zlib when there is no DecompressionStream", async () => {
    vi.stubGlobal("DecompressionStream", undefined);
    const bomb = new Uint8Array(gzipSync(Buffer.alloc(1024 * 1024, 0)));
    await expect(
      openMoliospecBytes("bomb", bomb, { maxDecompressedBytes: 4096 }),
    ).rejects.toThrow(/MOLIO_ERR:IO_DECOMPRESS_TOO_LARGE/);
  });

  it("opens a gzipped sample with node:zlib too", async () => {
    vi.stubGlobal("DecompressionStream", undefined);
    const gz = samples.find((s) => s.path.endsWith(".moliospec"))!;
    const viaZlib = await openMoliospecBytes("z", bytesOf(gz.path));
    vi.unstubAllGlobals();
    const viaStream = await openMoliospecBytes("s", bytesOf(gz.path));
    try {
      expect(viaZlib.wasGzipped).toBe(true);
      expect(readMoliospec(viaZlib)).toEqual(readMoliospec(viaStream));
    } finally {
      await viaZlib.close();
      await viaStream.close();
    }
  });

  it("rejects bytes that are neither gzip nor SQLite", async () => {
    await expect(
      openMoliospecBytes("bad", new TextEncoder().encode("hello")),
    ).rejects.toThrow(/MOLIO_ERR:IO_NOT_MOLIOSPEC/);
  });

  it("rejects a gzip that does not hold SQLite", async () => {
    const gz = new Uint8Array(gzipSync(Buffer.alloc(1024, 0)));
    await expect(openMoliospecBytes("bad", gz)).rejects.toThrow(
      /MOLIO_ERR:IO_NOT_SQLITE/,
    );
  });

  it("rejects a SQLite header with a broken body", async () => {
    const tampered = new Uint8Array(SQLITE_HEADER.length + 2048);
    tampered.set(SQLITE_HEADER);
    await expect(openMoliospecBytes("bad", tampered)).rejects.toThrow(
      /MOLIO_ERR:IO_INTEGRITY_CHECK_FAILED/,
    );
  });

  it("has no file to save from, and says so", async () => {
    const h = await openMoliospecBytes("x", bytesOf(samples[0]!.path));
    try {
      await expect(h.saveAs("/tmp/never-written.moliospec")).rejects.toThrow(
        /opened from bytes/,
      );
      expect(h.sqlitePath).toBe("");
      expect(h.sourcePath).toBe("x");
    } finally {
      await h.close();
    }
  });
});

describe("io.ts at load time", () => {
  it("does not call Buffer at module level (the browser loads it first)", () => {
    const source = readFileSync(
      new URL("../src/io.ts", import.meta.url),
      "utf8",
    );
    const topLevelBuffer = source
      .split("\n")
      .filter((line) => /^(export )?const .*\bBuffer\./.test(line));
    expect(topLevelBuffer).toEqual([]);
  });
});
