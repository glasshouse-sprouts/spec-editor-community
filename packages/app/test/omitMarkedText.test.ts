/** @vitest-environment jsdom */
/**
 * Card 241 — "Udelad tekst med disse farver": text in chosen colours is
 * left out of the PDF and Word export, the file is not changed.
 *
 *   1. `omitMarkedText` on its own: inline run, whole line, whole
 *      paragraph, whole body, list, table, nested formatting, highlight
 *      and text colour.
 *   2. `applyExportMarkOptions`: "Udelad" wins over "Skjul".
 *   3. The PDF builder and the Word builder: Compact hides a section
 *      that became empty; without Compact the heading stays with no
 *      text; a parent whose children all became empty follows Compact's
 *      existing rule.
 *   4. A real file: seeded with coloured text, exported to Word and PDF,
 *      its bytes and modification time are the same afterwards.
 */
import { createHash } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  applyEdits,
  openMoliospec,
  readMoliospec,
  type Edit,
} from "@molio2-editor/core";
import { strFromU8, unzipSync } from "fflate";
import type { Content } from "pdfmake/interfaces";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { isEmptyBody } from "../src/renderer/src/compactFilter.js";
import type { MarkKind } from "../src/renderer/src/highlights/markKinds.js";
import {
  applyExportMarkOptions,
  omitBodyFor,
  omitMarkedText,
} from "../src/renderer/src/highlights/omitMarkedText.js";
import { buildCompositePdf } from "../src/renderer/src/pdf/buildCompositePdf.js";
import { buildSpecPdf } from "../src/renderer/src/pdf/buildSpecPdf.js";
import { buildSpecDocx } from "../src/renderer/src/word/buildBdbDocx.js";
import {
  buildFilePayload,
  type MoliospecFile,
} from "../src/shared/buildFilePayload.js";
import type { FilePayload, SectionData } from "../src/shared/ipc.js";

function kinds(...k: MarkKind[]): ReadonlySet<MarkKind> {
  return new Set(k);
}
const BLUE = kinds("tc-blue");
const blue = (t: string): string => `<span class="tc-blue">${t}</span>`;

/* ------------------------------------------------------------------ */
/*  1. The pure function                                              */
/* ------------------------------------------------------------------ */

describe("omitMarkedText", () => {
  it("returns '' for empty input and the input when nothing applies", () => {
    expect(omitMarkedText(null, BLUE)).toBe("");
    expect(omitMarkedText("", BLUE)).toBe("");
    const html = `<p>A ${blue("B")}</p>`;
    expect(omitMarkedText(html, kinds())).toBe(html);
    expect(omitMarkedText("<p>Plain</p>", BLUE)).toBe("<p>Plain</p>");
  });

  it("removes a coloured piece inside a line, without a double space", () => {
    const out = omitMarkedText(
      `<p>Entreprisen ${blue("(vejledning)")} omfatter vægge.</p>`,
      BLUE,
    );
    expect(out).toBe("<p>Entreprisen omfatter vægge.</p>");
  });

  it("removes a whole coloured line and one of its line breaks", () => {
    expect(
      omitMarkedText(
        `<p>Linje 1<br>${blue("Vejledning")}<br>Linje 3</p>`,
        BLUE,
      ),
    ).toBe("<p>Linje 1<br>Linje 3</p>");
    expect(
      omitMarkedText(`<p>${blue("Vejledning")}<br>Linje 2</p>`, BLUE),
    ).toBe("<p>Linje 2</p>");
    expect(
      omitMarkedText(`<p>Linje 1<br>${blue("Vejledning")}</p>`, BLUE),
    ).toBe("<p>Linje 1</p>");
  });

  it("removes a paragraph that was all coloured, keeps the others", () => {
    expect(
      omitMarkedText(
        `<p>Før.</p><p>${blue("Vejledning.")}</p><p>Efter.</p>`,
        BLUE,
      ),
    ).toBe("<p>Før.</p><p>Efter.</p>");
  });

  it("leaves an empty body when all text was coloured (Compact sees it as empty)", () => {
    const out = omitMarkedText(
      `<p>${blue("Vejledning: udfyld kun ved vådrum.")}</p><p>${blue("Mere.")}</p>`,
      BLUE,
    );
    expect(out).toBe("");
    expect(isEmptyBody(out)).toBe(true);
  });

  it("keeps a blank paragraph the user put there on purpose", () => {
    expect(omitMarkedText(`<p></p><p>X ${blue("v")}</p>`, BLUE)).toBe(
      "<p></p><p>X</p>",
    );
  });

  it("removes list items that became empty, and the list when none are left", () => {
    expect(
      omitMarkedText(
        `<ul><li><p>Punkt A</p></li><li><p>${blue("Vejledning")}</p></li></ul>`,
        BLUE,
      ),
    ).toBe("<ul><li><p>Punkt A</p></li></ul>");
    expect(
      omitMarkedText(
        `<p>Tekst</p><ol><li><p>${blue("a")}</p></li><li><p>${blue("b")}</p></li></ol>`,
        BLUE,
      ),
    ).toBe("<p>Tekst</p>");
  });

  it("keeps the table grid: an emptied cell stays, an emptied row and table go", () => {
    const table =
      "<table><tbody>" +
      `<tr><td><p>A1</p></td><td><p>${blue("B1")}</p></td></tr>` +
      `<tr><td><p>${blue("A2")}</p></td><td><p>${blue("B2")}</p></td></tr>` +
      "<tr><td><p>A3</p></td><td><p>B3</p></td></tr>" +
      "</tbody></table>";
    const out = omitMarkedText(table, BLUE);
    expect(out).toBe(
      "<table><tbody>" +
        "<tr><td><p>A1</p></td><td></td></tr>" +
        "<tr><td><p>A3</p></td><td><p>B3</p></td></tr>" +
        "</tbody></table>",
    );
    // Every row that is left still has both cells.
    const doc = new DOMParser().parseFromString(out, "text/html");
    for (const tr of Array.from(doc.querySelectorAll("tr"))) {
      expect(tr.children).toHaveLength(2);
    }

    const allBlue = `<p>Før</p><table><tbody><tr><td><p>${blue("x")}</p></td></tr></tbody></table>`;
    expect(omitMarkedText(allBlue, BLUE)).toBe("<p>Før</p>");
  });

  it("removes nested formatting with the run, and a wrapper the run filled", () => {
    expect(
      omitMarkedText(
        `<p><span class="tc-blue">Se <strong>vigtigt</strong></span> ok</p>`,
        BLUE,
      ),
    ).toBe("<p>ok</p>");
    expect(
      omitMarkedText(`<p>A <strong>${blue("B")}</strong> C</p>`, BLUE),
    ).toBe("<p>A C</p>");
    // A bold word next to the run stays.
    expect(
      omitMarkedText(`<p><strong>Fed ${blue("blå")}</strong> tekst</p>`, BLUE),
    ).toBe("<p><strong>Fed</strong> tekst</p>");
  });

  it("works for highlight colours as for text colours, and only the chosen ones", () => {
    const html =
      '<p>A <mark class="bg-yellow">gul</mark> B <span class="tc-red">rød</span> C</p>';
    expect(omitMarkedText(html, kinds("bg-yellow"))).toBe(
      '<p>A B <span class="tc-red">rød</span> C</p>',
    );
    expect(omitMarkedText(html, kinds("bg-yellow", "tc-red"))).toBe(
      "<p>A B C</p>",
    );
    // A highlight colour does not match a text colour of the same tone.
    expect(omitMarkedText(`<p>${blue("x")}</p>`, kinds("bg-blue"))).toBe(
      `<p>${blue("x")}</p>`,
    );
  });

  it("omitBodyFor is undefined for no kinds", () => {
    expect(omitBodyFor(undefined)).toBeUndefined();
    expect(omitBodyFor(kinds())).toBeUndefined();
    expect(omitBodyFor(BLUE)!(`<p>${blue("x")}</p>`)).toBe("");
  });
});

/* ------------------------------------------------------------------ */
/*  2. Omit and hide together                                         */
/* ------------------------------------------------------------------ */

function sec(
  id: number,
  parentId: number | null,
  sectionNo: number,
  heading: string,
  body: string,
): SectionData {
  return { id, parentId, sectionNo, heading, body, pfbbSectionId: null };
}

describe("applyExportMarkOptions", () => {
  const sections = [
    sec(1, null, 1, "Omfang", `<p>Tekst ${blue("vejledning")}</p>`),
  ];

  it("'Udelad' wins over 'Skjul' for the same colour: the text is gone", () => {
    const out = applyExportMarkOptions(sections, {
      hideMarkKinds: BLUE,
      omitMarkKinds: BLUE,
    });
    expect(out[0]!.body).toBe("<p>Tekst</p>");
  });

  it("'Skjul' alone keeps the text and drops the colour", () => {
    const out = applyExportMarkOptions(sections, { hideMarkKinds: BLUE });
    expect(out[0]!.body).toBe("<p>Tekst vejledning</p>");
  });

  it("returns the same array with no options, and never changes the input", () => {
    expect(applyExportMarkOptions(sections, {})).toBe(sections);
    const before = sections[0]!.body;
    applyExportMarkOptions(sections, { omitMarkKinds: BLUE });
    expect(sections[0]!.body).toBe(before);
  });
});

/* ------------------------------------------------------------------ */
/*  3. PDF and Word builders                                          */
/* ------------------------------------------------------------------ */

/**
 * The mockup's example, plus a parent whose children are all guidance:
 *   1 Omfang           normal text + a blue line
 *   2 Vådrum           all blue
 *   3 Materialer       normal text
 *   4 Tillæg           no text of its own, children all blue
 *     4.1 Vejl. A      all blue
 *     4.2 Vejl. B      all blue
 *   5 Udførelse        own text, child all blue
 *     5.1 Vejl. C      all blue
 */
function exampleSections(): SectionData[] {
  return [
    sec(
      1,
      null,
      1,
      "Omfang",
      "<p>Entreprisen omfatter lette indervægge.</p>" +
        `<p>${blue("Vejledning: beskriv vådrumsvægge.")}</p>` +
        "<p>Vægge udføres som vist.</p>",
    ),
    sec(2, null, 2, "Vådrum", `<p>${blue("Vejledning: kun ved vådrum.")}</p>`),
    sec(3, null, 3, "Materialer", "<p>Gipsplader af type A.</p>"),
    sec(4, null, 4, "Tillæg", ""),
    sec(41, 4, 1, "Vejl. A", `<p>${blue("Guide A")}</p>`),
    sec(42, 4, 2, "Vejl. B", `<p>${blue("Guide B")}</p>`),
    sec(5, null, 5, "Udførelse", "<p>Montage efter anvisning.</p>"),
    sec(51, 5, 1, "Vejl. C", `<p>${blue("Guide C")}</p>`),
  ];
}

/** Every string `.text` in a pdfmake content tree. */
function pdfTexts(content: Content | Content[]): string[] {
  const out: string[] = [];
  const visit = (n: unknown): void => {
    if (n == null) return;
    if (Array.isArray(n)) return n.forEach(visit);
    if (typeof n !== "object") return;
    const o = n as Record<string, unknown>;
    if (typeof o.text === "string") out.push(o.text);
    else if (o.text != null) visit(o.text);
    if (o.stack) visit(o.stack);
  };
  visit(content);
  return out;
}

function pdfFor(compact: boolean): string[] {
  const doc = buildSpecPdf({
    kind: "workSpec",
    title: "T",
    sections: exampleSections(),
    htmlConverter: (html: string): Content => ({ text: html }),
    includeCoverPage: false,
    includeToc: false,
    compact,
    omitBody: omitBodyFor(BLUE),
  });
  return pdfTexts(doc.content as Content[]);
}

const GUIDANCE = ["Vejledning", "Guide A", "Guide B", "Guide C"];

describe("PDF export with 'Udelad'", () => {
  it("Compact on: the emptied section and the emptied parent are gone", () => {
    const texts = pdfFor(true);
    const joined = texts.join("\n");
    for (const g of GUIDANCE) expect(joined).not.toContain(g);
    expect(texts).toContain("1  Omfang");
    expect(joined).toContain("Entreprisen omfatter lette indervægge.");
    expect(joined).toContain("Vægge udføres som vist.");
    expect(texts).toContain("3  Materialer");
    // 2 became empty: Compact hides it.
    expect(texts).not.toContain("2  Vådrum");
    // 4 had no text and all its children became empty: Compact's
    // existing rule removes the parent too.
    expect(texts).not.toContain("4  Tillæg");
    expect(texts).not.toContain("4.1  Vejl. A");
    // 5 has its own text: it stays, its emptied child goes.
    expect(texts).toContain("5  Udførelse");
    expect(texts).not.toContain("5.1  Vejl. C");
  });

  it("Compact off: the headings stay, with no text", () => {
    const texts = pdfFor(false);
    const joined = texts.join("\n");
    for (const g of GUIDANCE) expect(joined).not.toContain(g);
    expect(texts).toContain("2  Vådrum");
    expect(texts).toContain("4  Tillæg");
    expect(texts).toContain("4.1  Vejl. A");
    expect(texts).toContain("5.1  Vejl. C");
    // The heading of 2 is followed directly by the heading of 3.
    const i = texts.indexOf("2  Vådrum");
    expect(texts[i + 1]).toBe("3  Materialer");
  });

  it("'Udelad' and 'Skjul' on the same colour: the text is gone", () => {
    const doc = buildSpecPdf({
      kind: "workSpec",
      title: "T",
      sections: exampleSections(),
      htmlConverter: (html: string): Content => ({ text: html }),
      includeCoverPage: false,
      includeToc: false,
      compact: true,
      omitBody: omitBodyFor(BLUE),
      stripBody: (html) => html.replace(/<span class="tc-blue">/g, "<span>"),
    });
    const joined = pdfTexts(doc.content as Content[]).join("\n");
    for (const g of GUIDANCE) expect(joined).not.toContain(g);
  });

  it("the composite PDF forwards the option to every chapter", () => {
    const doc = buildCompositePdf({
      cover: { documentType: "X", title: "C" },
      chapters: [
        { kind: "workSpec", title: "Kapitel", sections: exampleSections() },
      ],
      includeCoverPage: false,
      includeToc: false,
      compact: true,
      htmlConverter: (html: string): Content => ({ text: html }),
      omitBody: omitBodyFor(BLUE),
    } as Parameters<typeof buildCompositePdf>[0]);
    const joined = pdfTexts(doc.content as Content[]).join("\n");
    for (const g of GUIDANCE) expect(joined).not.toContain(g);
    expect(joined).toContain("Gipsplader af type A.");
    expect(joined).not.toContain("Vådrum");
  });
});

function payloadWith(sections: SectionData[]): FilePayload {
  return {
    path: "/tmp/t241.moliospec",
    dbVersion: "1.0",
    mtimeMs: 0,
    project: {
      projectGuid: "t241",
      name: "Test",
      projectNumber: "1",
      builder: null,
      createdBySystem: "test",
      createdDate: "2026-12-15",
      modifiedDate: null,
      moliioReferencelistDate: null,
    },
    workSpecs: [],
    bdbs: [
      {
        id: 7,
        name: "BDB 241",
        workSpecId: 1,
        isPfbb: false,
        pfbbMasterId: null,
        revision: null,
        revisionDate: null,
        sectionCount: sections.length,
        designCpId: null,
        productionCpId: null,
      } as FilePayload["bdbs"][number],
    ],
    controlPlans: [],
    contracts: [],
    sectionsByWorkSpec: {},
    sectionsByBdb: { 7: sections },
    cpHeadersByPlan: {},
    cpRowsByPlan: {},
    attachments: [],
    customData: [],
  } as FilePayload;
}

function wordXml(
  data: FilePayload,
  opts: {
    compact: boolean;
    omit?: ReadonlySet<MarkKind>;
    hide?: ReadonlySet<MarkKind>;
  },
): string {
  const bytes = buildSpecDocx({
    data,
    spec: { kind: "bdb", id: 7 },
    compact: opts.compact,
    omitMarkKinds: opts.omit,
    hideMarkKinds: opts.hide,
  });
  return strFromU8(unzipSync(bytes)["word/document.xml"]!);
}

describe("Word export with 'Udelad'", () => {
  it("Compact on: guidance gone, emptied sections and parent gone", () => {
    const xml = wordXml(payloadWith(exampleSections()), {
      compact: true,
      omit: BLUE,
    });
    for (const g of GUIDANCE) expect(xml).not.toContain(g);
    expect(xml).toContain("Entreprisen omfatter lette indervægge.");
    expect(xml).toContain("Vægge udføres som vist.");
    expect(xml).toContain("Materialer");
    expect(xml).toContain("Udførelse");
    expect(xml).not.toContain("Vådrum");
    expect(xml).not.toContain("Tillæg");
    expect(xml).not.toContain("Vejl. A");
    expect(xml).not.toContain("Vejl. C");
  });

  it("Compact off: the headings stay, with no text", () => {
    const xml = wordXml(payloadWith(exampleSections()), {
      compact: false,
      omit: BLUE,
    });
    for (const g of GUIDANCE) expect(xml).not.toContain(g);
    expect(xml).toContain("Vådrum");
    expect(xml).toContain("Tillæg");
    expect(xml).toContain("Vejl. A");
    expect(xml).toContain("Vejl. C");
  });

  it("without the option the guidance is exported as before", () => {
    const xml = wordXml(payloadWith(exampleSections()), { compact: true });
    for (const g of GUIDANCE) expect(xml).toContain(g);
    expect(xml).toContain('<w:color w:val="9ED6FF"/>');
  });

  it("'Skjul' now works in Word too: text stays, colour goes", () => {
    const xml = wordXml(payloadWith(exampleSections()), {
      compact: true,
      hide: BLUE,
    });
    for (const g of GUIDANCE) expect(xml).toContain(g);
    expect(xml).not.toContain('<w:color w:val="9ED6FF"/>');
  });

  it("'Udelad' and 'Skjul' on the same colour: the text is gone", () => {
    const xml = wordXml(payloadWith(exampleSections()), {
      compact: true,
      omit: BLUE,
      hide: BLUE,
    });
    for (const g of GUIDANCE) expect(xml).not.toContain(g);
  });
});

/* ------------------------------------------------------------------ */
/*  4. A real file is only read                                       */
/* ------------------------------------------------------------------ */

const SAMPLE = resolve(
  __dirname,
  "../../../0900 Examples/synthetic-showoff-project.moliospec",
);

describe("exporting with 'Udelad' does not change the file", () => {
  let workDir = "";
  beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), "moliospec-t241-"));
  });
  afterAll(async () => {
    if (workDir) await rm(workDir, { recursive: true, force: true });
  });

  it("same bytes and modification time after a Word and PDF export", async () => {
    const copy = join(workDir, "copy.moliospec");
    const seeded = join(workDir, "seeded.moliospec");
    await copyFile(SAMPLE, copy);

    // Seed one work-area section with a blue line and one with only blue.
    const seed = await openMoliospec(copy);
    const wsId = await (async (): Promise<number> => {
      try {
        const d = readMoliospec(seed);
        const ws = d.workSpecSections.filter(
          (s) => s.work_spec_id === d.workSpecSections[0]!.work_spec_id,
        );
        const edits: Edit[] = [
          {
            target: "workSpec",
            sectionId: ws[0]!.id,
            body: `<p>Synlig tekst 241.</p><p>${blue("Skjult vejledning 241.")}</p>`,
          },
          {
            target: "workSpec",
            sectionId: ws[1]!.id,
            body: `<p>${blue("Kun vejledning 241.")}</p>`,
          },
        ];
        applyEdits(seed, edits);
        await seed.saveAs(seeded);
        return ws[0]!.work_spec_id;
      } finally {
        await seed.close();
      }
    })();

    const sha = async (): Promise<string> =>
      createHash("sha256")
        .update(await readFile(seeded))
        .digest("hex");
    const shaBefore = await sha();
    const mtimeBefore = (await stat(seeded)).mtimeMs;

    // Open the file the way the app does, then export from the payload.
    const h = await openMoliospec(seeded);
    let data: FilePayload;
    try {
      data = buildFilePayload(readMoliospec(h) as MoliospecFile, {
        path: seeded,
        mtimeMs: mtimeBefore,
        migration: null,
      });
    } finally {
      await h.close();
    }
    const docx = buildSpecDocx({
      data,
      spec: { kind: "workSpec", id: wsId },
      compact: true,
      omitMarkKinds: BLUE,
    });
    const xml = strFromU8(unzipSync(docx)["word/document.xml"]!);
    expect(xml).toContain("Synlig tekst 241.");
    expect(xml).not.toContain("vejledning 241");
    const pdf = buildSpecPdf({
      kind: "workSpec",
      title: "T",
      sections: data.sectionsByWorkSpec[wsId]!,
      htmlConverter: (html: string): Content => ({ text: html }),
      compact: true,
      omitBody: omitBodyFor(BLUE),
    });
    const pdfJoined = pdfTexts(pdf.content as Content[]).join("\n");
    expect(pdfJoined).toContain("Synlig tekst 241.");
    expect(pdfJoined).not.toContain("vejledning 241");

    // The guidance is still in the file, and the file is untouched.
    expect(
      data.sectionsByWorkSpec[wsId]!.some((s) =>
        (s.body ?? "").includes("Kun vejledning 241."),
      ),
    ).toBe(true);
    expect(await sha()).toBe(shaBefore);
    expect((await stat(seeded)).mtimeMs).toBe(mtimeBefore);
  });
});
