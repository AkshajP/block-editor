import { describe, expect, it } from "vitest";
import type { TemplateSpec } from "@block-editor/template";
import { applyPageMap, computePageMap, samePageMap } from "./pages";
import { resolve } from "./resolve";
import type { PageLayout, ResolvedRegion } from "./types";

function region(id: string, pageNumbering: ResolvedRegion["pageNumbering"]): ResolvedRegion {
  return { id, label: id, kind: "content", blocks: [], pageNumbering, breakBefore: "page" };
}

const REGIONS: ResolvedRegion[] = [
  region("cover", null),
  region("prelims", { numeral: "lowerRoman", start: 1, startFrom: "template" }),
  region("main", { numeral: "decimal", start: 1, startFrom: "template" }),
  region("end", { numeral: "decimal", start: "continue", startFrom: "template" }),
];

const pages = (...regions: string[]): PageLayout["pages"] => regions.map((r) => ({ region: r }));

describe("computePageMap", () => {
  it("numbers each region in its numeral, continuing where asked", () => {
    const map = computePageMap(REGIONS, {
      pages: pages("cover", "prelims", "prelims", "prelims", "main", "main", "end", "end"),
      blocks: { blk_cover: 0, blk_toc: 1, blk_intro: 4, blk_app: 6 },
    });
    expect(map.pages).toEqual([null, "i", "ii", "iii", "1", "2", "3", "4"]);
    expect(map.blocks).toEqual({ blk_cover: "", blk_toc: "i", blk_intro: "1", blk_app: "3" });
  });

  it("starts at the author's override and skips unnumbered regions when continuing", () => {
    const regions = [
      region("a", { numeral: "upperRoman", start: 3, startFrom: "author" }),
      region("gap", null),
      region("b", { numeral: "decimal", start: "continue", startFrom: "template" }),
    ];
    expect(computePageMap(regions, { pages: pages("a", "a", "gap", "b"), blocks: {} }).pages).toEqual([
      "III",
      "IV",
      null,
      "5",
    ]);
  });

  it("continues from 1 when nothing was numbered before", () => {
    const regions = [region("a", null), region("b", { numeral: "decimal", start: "continue", startFrom: "template" })];
    expect(computePageMap(regions, { pages: pages("a", "b", "b"), blocks: {} }).pages).toEqual([null, "1", "2"]);
  });

  it("counts blank pages without showing their number", () => {
    const map = computePageMap(REGIONS, {
      pages: [{ region: "prelims" }, { region: "prelims", blank: true }, { region: "main" }],
      blocks: {},
    });
    expect(map.pages).toEqual(["i", null, "1"]);
  });

  it("ignores blocks on pages outside the layout", () => {
    expect(computePageMap(REGIONS, { pages: pages("main"), blocks: { a: 0, b: 3 } }).blocks).toEqual({ a: "1" });
  });

  it("compares maps by what they would render", () => {
    const a = computePageMap(REGIONS, { pages: pages("main", "main"), blocks: { x: 0, y: 1 } });
    expect(samePageMap(a, computePageMap(REGIONS, { pages: pages("main", "main"), blocks: { y: 1, x: 0 } }))).toBe(true);
    expect(samePageMap(a, computePageMap(REGIONS, { pages: pages("main", "main"), blocks: { x: 0, y: 0 } }))).toBe(false);
    expect(samePageMap(a, computePageMap(REGIONS, { pages: pages("main"), blocks: { x: 0, y: 0 } }))).toBe(false);
  });
});

describe("applyPageMap", () => {
  const spec: TemplateSpec = {
    specVersion: 1,
    page: { size: "A4", margins: { top: 72, bottom: 72, inner: 72, outer: 72 }, facing: false },
    regions: [{ id: "body", label: "Body", kind: "content", role: "body", pageNumbering: { numeral: "decimal", start: 1 } }],
    fields: {},
    counters: {},
    styles: {},
    blocks: {},
    refs: { section: { page: { runs: [{ lit: "p. " }, { pageNumber: true }] } } },
    generated: [
      {
        id: "gen_toc",
        macro: "toc",
        title: "Contents",
        place: { region: "body", order: 0 },
        entries: { "1": { showPage: true, runs: [{ field: "self.title" }] } },
      },
    ],
    onUnknownBlock: "fallbackParagraph",
  };
  const pass1 = resolve(
    {
      schemaVersion: 1,
      regions: {
        body: {
          blocks: [
            {
              id: "blk_a",
              type: "section",
              attrs: { title: [{ text: "A" }], numbered: true, labelKey: "sec:a" },
              children: [
                {
                  id: "blk_p",
                  type: "paragraph",
                  attrs: {},
                  text: [{ text: "See " }, { type: "footnote", content: [{ type: "ref", target: "sec:b", display: "page" }] }],
                },
              ],
            },
            { id: "blk_b", type: "section", attrs: { title: [{ text: "B" }], numbered: true, labelKey: "sec:b" }, children: [] },
          ],
        },
      },
    },
    {},
    spec,
  );

  it("fills generated entries and page refs, and drops PAGE_REF_PENDING", () => {
    expect(pass1.diagnostics.map((d) => d.code)).toContain("PAGE_REF_PENDING");
    const out = applyPageMap(pass1, { pages: ["1", "2"], blocks: { blk_a: "1", blk_b: "2" } });
    expect(out.generated[0].entries.map((e) => e.pages)).toEqual([["1"], ["2"]]);
    const footnote = out.regions[0].blocks[0].children![0].text![1];
    expect(footnote.content![0].runs).toEqual([{ text: "p. " }, { text: "2", pageNumber: true }]);
    expect(footnote.content![0].resolvedLabel).toBe("p. 2");
    expect(out.diagnostics.map((d) => d.code)).not.toContain("PAGE_REF_PENDING");
  });

  it("leaves the pass-1 result untouched and marks missing targets", () => {
    const out = applyPageMap(pass1, { pages: [], blocks: {} });
    expect(out.generated[0].entries[0].pages).toEqual(["??"]);
    expect(pass1.generated[0].entries[0].pages).toBeNull();
  });
});
