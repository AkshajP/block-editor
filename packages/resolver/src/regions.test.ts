import { describe, expect, it } from "vitest";
import type { Block, ContentDoc, RegionContent } from "@block-editor/doc-model";
import { CORE_BASE, flattenTemplate, REPORT_V1, THESIS_V1 } from "@block-editor/template";
import { rehomeContent } from "./regions";
import { resolve } from "./resolve";
import type { ResolveResult } from "./types";

const parent = (id: string, v: number) => (id === "core-base" && v === 1 ? CORE_BASE : null);
const REPORT = flattenTemplate(REPORT_V1, parent);
const THESIS = flattenTemplate(THESIS_V1, parent);
const FIELDS = { title: [{ text: "Bridge Study" }], authors: "K. Girish, A. Sen", institution: "IIT Madras", reportDate: "2026-12-19" };

const p = (id: string, text: string): Block => ({ id, type: "paragraph", attrs: {}, text: [{ text }] }) as Block;
const sec = (id: string, title: string, children: Block[] = []): Block =>
  ({ id, type: "section", attrs: { title: [{ text: title }], numbered: true }, children }) as Block;
const docOf = (regions: Record<string, RegionContent>): ContentDoc => ({ schemaVersion: 1, regions });
const region = (r: ResolveResult, id: string) => r.regions.find((x) => x.id === id)!;
const text = (runs?: { text: string }[]) => (runs ?? []).map((x) => x.text).join("");
const codes = (r: ResolveResult) => r.diagnostics.map((d) => d.code);

describe("report template: four regions, each with its own pages", () => {
  const result = resolve(
    docOf({
      prelims: { blocks: [sec("blk_ack", "Acknowledgements", [p("blk_p1", "Thanks.")])] },
      main: { blocks: [sec("blk_intro", "Introduction", [p("blk_p2", "Body text.")])] },
      end: { blocks: [sec("blk_refs", "References", [p("blk_p3", "Smith 2020.")])] },
    }),
    FIELDS,
    REPORT
  );

  it("renders the cover from template text and fields, with no number, border, or footer", () => {
    const cover = region(result, "cover");
    const [title, fields] = cover.lines!;
    expect("runs" in title && text(title.runs)).toBe("Bridge Study");
    expect("fieldTable" in fields && fields.fieldTable.rows.map((r) => [text(r.label), text(r.value)])).toEqual([
      ["Authors", "K. Girish, A. Sen"],
      ["Institute name", "IIT Madras"],
      ["Date", "19 December 2026"],
    ]);
    expect([cover.pageNumbering, cover.footer, cover.border]).toEqual([null, undefined, undefined]);
  });

  it("numbers prelims in roman with an italic footer: institution left, page right", () => {
    const prelims = region(result, "prelims");
    expect(prelims.pageNumbering).toEqual({ numeral: "lowerRoman", start: 1, startFrom: "template" });
    expect(text(prelims.footer?.left)).toBe("IIT Madras");
    expect(prelims.footer?.right).toEqual([{ text: "", pageNumber: true }]);
    expect(prelims.footer?.style).toMatchObject({ italic: true, size: 9 });
  });

  it("gives the main region a border and a regular footer, numbered from 1", () => {
    const main = region(result, "main");
    expect(main.border).toEqual({ width: 0.75, color: "#333333", style: "solid", inset: 24 });
    expect(main.pageNumbering?.start).toBe(1);
    expect(main.footer?.style).not.toHaveProperty("italic");
  });

  it("continues numbering into the end pages, which have their own body style", () => {
    const end = region(result, "end");
    expect(end.pageNumbering).toEqual({ numeral: "decimal", start: "continue", startFrom: "template" });
    expect(end.footer).toEqual({ style: expect.any(Object), center: [{ text: "", pageNumber: true }] });
    const endPara = end.blocks[0].children![0];
    const mainPara = region(result, "main").blocks[0].children![0];
    expect(endPara.style?.size).toBe(10); // paragraph@end
    expect(mainPara.style?.size).toBe(11);
  });

  it("places the contents page in prelims and reports nothing", () => {
    expect(region(result, "prelims").blocks.map((b) => b.id)).toEqual(["blk_ack", "gen_toc"]);
    expect(result.diagnostics).toEqual([]);
  });
});

describe("author page-number overrides", () => {
  const run = (pageStart: string, template = REPORT) =>
    resolve(docOf({ prelims: { blocks: [], pageStart }, main: { blocks: [] } }), FIELDS, template);

  it.each([
    ["iii", 3],
    ["III", 3],
    ["3", 3],
    ["c", 100],
  ])("parses %s in the region's roman style as %i", (input, value) => {
    expect(region(run(input), "prelims").pageNumbering).toEqual({ numeral: "lowerRoman", start: value, startFrom: "author" });
  });

  it("keeps the template's start for unparseable input, with a warning", () => {
    const r = run("page five");
    expect(region(r, "prelims").pageNumbering?.startFrom).toBe("template");
    expect(codes(r)).toEqual(["INVALID_PAGE_START"]);
  });

  it("ignores overrides the template locks, and on unnumbered regions", () => {
    const locked = {
      ...REPORT,
      regions: REPORT.regions.map((r) =>
        r.id === "prelims" ? { ...r, pageNumbering: { ...r.pageNumbering!, authorOverride: false } } : r
      ),
    };
    expect(codes(run("iii", locked))).toEqual(["PAGE_START_LOCKED"]);
    const r = resolve(docOf({ cover: { blocks: [], pageStart: "2" } }), FIELDS, REPORT);
    expect(codes(r)).toEqual(["PAGE_START_UNNUMBERED"]);
  });
});

describe("region rules", () => {
  it("enforces a region's top-level block types", () => {
    const r = resolve(docOf({ main: { blocks: [p("blk_loose", "Not in a chapter")] } }), {}, THESIS);
    expect(r.diagnostics.filter((d) => d.code === "TOP_LEVEL_NOT_ALLOWED")).toEqual([
      expect.objectContaining({ blockId: "blk_loose", severity: "warning" }),
    ]);
  });

  it("ignores author blocks in template-owned regions", () => {
    const r = resolve(docOf({ cover: { blocks: [p("blk_x", "sneaky")] }, main: { blocks: [] } }), FIELDS, REPORT);
    expect(region(r, "cover").blocks).toEqual([]);
    expect(codes(r)).toEqual(["TEMPLATE_REGION_CONTENT"]);
  });

  it("never drops content: unknown regions without a role go to the last content region", () => {
    const r = resolve(docOf({ appendix: { blocks: [sec("blk_a", "Appendix A")] } }), FIELDS, REPORT);
    expect(region(r, "end").blocks.map((b) => b.id)).toEqual(["blk_a"]);
    expect(codes(r)).toEqual(["REGION_REMAPPED"]);
  });

  it("runs counters across regions in template order", () => {
    const r = resolve(
      docOf({ end: { blocks: [sec("blk_z", "Z")] }, main: { blocks: [sec("blk_a", "A"), sec("blk_b", "B")] } }),
      FIELDS,
      REPORT
    );
    // main comes before end in the template, whatever the content's key order
    expect(region(r, "main").blocks.map((b) => b.counters.section1)).toEqual([1, 2]);
    expect(region(r, "end").blocks[0].label).toBeUndefined(); // section1 counts body-role sections only
  });
});

describe("template lines in content regions", () => {
  const spec = {
    ...REPORT,
    styles: { ...REPORT.styles, key: { bold: true }, frame: { border: { width: 0.5 } } },
    regions: REPORT.regions.map((r) =>
      r.id === "main"
        ? {
            ...r,
            lines: [
              { style: "coverTitle", runs: [{ field: "title" }] },
              { style: "frame", fieldTable: { fields: ["authors", "reportDate"], labelStyle: "key" } },
            ],
          }
        : r
    ),
  };
  const result = resolve(docOf({ main: { blocks: [sec("blk_intro", "Introduction")] } }), FIELDS, spec);

  it("prints a title block and a field table before the region's blocks", () => {
    const main = region(result, "main");
    expect(main.blocks.map((b) => b.id)).toEqual(["blk_intro"]);
    const [title, table] = main.lines!;
    expect("runs" in title && text(title.runs)).toBe("Bridge Study");
    if (!("fieldTable" in table)) throw new Error("expected a field table");
    expect(table.style).toEqual({ border: { width: 0.5 } });
    expect(table.fieldTable.labelStyle).toEqual({ bold: true });
    expect(table.fieldTable.rows.map((r) => [r.field, text(r.label), text(r.value)])).toEqual([
      ["authors", "Authors", "K. Girish, A. Sen"],
      ["reportDate", "Date", "19 December 2026"],
    ]);
  });

  it("leaves regions without lines alone", () => {
    expect(region(result, "prelims").lines).toBeUndefined();
  });
});

describe("rehomeContent (template switch)", () => {
  const BASE = CORE_BASE;

  it("moves regions by role into the new template's regions, in template order", () => {
    const { content, moved } = rehomeContent(
      docOf({
        back: { role: "back", blocks: [sec("blk_b", "Refs")] },
        front: { role: "front", blocks: [p("blk_f", "Preface")], pageStart: "3" },
        body: { role: "body", blocks: [sec("blk_m", "Intro")] },
      }),
      THESIS
    );
    expect(Object.keys(content.regions)).toEqual(["prelims", "main", "end"]);
    expect(content.regions.prelims).toEqual({ role: "front", blocks: [p("blk_f", "Preface")] });
    expect(content.regions.main.blocks.map((b) => b.id)).toEqual(["blk_m"]);
    expect(content.regions.end.blocks.map((b) => b.id)).toEqual(["blk_b"]);
    expect(moved).toEqual([
      { from: "back", to: "end", blocks: 1 },
      { from: "front", to: "prelims", blocks: 1 },
      { from: "body", to: "main", blocks: 1 },
    ]);
  });

  it("keeps blocks of a region that became a template region, and its page start", () => {
    const { content, moved } = rehomeContent(
      docOf({ cover: { blocks: [p("blk_c", "Old cover")], pageStart: "2" }, prelims: { blocks: [p("blk_p", "Kept")] } }),
      THESIS
    );
    expect(content.regions.prelims.blocks.map((b) => b.id)).toEqual(["blk_p", "blk_c"]);
    expect(content.regions.cover).toEqual({ blocks: [], pageStart: "2", role: "front" });
    expect(moved).toEqual([{ from: "cover", to: "prelims", blocks: 1 }]);
  });

  it("is the identity (plus roles) when the regions already match", () => {
    const doc = docOf({ front: { blocks: [] }, body: { blocks: [sec("blk_a", "A")] }, back: { blocks: [] } });
    const { content, moved } = rehomeContent(doc, BASE);
    expect(moved).toEqual([]);
    expect(content.regions.body).toEqual({ role: "body", blocks: [sec("blk_a", "A")] });
  });
});

describe("watermarks", () => {
  const withMarks = {
    ...REPORT,
    styles: { ...REPORT.styles, mark: { inherit: "base", size: 72, bold: true, color: "#cc0000" } },
    watermark: { items: [{ text: "DRAFT", style: "mark", rotate: -45 }] },
    regions: REPORT.regions.map((r) =>
      r.id === "cover"
        ? { ...r, watermark: null }
        : r.id === "end"
          ? { ...r, watermark: { items: [{ image: { assetId: "ast_logo" }, opacity: 0.3 }, { text: "Appendix", position: "bottom" as const, offset: { y: -12 }, layer: "front" as const }, { text: "  " }] } }
          : r
    ),
  };
  const result = resolve(docOf({}), FIELDS, withMarks);

  it("puts the document's watermark on every region that doesn't set its own", () => {
    for (const id of ["prelims", "main"])
      expect(region(result, id).watermark).toEqual({
        items: [{ text: "DRAFT", style: expect.objectContaining({ size: 72, bold: true, font: "Source Serif 4" }), position: "center", offset: { x: 0, y: 0 }, opacity: 0.15, rotate: -45, layer: "behind" }],
      });
  });

  it("lets a region turn it off or stack its own items (text over a logo), dropping empty text", () => {
    expect(region(result, "cover").watermark).toBeUndefined();
    expect(region(result, "end").watermark).toEqual({
      items: [
        { image: { assetId: "ast_logo", width: 50 }, position: "center", offset: { x: 0, y: 0 }, opacity: 0.3, rotate: 0, layer: "behind" },
        { text: "Appendix", position: "bottom", offset: { x: 0, y: -12 }, opacity: 0.15, rotate: 0, layer: "front" },
      ],
    });
  });

  it("leaves regions without one alone", () => {
    expect(resolve(docOf({}), FIELDS, REPORT).regions.every((r) => r.watermark === undefined)).toBe(true);
  });
});

describe("image lines", () => {
  it("puts a template image in the flow, styled like any line", () => {
    const spec = {
      ...REPORT,
      regions: REPORT.regions.map((r) => (r.id === "cover" ? { ...r, lines: [{ style: "coverTitle", image: { assetId: "ast_crest" } }, ...(r.lines ?? [])] } : r)),
    };
    const cover = region(resolve(docOf({}), FIELDS, spec), "cover");
    expect(cover.lines?.[0]).toEqual({ style: expect.objectContaining({ align: "center" }), image: { assetId: "ast_crest", width: 30 } });
    expect(cover.lines).toHaveLength(3);
  });
});
