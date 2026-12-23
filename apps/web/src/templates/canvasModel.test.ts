import { listMacros } from "@block-editor/macros";
import { CORE_BASE, flattenTemplate, REPORT_V1 } from "@block-editor/template";
import { describe, expect, it } from "vitest";

import { addWatermarkItem, applyStyle, autoStyleName, copyWatermark, effectiveStyleOf, insertFieldTable, insertGenerated, insertImageLine, insertLine, insertRegion, moveWatermarkItem, newField, pruneStyles, removeRegion, removeWatermarkItem, ruleKeyFor, setWatermark, styleNameAt, stylesOfLine, styleUses,updateLineImage, updateWatermarkItem } from "./canvasModel";
import { effectiveSpec, specIssues } from "./model";

const parentFlat = flattenTemplate(CORE_BASE, () => null);
const own = REPORT_V1;
const flat = effectiveSpec(own, parentFlat);
const eff = (o: typeof own) => effectiveSpec(o, parentFlat);

describe("styles on the canvas", () => {
  it("counts the places that name a style", () => {
    expect(styleUses(flat, "coverTitle")).toBe(1);
    expect(styleUses(flat, "footerMain")).toBe(2);
    expect(styleUses(flat, "h1")).toBeGreaterThan(1); // section + chapterBand inherits it
  });

  it("edits a style only one thing uses in place", () => {
    const next = eff(applyStyle(own, flat, { kind: "line", region: "cover", index: 0 }, { size: 30 }));
    expect(next.styles.coverTitle.size).toBe(30);
    expect(next.regions[0].lines![0].style).toBe("coverTitle");
  });

  it("forks a shared style under an automatic name", () => {
    const next = eff(applyStyle(own, flat, { kind: "band", region: "end", band: "footer", side: "center" }, { italic: true }));
    expect(next.regions[3].footer!.style).toBe("endFooter");
    expect(next.styles.endFooter).toEqual({ inherit: "footerMain", italic: true });
    expect(next.styles.footerMain.italic).toBeUndefined();
    expect(specIssues(next)).toEqual([]);
  });

  it("gives a run its own relative style", () => {
    const next = eff(applyStyle(own, flat, { kind: "band", region: "main", band: "footer", side: "right", run: 0 }, { bold: true }));
    const run = next.regions[2].footer!.right![0];
    expect(run.style).toBe("mainFooterPageNumber");
    expect(next.styles.mainFooterPageNumber).toEqual({ bold: true });
    expect(effectiveStyleOf(next, { kind: "band", region: "main", band: "footer", side: "right", run: 0 })).toMatchObject({ bold: true, size: 9 });
  });

  it("styles sample blocks through their most specific rule", () => {
    expect(ruleKeyFor(flat, "main", { type: "section", depth: 1 })).toBe("section@main");
    expect(ruleKeyFor(flat, "prelims", { type: "section", depth: 1 })).toBe("section");
    expect(ruleKeyFor(flat, "prelims", { type: "section", depth: 2 })).toBe("section.2");
    // h1 is shared (chapterBand inherits it), so the prelims heading forks.
    const next = eff(applyStyle(own, flat, { kind: "block", region: "prelims", type: "section", depth: 1 }, { color: "#ff0000" }));
    expect(next.blocks.section.style).toBe("heading1");
    expect(next.blocks.section.numbering).toEqual({ counter: "section1" });
    expect(next.styles.heading1).toEqual({ inherit: "h1", color: "#ff0000" });
    expect(specIssues(next)).toEqual([]);
  });
});

describe("inserting", () => {
  it("adds a field line with a style of its own", () => {
    const { key, field } = newField(flat, "Supervisor", "string");
    expect(key).toBe("supervisor");
    const withField = { ...own, fields: { ...own.fields, [key]: field } };
    const { spec, index } = insertLine(withField, eff(withField), "cover", { runs: [{ field: key }] }, 0);
    const next = eff(spec);
    expect(index).toBe(1);
    expect(next.regions[0].lines![1]).toEqual({ runs: [{ field: "supervisor" }], style: "coverSupervisor" });
    expect(next.styles.coverSupervisor).toEqual({ inherit: "base" });
    expect(specIssues(next)).toEqual([]);
  });

  it("names styles uniquely", () => {
    expect(autoStyleName({ ...flat, styles: { ...flat.styles, coverText: {} } }, { kind: "line", region: "cover", index: 5 })).toBe("coverText2");
  });

  it("adds a field table with frame, label and value styles", () => {
    const { spec, index } = insertFieldTable(own, flat, "prelims", ["authors"]);
    const next = eff(spec);
    const line = next.regions[1].lines![index];
    expect(line).toMatchObject({ style: "prelimsTable", fieldTable: { fields: ["authors"], labelStyle: "prelimsTableLabel", valueStyle: "prelimsTableValue" } });
    expect(specIssues(next)).toEqual([]);
    expect(styleNameAt(next, { kind: "line", region: "prelims", index, part: "value" })).toBe("prelimsTableValue");
  });

  it("adds sections and generated pages that publish", () => {
    const a = insertRegion(own, flat, "cover", "cover");
    expect(eff(a.spec).regions.map((r) => r.id)).toEqual(["cover", "cover2", "prelims", "main", "end"]);
    expect(specIssues(eff(a.spec))).toEqual([]);
    const lof = listMacros().find((m) => m.name === "listOfFigures")!;
    const b = insertGenerated(a.spec, eff(a.spec), "prelims", lof);
    expect(eff(b.spec).generated.find((g) => g.id === b.id)?.place).toEqual({ region: "prelims", order: 20 });
    expect(specIssues(eff(b.spec))).toEqual([]);
  });

  it("removing a section moves its generated pages", () => {
    const next = eff(removeRegion(own, flat, "prelims"));
    expect(next.regions.map((r) => r.id)).toEqual(["cover", "main", "end"]);
    expect(next.generated[0].place.region).toBe("main");
  });

  it("prunes styles nothing names any more", () => {
    const { spec } = insertLine(own, flat, "cover", { runs: [{ lit: "x" }] });
    const removed = { ...spec, regions: eff(spec).regions.map((r) => (r.id === "cover" ? { ...r, lines: r.lines!.slice(0, 2) } : r)) };
    expect(pruneStyles(removed, parentFlat, eff(removed), ["coverText", "base"]).styles.coverText).toBeUndefined();
  });
});

describe("image lines", () => {
  it("puts a logo in the flow with a style of its own, and publishes", () => {
    const { spec, index } = insertImageLine(own, flat, "cover", "ast_crest", -1);
    let next = eff(spec);
    expect(index).toBe(0);
    expect(next.regions[0].lines![0]).toEqual({ image: { assetId: "ast_crest", width: 30 }, style: "coverImage" });
    expect(next.styles.coverImage).toEqual({ inherit: "base", align: "center", spaceBefore: 6, spaceAfter: 12 });
    expect(specIssues(next)).toEqual([]);
    next = eff(updateLineImage(spec, next, "cover", 0, { width: 15 }));
    expect(next.regions[0].lines![0]).toMatchObject({ image: { assetId: "ast_crest", width: 15 } });
    expect(stylesOfLine(next.regions[0].lines![0])).toEqual(["coverImage"]);
  });

  it("refuses an image line without an asset at publish", () => {
    const bad = { ...own, regions: flat.regions.map((r) => (r.id === "cover" ? { ...r, lines: [{ image: { assetId: "logo.png" } }] } : r)) } as typeof own;
    expect(specIssues(eff(bad)).some((i) => i.message.includes("assetId must start with 'ast_'"))).toBe(true);
  });
});

describe("watermarks", () => {
  it("adds items like blocks, each text item with its own automatic style", () => {
    let r = addWatermarkItem(own, flat, "document", { text: "DRAFT", rotate: -45 });
    expect(r.index).toBe(0);
    r = addWatermarkItem(r.spec, eff(r.spec), "document", { text: "Internal", position: "bottom" }, { size: 14 });
    const next = eff(r.spec);
    expect(next.watermark).toEqual({ items: [{ text: "DRAFT", rotate: -45, style: "watermark" }, { text: "Internal", position: "bottom", style: "watermark2" }] });
    expect(next.styles.watermark).toEqual({ inherit: "base", size: 72, bold: true, color: "#888888" });
    expect(next.styles.watermark2).toEqual({ inherit: "base", size: 14 });
    expect(specIssues(next)).toEqual([]);
  });

  it("formats a watermark's text through its style, like any other text", () => {
    const { spec } = addWatermarkItem(own, flat, "main", { text: "CONFIDENTIAL" });
    const next = eff(applyStyle(spec, eff(spec), { kind: "watermark", scope: "main", index: 0 }, { color: "#cc0000" }));
    expect(next.regions[2].watermark).toEqual({ items: [{ text: "CONFIDENTIAL", style: "mainWatermark" }] });
    expect(next.styles.mainWatermark.color).toBe("#cc0000");
  });

  it("stacks text over a logo and reorders, updates and removes items", () => {
    let spec = addWatermarkItem(own, flat, "prelims", { image: { assetId: "ast_logo", width: 40 } }).spec;
    spec = addWatermarkItem(spec, eff(spec), "prelims", { text: "CONFIDENTIAL" }).spec;
    expect(eff(spec).regions[1].watermark?.items.map((i) => ("text" in i ? "text" : "image"))).toEqual(["image", "text"]);
    spec = moveWatermarkItem(spec, eff(spec), "prelims", 1, -1);
    expect(eff(spec).regions[1].watermark?.items.map((i) => ("text" in i ? "text" : "image"))).toEqual(["text", "image"]);
    spec = updateWatermarkItem(spec, eff(spec), "prelims", 1, { position: "bottom-right", opacity: 0.4 });
    expect(eff(spec).regions[1].watermark?.items[1]).toEqual({ image: { assetId: "ast_logo", width: 40 }, position: "bottom-right", opacity: 0.4 });
    spec = removeWatermarkItem(spec, eff(spec), "prelims", 0);
    spec = removeWatermarkItem(spec, eff(spec), "prelims", 0);
    // An emptied section watermark stays off rather than showing the document's.
    expect(eff(spec).regions[1].watermark).toBeNull();
    expect(eff(removeWatermarkItem(addWatermarkItem(own, flat, "document", { text: "X" }).spec, flat, "document", 0)).watermark).toBeUndefined();
  });

  it("sets up a mark per section: none on the cover, a logo on prelims, another on main and end", () => {
    let spec = setWatermark(own, flat, "cover", null);
    spec = addWatermarkItem(spec, eff(spec), "prelims", { image: { assetId: "ast_logo" } }).spec;
    spec = addWatermarkItem(spec, eff(spec), "main", { text: "CONFIDENTIAL", rotate: -45 }).spec;
    spec = copyWatermark(spec, eff(spec), "main", ["end", "main"]);
    const next = eff(spec);
    expect(next.regions.map((r) => [r.id, r.watermark])).toEqual([
      ["cover", null],
      ["prelims", { items: [{ image: { assetId: "ast_logo" } }] }],
      ["main", { items: [{ text: "CONFIDENTIAL", rotate: -45, style: "mainWatermark" }] }],
      ["end", { items: [{ text: "CONFIDENTIAL", rotate: -45, style: "mainWatermark" }] }],
    ]);
    expect(specIssues(next)).toEqual([]);
  });

  it("flags a watermark with nothing on it, or empty text", () => {
    const messages = specIssues(eff({ ...own, watermark: { items: [] }, regions: flat.regions.map((r) => (r.id === "end" ? { ...r, watermark: { items: [{ text: " " }] } } : r)) })).map((i) => i.message);
    expect(messages).toContain("watermark needs at least one item (text or an image)");
    expect(messages).toContain("regions.end.watermark.items[0] has no text");
  });
});
