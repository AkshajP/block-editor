import { describe, expect, it } from "vitest";
import { ContentDocSchema, validateContentTree } from "@block-editor/doc-model";
import { CORE_BASE, flattenTemplate, THESIS_V1, validateTemplateForPublish } from "@block-editor/template";
import { THESIS_CONTENT, THESIS_FIELDS } from "./__fixtures__/thesis";
import { resolve } from "./resolve";
import { allBlocks, blocks } from "./__tests__/helpers";
import type { ResolvedBlock, ResolveResult } from "./types";

const THESIS = flattenTemplate(THESIS_V1, (id, v) => (id === "core-base" && v === 1 ? CORE_BASE : null));

function byId(result: ResolveResult, id: string): ResolvedBlock {
  const queue = allBlocks(result);
  while (queue.length) {
    const b = queue.shift()!;
    if (b.id === id) return b;
    if (b.children) queue.push(...b.children);
  }
  throw new Error(`no block ${id}`);
}
const text = (runs: { text: string }[]) => runs.map((r) => r.text).join("");
const entries = (result: ResolveResult, id: string) =>
  result.generated.find((g) => g.id === id)!.entries.map((e) => text(e.runs));

describe("golden: thesis × tpl_thesis@1", () => {
  const result = resolve(THESIS_CONTENT, THESIS_FIELDS, THESIS);

  it("inputs are valid", () => {
    expect(ContentDocSchema.safeParse(THESIS_CONTENT).success).toBe(true);
    expect(validateContentTree(THESIS_CONTENT).valid).toBe(true);
    expect(validateTemplateForPublish(THESIS).errors).toEqual([]);
  });

  it("lays the document out in the template's regions, each with its own page treatment", () => {
    expect(
      result.regions.map((r) => [r.id, r.kind, r.blocks.length, r.pageNumbering && [r.pageNumbering.numeral, r.pageNumbering.start, r.pageNumbering.startFrom], r.breakBefore])
    ).toEqual([
      ["cover", "template", 0, null, "page"],
      ["prelims", "content", 5, ["lowerRoman", 3, "author"], "page"], // author typed "iii"
      ["main", "content", 3, ["decimal", 1, "template"], "recto"],
      ["end", "content", 1, ["decimal", "continue", "template"], "page"],
    ]);
  });

  it("fills the template-owned cover with field values only", () => {
    const cover = result.regions[0];
    const lines = cover.lines!.map((l) => ("runs" in l ? l.runs : []));
    expect(lines.map((runs) => text(runs))).toEqual([
      "Attention in Low-Resource MT",
      "A. G. Pattanshetty",
      "A thesis submitted for the degree of Doctor of Philosophy",
      "University of Edinburgh",
      "April 2026",
    ]);
    expect(lines[0][1]).toEqual({ text: "MT", marks: [{ t: "italic" }] }); // rich-text title kept
    expect(cover.footer).toBeUndefined();
  });

  it("resolves running footers: fields filled in, page numbers left for layout", () => {
    const main = result.regions.find((r) => r.id === "main")!;
    expect(main.footer?.left).toEqual([{ text: "University of Edinburgh" }]);
    expect(main.footer?.right).toEqual([{ text: "", pageNumber: true }]);
    expect(main.footer?.style).toMatchObject({ size: 9, color: "#555555" });
    expect(result.regions.find((r) => r.id === "prelims")!.footer).toEqual({
      style: expect.any(Object),
      center: [{ text: "", pageNumber: true }],
    });
  });

  it("places generated pages after the prelims content, each on a recto page", () => {
    expect(blocks(result, "prelims").map((b) => b.id)).toEqual(["blk_abstract", "gen_toc", "gen_lof", "gen_lot", "gen_abbr"]);
    for (const id of ["gen_toc", "gen_lof", "gen_lot", "gen_abbr"]) {
      expect(byId(result, id)).toMatchObject({ type: "generated", breakBefore: "recto", style: { size: 18, bold: true } });
    }
  });

  it("builds the table of contents, with numbered and unnumbered entries", () => {
    expect(entries(result, "gen_toc")).toEqual([
      "1  Introduction",
      "1.1  Motivation",
      "2  Method",
      "2.1  Architecture",
      "Interlude",
      "Acknowledgements",
    ]);
    const toc = result.generated.find((g) => g.id === "gen_toc")!;
    expect(toc.entries.every((e) => e.leader === "dots" && e.showPage && e.pages === null)).toBe(true);
    expect(toc.entries[0].pageKeys).toEqual(["blk_ch_intro"]);
  });

  it("lists figures and tables with chapter-relative numbers, matching captions and refs", () => {
    expect(entries(result, "gen_lof")).toEqual(["2.1  Encoder stack", "2.2  "]);
    expect(entries(result, "gen_lot")).toEqual(["2.1  Results"]);
    expect(byId(result, "blk_fig_enc").label?.text).toBe("Figure 2.1: Encoder stack");
    expect(byId(result, "blk_tbl_res").label?.text).toBe("Table 2.1: Results");
    const intro = byId(result, "blk_p_intro").text!;
    expect([intro[3].resolvedLabel, intro[5].resolvedLabel]).toEqual(["Figure 2.1", "Chapter 2"]);
    expect(byId(result, "blk_p_method").text![5].resolvedLabel).toBe("Table 2.1");
  });

  it("lists abbreviations alphabetically", () => {
    expect(entries(result, "gen_abbr")).toEqual([
      "CNN  Convolutional Neural Network",
      "MT  machine translation",
      "RNN  ",
    ]);
  });

  it("evaluates computed and formatted fields", () => {
    expect(result.fields).toMatchObject({ figureCount: 2, bodyWords: 33 });
  });

  it("reports exactly the content problems", () => {
    expect(result.diagnostics.map((d) => `${d.severity} ${d.code} ${d.blockId ?? ""}`)).toEqual([
      "error REQUIRED_MISSING blk_fig_nocap",
      "error REQUIRED_MISSING blk_fig_nocap",
      "warning ABBR_CONFLICT blk_p_method",
      "warning ABBR_NO_EXPANSION blk_p_method",
    ]);
  });

  it("asks layout for every page it needs", () => {
    expect(result.pageRefsPending).toEqual([
      "blk_ch_intro", "blk_s_motivation", "blk_ch_method", "blk_s_arch", "blk_interlude", "blk_ack",
      "blk_fig_enc", "blk_fig_nocap", "blk_tbl_res",
    ]);
  });

  it("matches the golden file", async () => {
    await expect(JSON.stringify(result, null, 2) + "\n").toMatchFileSnapshot("./__golden__/thesis.thesis.resolved.json");
  });
});

describe("golden: thesis × core/base@1 (same content, plain template)", () => {
  const result = resolve(THESIS_CONTENT, THESIS_FIELDS, CORE_BASE);

  it("moves each region's blocks to the region with the same role", () => {
    expect(result.regions.map((r) => [r.id, r.blocks.map((b) => b.id)])).toEqual([
      ["front", ["blk_abstract"]],
      ["body", ["blk_ch_intro", "blk_ch_method", "blk_interlude"]],
      ["back", ["blk_ack"]],
    ]);
  });

  it("still renders: by their level, chapters are plain headings here, numbered in order", () => {
    expect(result.generated).toEqual([]);
    expect(byId(result, "blk_ch_intro").label?.text).toBe("1  ");
    expect(byId(result, "blk_ch_intro").paletteKey).toBe("heading");
    expect(byId(result, "blk_ch_intro").variant).toBeUndefined();
    expect(byId(result, "blk_interlude").label).toBeUndefined();
    expect(byId(result, "blk_ch_method").breakBefore).toBeUndefined();
    expect(byId(result, "blk_fig_enc").label?.text).toBe("Figure 1: Encoder stack");
    expect(result.diagnostics.map((d) => `${d.code} ${d.blockId ?? ""}`)).toEqual([
      "REGION_REMAPPED ",
      "REGION_REMAPPED ",
      "REGION_REMAPPED ",
    ]);
  });

  it("matches the golden file", async () => {
    await expect(JSON.stringify(result, null, 2) + "\n").toMatchFileSnapshot("./__golden__/thesis.core-base.resolved.json");
  });
});
