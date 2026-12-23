import { describe, expect, it } from "vitest";
import { type Block, type BlockId, BlockSchema } from "@block-editor/doc-model";
import {
  allowedMarks,
  createBlock,
  missingParts,
  paletteEntryFor,
  paletteOf,
  stripMarks,
  validateAuthoring,
} from "./authoring";
import { CORE_BASE } from "./core-base";
import { flattenTemplate } from "./flatten";
import { THESIS_V1 } from "./templates/thesis";
import type { PaletteEntry, TemplateSpec } from "./types";
import { validateTemplateForPublish } from "./validate";

const thesis = flattenTemplate(THESIS_V1, (id, v) => (id === "core-base" && v === 1 ? CORE_BASE : null));

function ids() {
  let n = 0;
  return () => `blk_${n++}` as BlockId;
}

function withPalette(palette: Record<string, PaletteEntry | null>): TemplateSpec {
  return { ...CORE_BASE, authoring: { palette } };
}

describe("palette", () => {
  it("is undefined for templates without an authoring section", () => {
    expect(paletteOf({ ...CORE_BASE, authoring: undefined })).toBeUndefined();
  });

  it("core/base offers the basic blocks and publishes cleanly", () => {
    expect(paletteOf(CORE_BASE)!.map((p) => p.entry.label)).toEqual([
      "Text", "Heading", "List", "Image", "Table", "Table (boxed)", "Code", "Quote", "Equation",
    ]);
    expect(validateTemplateForPublish(CORE_BASE)).toEqual({ valid: true, errors: [] });
  });

  it("thesis adds Chapter, requires image captions, and removes Code", () => {
    const palette = paletteOf(thesis)!;
    expect(palette.map((p) => p.key)).toEqual(["paragraph", "heading", "list", "figure", "table", "tableBoxed", "quote", "equation", "chapter"]);
    expect(palette.find((p) => p.key === "figure")!.entry.require).toEqual(["title", "alt"]);
    expect(validateTemplateForPublish(thesis)).toEqual({ valid: true, errors: [] });
  });

  it("matches content blocks to entries by base type and variant", () => {
    const palette = paletteOf(thesis)!;
    const chapter = { id: "blk_c", type: "section", attrs: { title: [], numbered: true, variant: "chapter" }, children: [] } as Block;
    const heading = { id: "blk_h", type: "section", attrs: { title: [], numbered: true }, children: [] } as Block;
    const odd = { id: "blk_o", type: "section", attrs: { title: [], numbered: true, variant: "sidebar" }, children: [] } as Block;
    expect(paletteEntryFor(palette, chapter)?.key).toBe("chapter");
    expect(paletteEntryFor(palette, heading)?.key).toBe("heading");
    expect(paletteEntryFor(palette, odd)).toBeUndefined();
  });
});

describe("createBlock", () => {
  it("builds valid content for every entry of every system template", () => {
    for (const spec of [CORE_BASE, thesis]) {
      for (const { key } of paletteOf(spec)!) {
        expect(BlockSchema.safeParse(createBlock(spec, key, ids())).success).toBe(true);
      }
    }
  });

  it("builds a compound chapter: defaults and initial children, but no variant (a section's comes from its level)", () => {
    expect(createBlock(thesis, "chapter", ids())).toEqual({
      id: "blk_0",
      type: "section",
      attrs: { title: [], numbered: true },
      children: [{ id: "blk_1", type: "paragraph", attrs: {}, text: [] }],
    });
  });

  it("gives lists, tables, and quotes their intrinsic structure", () => {
    const table = createBlock(CORE_BASE, "table", ids()) as Extract<Block, { type: "table" }>;
    expect(table.children).toHaveLength(3);
    expect((table.children[0] as { children: Block[] }).children).toHaveLength(2);
    const list = createBlock(CORE_BASE, "list", ids()) as Extract<Block, { type: "list" }>;
    expect(list.children[0].type).toBe("listItem");
  });
});

describe("requirements and marks", () => {
  const figureEntry: PaletteEntry = { label: "Image", base: "figure", require: ["title", "alt"] };
  const figure = (title: unknown[], alt: string) =>
    ({ id: "blk_f", type: "figure", attrs: { assetId: "ast_1", title, alt, numbered: true } }) as Block;

  it("reports empty required parts; whitespace counts as empty", () => {
    expect(missingParts(figureEntry, figure([], ""))).toEqual(["title", "alt"]);
    expect(missingParts(figureEntry, figure([{ text: "  " }], "x"))).toEqual(["title"]);
    expect(missingParts(figureEntry, figure([{ text: "Cat" }], "a cat"))).toEqual([]);
  });

  it("strips disallowed marks, including inside footnotes", () => {
    const allowed = allowedMarks({ label: "Chapter", base: "section", marks: ["bold"] });
    const { inlines, stripped } = stripMarks(
      [
        { text: "A", marks: [{ t: "italic" }, { t: "bold" }] },
        { text: "B", marks: [{ t: "underline" }] },
        { type: "footnote", content: [{ text: "C", marks: [{ t: "strike" }] }] },
      ],
      allowed
    );
    expect(inlines).toEqual([
      { text: "A", marks: [{ t: "bold" }] },
      { text: "B" },
      { type: "footnote", content: [{ text: "C" }] },
    ]);
    expect(stripped).toEqual(["italic", "strike", "underline"]);
  });

  it("leaves text alone when all marks are allowed", () => {
    const inlines = [{ text: "A", marks: [{ t: "italic" as const }] }];
    expect(stripMarks(inlines, allowedMarks(undefined)).inlines).toBe(inlines);
  });
});

describe("validateAuthoring", () => {
  it("rejects two entries that insert the same base + variant", () => {
    const errors = validateAuthoring(
      withPalette({ a: { label: "A", base: "paragraph" }, b: { label: "B", base: "paragraph" } })
    );
    expect(errors).toEqual([expect.stringContaining("both insert paragraph")]);
  });

  it("rejects requiring or focusing parts the base type doesn't have", () => {
    const errors = validateAuthoring(
      withPalette({ p: { label: "P", base: "paragraph", require: ["title"], focus: "alt" } })
    );
    expect(errors).toHaveLength(2);
  });

  it("rejects unknown, disallowed, and self-containing children", () => {
    expect(validateAuthoring(withPalette({ q: { label: "Q", base: "quote", children: ["ghost"] } }))).toEqual([
      expect.stringContaining('unknown palette entry "ghost"'),
    ]);
    expect(
      validateAuthoring(
        withPalette({ h: { label: "H", base: "section" }, q: { label: "Q", base: "quote", children: ["h"] } })
      )
    ).toEqual([expect.stringContaining("section (\"h\") can't be a child of quote")]);
    expect(
      validateAuthoring(withPalette({ s: { label: "S", base: "section", children: ["s"] } }))
    ).toEqual([expect.stringContaining("contains itself")]);
  });

  it("rejects defaults that produce invalid content or set the variant", () => {
    expect(
      validateAuthoring(withPalette({ t: { label: "T", base: "table", defaults: { columns: "two" } } }))
    ).toEqual([expect.stringContaining("creates an invalid table block")]);
    expect(
      validateAuthoring(withPalette({ p: { label: "P", base: "paragraph", defaults: { variant: "x" } } }))
    ).toEqual([expect.stringContaining('must not set "variant"')]);
  });
});
