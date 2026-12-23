import { describe, expect, it } from "vitest";
import type { Block, ContentDoc } from "@block-editor/doc-model";
import { CORE_BASE, flattenTemplate, THESIS_V1 } from "@block-editor/template";
import { resolve } from "./resolve";
import { allBlocks, blocks } from "./__tests__/helpers";
import type { Diagnostic } from "./types";

const NO_PALETTE = { ...CORE_BASE, authoring: undefined };
const THESIS = flattenTemplate(THESIS_V1, (id, v) => (id === "core-base" && v === 1 ? CORE_BASE : null));
const FIELDS = {
  title: [{ text: "T" }],
  author: "A",
  supervisor: "S",
  institution: "I",
  submittedOn: "2026-04-02",
};

/** A top-level section in the thesis body: a Chapter by its level. */
const chapter = (id: string, title: unknown[], children: Block[] = []): Block =>
  ({ id, type: "section", attrs: { title, numbered: true }, children }) as Block;
const heading = (id: string, title: string, children: Block[] = []): Block =>
  ({ id, type: "section", attrs: { title: [{ text: title }], numbered: true }, children }) as Block;
const figure = (id: string, title: unknown[], alt: string): Block =>
  ({ id, type: "figure", attrs: { assetId: "ast_1", title, alt, numbered: true } }) as Block;
/** Content in one body region: "main" under the thesis template, "body" under core-base. */
const doc = (body: Block[], region = "main"): ContentDoc => ({
  schemaVersion: 1,
  regions: { [region]: { blocks: body, role: "body" } },
});
const codes = (ds: Diagnostic[]) => ds.map((d) => `${d.code}:${d.blockId ?? ""}`);

describe("authoring — thesis template", () => {
  const content = doc([
    chapter("blk_c1", [{ text: "Introduction", marks: [{ t: "bold" }, { t: "underline" }] }], [
      heading("blk_h", "Background", [figure("blk_f_ok", [{ text: "Encoder" }], "an encoder")]),
      figure("blk_f_bad", [], ""),
    ]),
    chapter("blk_c2", [{ text: "Method" }]),
  ]);
  const result = resolve(content, FIELDS, THESIS);
  const [c1, c2] = blocks(result, "main");

  it("starts every chapter on a right-hand page — a template rule, not content", () => {
    expect(c1.breakBefore).toBe("recto");
    expect(c2.breakBefore).toBe("recto");
    expect(c1.children![0].breakBefore).toBeUndefined();
  });

  it("labels chapters 'Chapter N' above the title in the template's italic style", () => {
    expect(c2.label).toMatchObject({ placement: "above", text: "Chapter 2" });
    expect(c1.label!.runs[0].style).toMatchObject({ italic: true, align: "center" });
    expect(c1.style).toMatchObject({ align: "center", size: 24 });
  });

  it("strips author marks from chapter titles, everywhere downstream", () => {
    expect(c1.text).toEqual([{ text: "Introduction" }]);
    expect(c1.attrs.title).toEqual([{ text: "Introduction" }]);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: "MARK_NOT_ALLOWED", blockId: "blk_c1", message: expect.stringContaining("bold, underline") })
    );
  });

  it("requires image captions and alt text", () => {
    expect(codes(result.diagnostics).filter((c) => c.startsWith("REQUIRED_MISSING"))).toEqual([
      "REQUIRED_MISSING:blk_f_bad",
      "REQUIRED_MISSING:blk_f_bad",
    ]);
    expect(result.diagnostics.find((d) => d.code === "REQUIRED_MISSING")?.severity).toBe("error");
  });

  it("records which palette entry each block matches", () => {
    expect(c1.paletteKey).toBe("chapter");
    expect(c1.variant).toBe("chapter");
    expect(c1.children![0].paletteKey).toBe("heading");
    expect(c1.children![0].children![0].paletteKey).toBe("figure");
  });

  it("flags blocks the template doesn't offer", () => {
    const withCode = doc([
      chapter("blk_c", [{ text: "X" }], [{ id: "blk_code", type: "code", attrs: { code: "x" } } as Block]),
    ]);
    expect(codes(resolve(withCode, FIELDS, THESIS).diagnostics)).toEqual(["NOT_IN_PALETTE:blk_code"]);
  });

  it("allows author marks where the template does", () => {
    const p = { id: "blk_p", type: "paragraph", attrs: {}, text: [{ text: "x", marks: [{ t: "underline" }] }] } as Block;
    const r = resolve(doc([chapter("blk_c", [{ text: "X" }], [p])]), FIELDS, THESIS);
    expect(blocks(r, "main")[0].children![0].text).toEqual([{ text: "x", marks: [{ t: "underline" }] }]);
    expect(r.diagnostics).toEqual([]);
  });
});

describe("section types come from levels", () => {
  it("a section's level decides its type, whatever the content stores", () => {
    const stray = { ...heading("blk_stray", "Stray"), attrs: { title: [{ text: "Stray" }], numbered: true, variant: "sidebar" } } as Block;
    const r = resolve(
      doc([chapter("blk_c1", [{ text: "One" }], [heading("blk_h", "Sub", [heading("blk_hh", "Subsub")])]), stray]),
      FIELDS,
      THESIS
    );
    const [c1, s] = blocks(r, "main");
    // A top-level section in the body is a Chapter, so there's no bare
    // top-level heading to number alongside the chapters.
    expect([s.paletteKey, s.variant, s.label?.text]).toEqual(["chapter", "chapter", "Chapter 2"]);
    expect(c1.children![0].paletteKey).toBe("heading");
    expect(c1.children![0].label?.text.trim()).toBe("1.1");
    expect(c1.children![0].variant).toBeUndefined();
    expect(c1.children![0].children![0].paletteKey).toBe("heading");
    expect(codes(r.diagnostics)).toEqual([]);
  });

  it("a top-level section elsewhere takes that region's levels (plain in prelims)", () => {
    const content: ContentDoc = { schemaVersion: 1, regions: { prelims: { blocks: [heading("blk_a", "Preface")], role: "front" } } };
    const [a] = blocks(resolve(content, FIELDS, THESIS), "prelims");
    expect(a.paletteKey).toBe("heading");
    expect(a.variant).toBeUndefined();
  });
});

describe("authoring — templates without requirements", () => {
  it("a template without a palette applies no authoring rules", () => {
    const r = resolve(doc([heading("blk_h", "A", [figure("blk_f", [], "")])], "body"), { title: [{ text: "T" }] }, NO_PALETTE);
    expect(r.diagnostics).toEqual([]);
    expect(blocks(r, "body")[0].paletteKey).toBeUndefined();
  });

  it("warns about variants that no rule handles, and renders them plainly", () => {
    const odd = { id: "blk_o", type: "paragraph", attrs: { variant: "sidebar" }, text: [{ text: "x" }] } as Block;
    const r = resolve(doc([heading("blk_h", "A", [odd])], "body"), { title: [{ text: "T" }] }, NO_PALETTE);
    expect(codes(r.diagnostics)).toEqual(["UNKNOWN_VARIANT:blk_o"]);
    expect(blocks(r, "body")[0].children![0].style).toMatchObject({ align: "justify", indentFirstLine: 18 }); // core-base body style
  });

  it("core/base offers the basics without requirements", () => {
    const r = resolve(doc([heading("blk_h", "A", [figure("blk_f", [], "")])], "body"), { title: [{ text: "T" }] }, CORE_BASE);
    expect(r.diagnostics).toEqual([]);
    expect(blocks(r, "body")[0].children![0].paletteKey).toBe("figure");
  });
});
