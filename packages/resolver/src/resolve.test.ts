import { describe, expect, it } from "vitest";
import type { Block, ContentDoc } from "@block-editor/doc-model";
import type { TemplateSpec } from "@block-editor/template";
import { resolve } from "./resolve";
import { allBlocks, blocks } from "./__tests__/helpers";

function makeSpec(overrides: Partial<TemplateSpec> = {}): TemplateSpec {
  return {
    specVersion: 1,
    extends: null,
    page: {
      size: "Letter",
      margins: { top: 72, bottom: 72, inner: 72, outer: 72 },
      facing: false,
    },
    regions: [
      {
        id: "front",
        label: "Front",
        kind: "content",
        role: "front",
        pageNumbering: { numeral: "lowerRoman", start: 1 },
      },
      { id: "body", label: "Body", kind: "content", role: "body", pageNumbering: { numeral: "decimal", start: 1 } },
      {
        id: "back",
        label: "Back",
        kind: "content",
        role: "back",
        pageNumbering: { numeral: "decimal", start: "continue" },
      },
    ],
    fields: {},
    counters: {},
    styles: {},
    blocks: {},
    refs: {},
    generated: [],
    onUnknownBlock: "fallbackParagraph",
    ...overrides,
  };
}

function doc(front: Block[], body: Block[], back: Block[] = []): ContentDoc {
  return { schemaVersion: 1, regions: { front: { blocks: front }, body: { blocks: body }, back: { blocks: back } } };
}

function figure(id: string, extra: Record<string, unknown> = {}): Block {
  return {
    id,
    type: "figure",
    attrs: { assetId: "ast_1", title: [{ text: `Title ${id}` }], alt: "", numbered: true, ...extra },
  } as Block;
}

function section(id: string, children: Block[] = [], extra: Record<string, unknown> = {}): Block {
  return {
    id,
    type: "section",
    attrs: { title: [{ text: `Section ${id}` }], numbered: true, ...extra },
    children,
  } as Block;
}

function para(id: string, text: unknown[]): Block {
  return { id, type: "paragraph", attrs: {}, text } as Block;
}

const FIGURE_COUNTER = {
  figure: {
    incrementOn: { types: ["figure"], where: { numbered: true } },
    resetBy: null,
    startAt: 1,
    numeral: "decimal" as const,
  },
};

const FIGURE_LABEL = {
  figure: {
    numbering: { counter: "figure" },
    label: { runs: [{ lit: "Figure " }, { counter: "figure" }] },
  },
};

describe("resolve — counters", () => {
  it("shows startAt on the first matching block", () => {
    const result = resolve(
      doc([], [section("blk_s", [figure("blk_1"), figure("blk_2")])]),
      {},
      makeSpec({ counters: FIGURE_COUNTER, blocks: FIGURE_LABEL }),
    );
    const [f1, f2] = blocks(result, "body")[0].children!;
    expect(f1.label?.text).toBe("Figure 1");
    expect(f2.label?.text).toBe("Figure 2");
    expect(f1.counters).toEqual({ figure: 1 });
  });

  it("honours a non-default startAt", () => {
    const result = resolve(
      doc([], [section("blk_s", [figure("blk_1")])]),
      {},
      makeSpec({
        counters: { figure: { ...FIGURE_COUNTER.figure, startAt: 0 } },
        blocks: FIGURE_LABEL,
      }),
    );
    expect(blocks(result, "body")[0].children![0].label?.text).toBe("Figure 0");
  });

  it("labels numbered blocks that have no labelKey", () => {
    const result = resolve(
      doc([], [section("blk_s", [figure("blk_1")])]),
      {},
      makeSpec({ counters: FIGURE_COUNTER, blocks: FIGURE_LABEL }),
    );
    expect(blocks(result, "body")[0].children![0].label?.text).toBe("Figure 1");
  });

  it("skips unnumbered blocks for both counting and labelling", () => {
    const result = resolve(
      doc([], [section("blk_s", [figure("blk_1"), figure("blk_2", { numbered: false }), figure("blk_3")])]),
      {},
      makeSpec({ counters: FIGURE_COUNTER, blocks: FIGURE_LABEL }),
    );
    const [f1, f2, f3] = blocks(result, "body")[0].children!;
    expect(f1.label?.text).toBe("Figure 1");
    expect(f2.label).toBeUndefined();
    expect(f2.number).toBeUndefined();
    expect(f3.label?.text).toBe("Figure 2");
  });

  it("does not label a block whose numbering counter didn't advance on it", () => {
    // section counter only counts body sections; a front-matter section
    // must not show "0".
    const result = resolve(
      doc([section("blk_abs")], [section("blk_intro")]),
      {},
      makeSpec({
        counters: {
          chapter: {
            incrementOn: { types: ["section"], depth: 1, role: "body" },
            resetBy: null,
            startAt: 1,
            numeral: "decimal",
          },
        },
        blocks: { section: { numbering: { counter: "chapter" }, label: { runs: [{ counter: "chapter" }] } } },
      }),
    );
    expect(blocks(result, "front")[0].label).toBeUndefined();
    expect(blocks(result, "body")[0].label?.text).toBe("1");
    expect(blocks(result, "body")[0].number).toBe("1");
  });

  it("uses 1-based section depth and resets dependants transitively", () => {
    const counters = {
      s1: { incrementOn: { types: ["section"], depth: 1 }, resetBy: null, startAt: 1, numeral: "decimal" as const },
      s2: { incrementOn: { types: ["section"], depth: 2 }, resetBy: "s1", startAt: 1, numeral: "decimal" as const },
      s3: { incrementOn: { types: ["section"], depth: 3 }, resetBy: "s2", startAt: 1, numeral: "decimal" as const },
    };
    const result = resolve(
      doc(
        [],
        [
          section("blk_a", [section("blk_a1", [section("blk_a1i"), section("blk_a1ii")])]),
          section("blk_b", [section("blk_b1", [section("blk_b1i")])]),
        ],
      ),
      {},
      makeSpec({ counters }),
    );
    const a = blocks(result, "body")[0];
    const a1 = a.children![0];
    const b = blocks(result, "body")[1];
    const b1 = b.children![0];
    expect(a.depth).toBe(1);
    expect(a1.depth).toBe(2);
    expect(a1.children![1].counters).toEqual({ s1: 1, s2: 1, s3: 2 });
    // Entering section 2 resets s2 directly and s3 transitively.
    expect(b.counters).toEqual({ s1: 2, s2: 0, s3: 0 });
    expect(b1.children![0].counters).toEqual({ s1: 2, s2: 1, s3: 1 });
  });

  it("does not reset counters between matters, only via resetBy", () => {
    const result = resolve(
      doc([], [section("blk_s1", [figure("blk_1")])], [section("blk_s2", [figure("blk_2")])]),
      {},
      makeSpec({
        counters: {
          sec: { incrementOn: { types: ["section"] }, resetBy: null, startAt: 1, numeral: "decimal" },
          figure: { incrementOn: { types: ["figure"] }, resetBy: "sec", startAt: 1, numeral: "decimal" },
          global: { incrementOn: { types: ["figure"] }, resetBy: null, startAt: 1, numeral: "decimal" },
        },
        blocks: { figure: { label: { runs: [{ counter: "figure" }, { lit: "/" }, { counter: "global" }] } } },
      }),
    );
    expect(blocks(result, "body")[0].children![0].label?.text).toBe("1/1");
    expect(blocks(result, "back")[0].children![0].label?.text).toBe("1/2");
  });

  it("formats counters with their numeral", () => {
    const result = resolve(
      doc([], [], [section("blk_a"), section("blk_b")]),
      {},
      makeSpec({
        counters: {
          appendix: {
            incrementOn: { types: ["section"], role: "back" },
            resetBy: null,
            startAt: 1,
            numeral: "upperAlpha",
          },
        },
        blocks: {
          section: {
            numbering: { counter: "appendix" },
            label: { runs: [{ lit: "Appendix " }, { counter: "appendix" }] },
          },
        },
      }),
    );
    expect(blocks(result, "back").map((b) => b.label?.text)).toEqual(["Appendix A", "Appendix B"]);
    expect(blocks(result, "back")[1].number).toBe("B");
  });
});

describe("resolve — labels", () => {
  const styles = {
    caption: { size: 9.5, align: "center" as const },
    num: { bold: true },
    titleStyle: { italic: true },
  };

  it("builds styled runs, merging adjacent runs with the same style", () => {
    const result = resolve(
      doc([], [section("blk_s", [figure("blk_1", { title: [{ text: "Encoder " }, { text: "stack" }] })])]),
      {},
      makeSpec({
        counters: FIGURE_COUNTER,
        styles,
        blocks: {
          figure: {
            numbering: { counter: "figure" },
            labelPlacement: "below",
            label: {
              style: "caption",
              runs: [
                { lit: "Figure ", style: "num" },
                { counter: "figure", style: "num" },
                { lit: ": " },
                { field: "self.title", style: "titleStyle" },
              ],
            },
          },
        },
      }),
    );
    const label = blocks(result, "body")[0].children![0].label!;
    expect(label.placement).toBe("below");
    expect(label.includesTitle).toBe(true);
    expect(label.text).toBe("Figure 1: Encoder stack");
    expect(label.runs).toEqual([
      { text: "Figure 1", style: { size: 9.5, align: "center", bold: true } },
      { text: ": ", style: { size: 9.5, align: "center" } },
      { text: "Encoder stack", style: { size: 9.5, align: "center", italic: true } },
    ]);
  });

  it("keeps marks from rich-text titles and doesn't merge across them", () => {
    const result = resolve(
      doc(
        [],
        [section("blk_s", [figure("blk_1", { title: [{ text: "A " }, { text: "B", marks: [{ t: "italic" }] }] })])],
      ),
      {},
      makeSpec({
        counters: FIGURE_COUNTER,
        blocks: {
          figure: {
            numbering: { counter: "figure" },
            label: { runs: [{ counter: "figure" }, { lit: " " }, { field: "self.title" }] },
          },
        },
      }),
    );
    expect(blocks(result, "body")[0].children![0].label!.runs).toEqual([
      { text: "1 A " },
      { text: "B", marks: [{ t: "italic" }] },
    ]);
  });

  it("reads top-level fields and self.* attrs", () => {
    const result = resolve(
      doc([], [section("blk_s", [], { customName: "Intro" })]),
      { author: "Ada" },
      makeSpec({
        fields: { author: { type: "string", required: false, label: "Author" } },
        blocks: { section: { label: { runs: [{ field: "self.customName" }, { lit: " by " }, { field: "author" }] } } },
      }),
    );
    expect(blocks(result, "body")[0].label?.text).toBe("Intro by Ada");
    expect(blocks(result, "body")[0].label?.includesTitle).toBe(false);
  });

  it("applies depth-specific section rules (section.2) with fallback to section", () => {
    const result = resolve(
      doc([], [section("blk_a", [section("blk_a1", [section("blk_a1i")])])]),
      {},
      makeSpec({
        counters: {
          s1: { incrementOn: { types: ["section"], depth: 1 }, resetBy: null, startAt: 1, numeral: "decimal" },
          s2: { incrementOn: { types: ["section"], depth: 2 }, resetBy: "s1", startAt: 1, numeral: "decimal" },
        },
        styles: { h1: { size: 22 }, h2: { size: 15 } },
        blocks: {
          section: { style: "h1", label: { runs: [{ counter: "s1" }] } },
          "section.2": { style: "h2", label: { runs: [{ counter: "s1" }, { lit: "." }, { counter: "s2" }] } },
        },
      }),
    );
    const a = blocks(result, "body")[0];
    const a1 = a.children![0];
    expect(a.label?.text).toBe("1");
    expect(a.style).toEqual({ size: 22 });
    expect(a1.label?.text).toBe("1.1");
    expect(a1.style).toEqual({ size: 15 });
    // depth 3 has no specific rule → falls back to `section`
    expect(a1.children![0].style).toEqual({ size: 22 });
  });

  it("reports undeclared counters and unknown styles once, without throwing", () => {
    const result = resolve(
      doc([], [section("blk_s", [figure("blk_1"), figure("blk_2")])]),
      {},
      makeSpec({
        blocks: { figure: { label: { runs: [{ counter: "nope", style: "ghost" }, { lit: "x" }] } } },
      }),
    );
    expect(blocks(result, "body")[0].children![0].label?.text).toBe("x");
    const codes = result.diagnostics.map((d) => d.code).sort();
    expect(codes).toEqual(["UNDECLARED_COUNTER", "UNKNOWN_STYLE"]);
  });
});

describe("resolve — refs", () => {
  const spec = makeSpec({
    counters: FIGURE_COUNTER,
    blocks: FIGURE_LABEL,
    refs: {
      figure: {
        full: { runs: [{ lit: "Fig. " }, { counter: "figure" }] },
        numberOnly: { runs: [{ counter: "figure" }] },
      },
    },
  });

  it("formats refs through refs[type][display], including forward refs", () => {
    const result = resolve(
      doc(
        [],
        [
          section("blk_s", [
            para("blk_p", [
              { type: "ref", target: "fig:b", display: "full" },
              { text: " / " },
              { type: "ref", target: "fig:a", display: "numberOnly" },
            ]),
            figure("blk_a", { labelKey: "fig:a" }),
            figure("blk_b", { labelKey: "fig:b" }),
          ]),
        ],
      ),
      {},
      spec,
    );
    const text = blocks(result, "body")[0].children![0].text!;
    expect(text[0]).toMatchObject({ type: "ref", target: "fig:b", targetId: "blk_b", resolvedLabel: "Fig. 2" });
    expect(text[2]).toMatchObject({ resolvedLabel: "1", runs: [{ text: "1" }] });
    expect(result.diagnostics).toEqual([]);
  });

  it("marks unresolved refs with ?? and an error", () => {
    const result = resolve(
      doc([], [section("blk_s", [para("blk_p", [{ type: "ref", target: "fig:missing", display: "full" }])])]),
      {},
      spec,
    );
    expect(blocks(result, "body")[0].children![0].text![0].resolvedLabel).toBe("??");
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ severity: "error", code: "UNRESOLVED_REF", blockId: "blk_p" }),
    ]);
  });

  it("falls back to the target's number when no ref format exists", () => {
    const result = resolve(
      doc(
        [],
        [
          section("blk_s", [
            para("blk_p", [{ type: "ref", target: "fig:a", display: "full" }]),
            figure("blk_a", { labelKey: "fig:a" }),
          ]),
        ],
      ),
      {},
      makeSpec({ counters: FIGURE_COUNTER, blocks: FIGURE_LABEL }),
    );
    expect(blocks(result, "body")[0].children![0].text![0].resolvedLabel).toBe("1");
  });

  it("lists page refs as pending for pass 2", () => {
    const result = resolve(
      doc(
        [],
        [
          section("blk_s", [
            para("blk_p", [{ type: "ref", target: "fig:a", display: "page" }]),
            figure("blk_a", { labelKey: "fig:a" }),
          ]),
        ],
      ),
      {},
      spec,
    );
    expect(result.pageRefsPending).toEqual(["blk_a"]);
    expect(result.diagnostics.map((d) => d.code)).toEqual(["PAGE_REF_PENDING"]);
    // Without a refs.*.page format, the ref is just the page placeholder.
    expect(blocks(result, "body")[0].children![0].text![0].runs).toEqual([{ text: "", pageNumber: true }]);
  });

  it("formats page refs with refs.*.page, page number as a placeholder", () => {
    const result = resolve(
      doc([], [section("blk_s", [para("blk_p", [{ type: "ref", target: "fig:a", display: "page" }]), figure("blk_a", { labelKey: "fig:a" })])]),
      {},
      makeSpec({ refs: { figure: { page: { runs: [{ lit: "p. " }, { pageNumber: true }] } } } }),
    );
    expect(blocks(result, "body")[0].children![0].text![0].runs).toEqual([{ text: "p. " }, { text: "", pageNumber: true }]);
  });

  it("resolves refs inside footnotes", () => {
    const result = resolve(
      doc(
        [],
        [
          section("blk_s", [
            para("blk_p", [
              { type: "footnote", content: [{ text: "see " }, { type: "ref", target: "fig:a", display: "full" }] },
            ]),
            figure("blk_a", { labelKey: "fig:a" }),
          ]),
        ],
      ),
      {},
      spec,
    );
    const footnote = blocks(result, "body")[0].children![0].text![0];
    expect(footnote.type).toBe("footnote");
    expect(footnote.content![1].resolvedLabel).toBe("Fig. 1");
  });

  it("reports duplicate labelKeys", () => {
    const result = resolve(
      doc([], [section("blk_s", [figure("blk_a", { labelKey: "x" }), figure("blk_b", { labelKey: "x" })])]),
      {},
      spec,
    );
    expect(result.diagnostics).toEqual([expect.objectContaining({ code: "DUPLICATE_LABEL_KEY", blockId: "blk_b" })]);
  });
});

describe("resolve — fields", () => {
  const fields = {
    title: { type: "richText" as const, required: true, label: "Title" },
    institution: { type: "string" as const, required: true, label: "Institution", default: "Edinburgh" },
    note: { type: "string" as const, required: false, label: "Note" },
  };

  it("applies defaults and reports missing required fields", () => {
    const result = resolve(doc([], []), {}, makeSpec({ fields }));
    expect(result.fields).toEqual({ institution: "Edinburgh" });
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ severity: "error", code: "MISSING_REQUIRED_FIELD" }),
    ]);
  });

  it("renders field blocks from field values", () => {
    const result = resolve(
      doc(
        [
          { id: "blk_t", type: "field", attrs: { fieldKey: "title" } } as Block,
          { id: "blk_i", type: "field", attrs: { fieldKey: "institution" } } as Block,
          { id: "blk_x", type: "field", attrs: { fieldKey: "unknown" } } as Block,
        ],
        [],
      ),
      { title: [{ text: "My " }, { text: "Thesis", marks: [{ t: "italic" }] }] },
      makeSpec({ fields }),
    );
    expect(blocks(result, "front")[0].text).toEqual([{ text: "My " }, { text: "Thesis", marks: [{ t: "italic" }] }]);
    expect(blocks(result, "front")[1].text).toEqual([{ text: "Edinburgh" }]);
    expect(blocks(result, "front")[2].text).toBeUndefined();
    expect(result.diagnostics).toEqual([expect.objectContaining({ code: "UNKNOWN_FIELD", blockId: "blk_x" })]);
  });
});

describe("resolve — styles and unknown blocks", () => {
  it("resolves a style's inherit chain, child overriding parent", () => {
    const result = resolve(
      doc([], [section("blk_s", [para("blk_1", [{ text: "hi" }])])]),
      {},
      makeSpec({
        styles: {
          body: { font: "Georgia", size: 11, align: "justify" },
          emphasis: { inherit: "body", italic: true, size: 12 },
        },
        blocks: { paragraph: { style: "emphasis" } },
      }),
    );
    expect(blocks(result, "body")[0].children![0].style).toEqual({
      font: "Georgia",
      align: "justify",
      italic: true,
      size: 12,
    });
  });

  const unknown = { id: "blk_u", type: "sparkle", attrs: {}, text: [{ text: "?" }] } as unknown as Block;

  it("renders unknown blocks as paragraphs under fallbackParagraph", () => {
    const result = resolve(doc([unknown], []), {}, makeSpec());
    expect(blocks(result, "front")[0]).toMatchObject({ id: "blk_u", type: "paragraph", text: [{ text: "?" }] });
    expect(result.diagnostics[0]).toMatchObject({ severity: "warning", code: "UNKNOWN_BLOCK_TYPE" });
  });

  it("drops unknown blocks with an error under onUnknownBlock: error", () => {
    const result = resolve(doc([unknown], []), {}, makeSpec({ onUnknownBlock: "error" }));
    expect(blocks(result, "front")).toEqual([]);
    expect(result.diagnostics[0]).toMatchObject({ severity: "error", code: "UNKNOWN_BLOCK_TYPE" });
  });
});

describe("resolve — generated pages", () => {
  const counters = {
    s1: { incrementOn: { types: ["section"], depth: 1 }, resetBy: null, startAt: 1, numeral: "decimal" as const },
    ...FIGURE_COUNTER,
  };
  type Gen = TemplateSpec["generated"][number];
  const gen = (macro: string, extra: Partial<Gen> = {}): Gen => ({
    id: `gen_${macro}`,
    macro,
    title: macro,
    place: { region: "front", order: 0 },
    entries: { "1": { runs: [{ field: "self.title" }] } },
    ...extra,
  });

  it("formats entries with the template's runs, counters from each target", () => {
    const result = resolve(
      doc([], [section("blk_a", [figure("blk_1"), figure("blk_2")]), section("blk_b", [figure("blk_3")])]),
      {},
      makeSpec({
        counters,
        styles: { entry: { size: 10 }, num: { bold: true } },
        generated: [
          gen("listOfFigures", {
            entries: {
              "1": {
                style: "entry",
                leader: "dots",
                showPage: true,
                runs: [
                  { counter: "s1", style: "num" },
                  { lit: "." },
                  { counter: "figure" },
                  { lit: " " },
                  { field: "self.title" },
                ],
              },
            },
          }),
        ],
      }),
    );
    const [lof] = result.generated;
    expect(lof).toMatchObject({ id: "gen_listOfFigures", macro: "listOfFigures", title: "listOfFigures" });
    expect(lof.entries.map((e) => e.runs.map((r) => r.text).join(""))).toEqual([
      "1.1 Title blk_1",
      "1.2 Title blk_2",
      "2.3 Title blk_3",
    ]);
    expect(lof.entries[0]).toEqual({
      depth: 1,
      targetId: "blk_1",
      runs: [{ text: "1", style: { bold: true } }, { text: ".1 Title blk_1" }],
      style: { size: 10 },
      leader: "dots",
      showPage: true,
      pageKeys: ["blk_1"],
      pages: null,
    });
    expect(result.pageRefsPending).toEqual(["blk_1", "blk_2", "blk_3"]);
  });

  it("gives macros template block rules (tocDepth: null excludes)", () => {
    const result = resolve(
      doc([], [section("blk_a", [section("blk_a1")]), section("blk_b")]),
      {},
      makeSpec({
        counters,
        blocks: { "section.2": { tocDepth: null } },
        generated: [gen("toc", { entries: { "1": { runs: [{ counter: "s1" }] }, "2": { runs: [] } } })],
      }),
    );
    expect(result.generated[0].entries.map((e) => [e.targetId, e.runs[0].text])).toEqual([
      ["blk_a", "1"],
      ["blk_b", "2"],
    ]);
  });

  it("uses the unnumbered format for targets that weren't numbered", () => {
    const result = resolve(
      doc([], [section("blk_a"), section("blk_ack", [], { numbered: false })]),
      {},
      makeSpec({
        counters: { s1: { ...counters.s1, incrementOn: { types: ["section"], depth: 1, where: { numbered: true } } } },
        blocks: { section: { numbering: { counter: "s1" } } },
        generated: [
          gen("toc", {
            entries: {
              "1": {
                style: "entry",
                runs: [{ counter: "s1" }, { lit: "  " }, { field: "self.title" }],
                unnumbered: { runs: [{ field: "self.title" }] },
              },
            },
          }),
        ],
        styles: { entry: { size: 11 } },
      }),
    );
    expect(result.generated[0].entries.map((e) => e.runs.map((r) => r.text).join(""))).toEqual([
      "1  Section blk_a",
      "Section blk_ack",
    ]);
    // Without a style of its own, the unnumbered format keeps the entry's.
    expect(result.generated[0].entries.map((e) => e.style)).toEqual([{ size: 11 }, { size: 11 }]);
  });

  it("leaves out entries whose depth has no format, with a warning", () => {
    const result = resolve(doc([], [section("blk_a", [section("blk_a1")])]), {}, makeSpec({ generated: [gen("toc")] }));
    expect(result.generated[0].entries.map((e) => e.targetId)).toEqual(["blk_a"]);
    expect(result.diagnostics.map((d) => d.code)).toEqual(["MISSING_ENTRY_FORMAT"]);
  });

  it("appends template-placed pages after their region's content, by order", () => {
    const result = resolve(
      doc([para("blk_title", [{ text: "Title" }])], [section("blk_a")], [section("blk_z")]),
      {},
      makeSpec({
        generated: [
          gen("listOfFigures", { place: { region: "front", order: 40 } }),
          gen("toc", { place: { region: "front", order: 30 } }),
          gen("listOfTables", { place: { region: "back", order: 10 } }),
        ],
      }),
    );
    expect(blocks(result, "front").map((b) => b.id)).toEqual(["blk_title", "gen_toc", "gen_listOfFigures"]);
    expect(blocks(result, "back").map((b) => b.id)).toEqual(["blk_z", "gen_listOfTables"]);
    expect(blocks(result, "front")[1]).toMatchObject({
      type: "generated",
      attrs: { generatedId: "gen_toc" },
      variant: "gen_toc",
    });
  });

  it("keeps a page where the content pins it, and warns about unknown ones", () => {
    const pin = (id: string, generatedId: string) => ({ id, type: "generated", attrs: { generatedId } }) as Block;
    const result = resolve(
      doc([pin("blk_g", "gen_toc"), para("blk_p", [{ text: "x" }]), pin("blk_x", "gen_nope")], [section("blk_a")]),
      {},
      makeSpec({ generated: [gen("toc")] }),
    );
    expect(blocks(result, "front").map((b) => b.id)).toEqual(["blk_g", "blk_p", "blk_x"]);
    expect(result.diagnostics).toEqual([expect.objectContaining({ code: "UNKNOWN_GENERATED", blockId: "blk_x" })]);
  });

  it("styles and paginates generated pages through blocks.generated rules", () => {
    const result = resolve(
      doc([], [section("blk_a")]),
      {},
      makeSpec({
        styles: { genTitle: { size: 18 }, tocTitle: { size: 20 } },
        blocks: { generated: { style: "genTitle", startOnPage: "next" }, "generated#gen_toc": { style: "tocTitle" } },
        generated: [gen("toc"), gen("listOfFigures")],
      }),
    );
    expect(blocks(result, "front").map((b) => [b.id, b.style, b.breakBefore])).toEqual([
      ["gen_toc", { size: 20 }, "page"],
      ["gen_listOfFigures", { size: 18 }, "page"],
    ]);
  });

  it("reports unknown macros and invalid options instead of throwing", () => {
    const result = resolve(
      doc([], []),
      {},
      makeSpec({ generated: [gen("listOfUnicorns"), gen("toc", { options: { maxDepth: 0 } })] }),
    );
    expect(result.generated.map((g) => g.entries)).toEqual([[], []]);
    expect(result.diagnostics.map((d) => d.code)).toEqual(["UNKNOWN_MACRO", "INVALID_MACRO_OPTIONS"]);
  });

  it("lists abbreviations with their expansions and surfaces macro diagnostics", () => {
    const result = resolve(
      doc(
        [],
        [
          section("blk_s", [
            para("blk_p", [
              { type: "abbr", short: "CNN", expansion: "Convolutional Neural Network" },
              { type: "abbr", short: "RNN" },
            ]),
          ]),
        ],
      ),
      {},
      makeSpec({
        generated: [
          gen("abbreviations", {
            entries: { "1": { runs: [{ field: "self.short" }, { lit: " — " }, { field: "self.expansion" }] } },
          }),
        ],
      }),
    );
    expect(blocks(result, "body")[0].children![0].text![0]).toEqual({
      type: "abbr",
      short: "CNN",
      expansion: "Convolutional Neural Network",
    });
    expect(result.generated[0].entries.map((e) => e.runs[0].text)).toEqual([
      "CNN — Convolutional Neural Network",
      "RNN — ",
    ]);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: "ABBR_NO_EXPANSION", blockId: "blk_p", severity: "warning" }),
    ]);
  });
});
