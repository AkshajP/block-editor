import { describe, expect, it } from "vitest";
import type { Block, ContentDoc } from "@block-editor/doc-model";
import { CORE_BASE } from "./core-base";
import { flattenTemplate } from "./flatten";
import { plainSectionItem, sectionItemAt, sectionTypeChanges, sectionVariantAt, typeSections, validateLevels } from "./levels";
import { paletteOf } from "./authoring";
import { THESIS_V1 } from "./templates/thesis";
import type { TemplateSpec } from "./types";
import { validateTemplateForPublish } from "./validate";

const thesis = flattenTemplate(THESIS_V1, (id, v) => (id === "core-base" && v === 1 ? CORE_BASE : null));

const section = (id: string, children: Block[] = [], extra: Record<string, unknown> = {}): Block =>
  ({ id: `blk_${id}`, type: "section", attrs: { title: [{ text: id }], numbered: true, ...extra }, children }) as Block;
const paragraph = (id: string): Block => ({ id: `blk_${id}`, type: "paragraph", attrs: {}, text: [{ text: id }] }) as Block;
const doc = (regions: Record<string, Block[]>): ContentDoc => ({
  schemaVersion: 1,
  regions: Object.fromEntries(Object.entries(regions).map(([id, blocks]) => [id, { blocks }])),
});
const variantOf = (b: Block) => (b.attrs as { variant?: string }).variant;

/** A template with Part › Chapter › Heading in main. */
const withParts: TemplateSpec = {
  ...thesis,
  regions: thesis.regions.map((r) => (r.id === "main" ? { ...r, levels: ["part", "chapter"] } : r)),
  authoring: { palette: { ...thesis.authoring!.palette, part: { label: "Part", base: "section", variant: "part", require: ["title"] } } },
};

describe("sectionItemAt", () => {
  it("reads the region's levels, then falls back to the plain section entry", () => {
    expect(sectionItemAt(thesis, "main", 1)?.key).toBe("chapter");
    expect(sectionItemAt(thesis, "main", 2)?.key).toBe("heading");
    expect(sectionItemAt(thesis, "main", 5)?.key).toBe("heading");
    expect(sectionItemAt(thesis, "prelims", 1)?.key).toBe("heading");
    expect(sectionVariantAt(thesis, "main", 1)).toBe("chapter");
    expect(sectionVariantAt(thesis, "main", 2)).toBeUndefined();
    expect(sectionVariantAt(thesis, "end", 1)).toBeUndefined();
  });

  it("is undefined without a palette, or when the plain entry is removed", () => {
    expect(sectionItemAt({ regions: thesis.regions }, "main", 1)).toBeUndefined();
    const noPlain = { ...thesis, authoring: { palette: { ...thesis.authoring!.palette, heading: null } } };
    expect(sectionItemAt(noPlain, "main", 2)).toBeUndefined();
    expect(plainSectionItem(paletteOf(noPlain)!)).toBeUndefined();
  });
});

describe("typeSections", () => {
  it("types sections by region and depth, overriding any stored variant", () => {
    const typed = typeSections(
      doc({
        main: [section("c1", [paragraph("p"), section("s11", [section("s111")])]), section("c2", [], { variant: "bogus" })],
        prelims: [section("abstract", [], { variant: "chapter" })],
      }),
      thesis
    );
    const [c1, c2] = typed.regions.main.blocks as Extract<Block, { type: "section" }>[];
    expect(variantOf(c1)).toBe("chapter");
    expect(variantOf(c2)).toBe("chapter");
    const s11 = c1.children[1] as Extract<Block, { type: "section" }>;
    expect(variantOf(s11)).toBeUndefined();
    expect(variantOf(s11.children[0])).toBeUndefined();
    expect(variantOf(typed.regions.prelims.blocks[0])).toBeUndefined();
  });

  it("follows deeper levels (Part › Chapter › Heading)", () => {
    const typed = typeSections(doc({ main: [section("part", [section("ch", [section("h")])])] }), withParts);
    const part = typed.regions.main.blocks[0] as Extract<Block, { type: "section" }>;
    const ch = part.children[0] as Extract<Block, { type: "section" }>;
    expect([variantOf(part), variantOf(ch), variantOf(ch.children[0])]).toEqual(["part", "chapter", undefined]);
  });

  it("returns the same content when every section is already typed", () => {
    const content = doc({ prelims: [section("a", [paragraph("p")])], main: [paragraph("x")] });
    expect(typeSections(content, thesis)).toBe(content);
  });
});

describe("sectionTypeChanges", () => {
  const content = doc({
    main: [section("c1", [section("s11"), section("s12")]), section("c2", [section("s21")])],
    prelims: [section("abstract")],
  });

  it("is empty when every section keeps its type", () => {
    expect(sectionTypeChanges(content, thesis, content, thesis)).toEqual([]);
  });

  it("counts sections whose level means something else under the new template", () => {
    // Adding Part above Chapter: chapters become Parts, headings Chapters.
    expect(sectionTypeChanges(content, thesis, content, withParts)).toEqual([
      { from: "Chapter", to: "Part", count: 2 },
      { from: "Heading", to: "Chapter", count: 3 },
    ]);
    // A template without chapters: they become plain headings.
    expect(sectionTypeChanges(content, thesis, content, CORE_BASE)).toEqual([{ from: "Chapter", to: "Heading", count: 2 }]);
  });
});

describe("validateLevels", () => {
  it("passes for the thesis template", () => {
    expect(validateLevels(thesis)).toEqual([]);
    expect(validateLevels(withParts)).toEqual([]);
  });

  it("rejects unknown, non-section and repeated entries, and template regions", () => {
    const regions = thesis.regions.map((r) =>
      r.id === "main" ? { ...r, levels: ["chapter", "nope", "figure", "chapter"] } : r.id === "cover" ? { ...r, levels: ["chapter"] } : r
    );
    expect(validateLevels({ ...thesis, regions })).toEqual([
      "regions.cover.levels: template regions hold no author blocks",
      'regions.main.levels[1] references unknown palette entry "nope"',
      'regions.main.levels[2]: "figure" is a figure, not a section',
      'regions.main.levels: "chapter" is at more than one level',
    ]);
  });

  it("rejects a section variant no region places", () => {
    const regions = thesis.regions.map((r) => (r.id === "main" ? { ...r, levels: undefined } : r));
    expect(validateLevels({ ...thesis, regions })).toEqual([
      "authoring.palette.chapter is a section variant, but no region's levels place it",
    ]);
  });

  it("is part of publish validation, and checks skeleton sections against their level", () => {
    const regions = thesis.regions.map((r) => (r.id === "prelims" ? { ...r, levels: ["chapter"] } : r));
    expect(validateTemplateForPublish({ ...thesis, regions }).errors).toEqual([
      'skeleton[0] ("abstract"): a top-level section in "prelims" is "chapter", not "heading"',
      'skeleton[1] ("acknowledgements"): a top-level section in "prelims" is "chapter", not "heading"',
    ]);
  });
});
