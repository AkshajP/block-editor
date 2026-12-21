import { describe, expect, it } from "vitest";
import type { Block, ContentDoc } from "@block-editor/doc-model";
import type { FieldSpec, TemplateSpec } from "@block-editor/template";
import { resolve } from "./resolve";
import { allBlocks, blocks } from "./__tests__/helpers";

function spec(fields: Record<string, FieldSpec>, extra: Partial<TemplateSpec> = {}): TemplateSpec {
  return {
    specVersion: 1,
    extends: null,
    page: { size: "A4", margins: { top: 72, bottom: 72, inner: 72, outer: 72 }, facing: false },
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
    fields,
    counters: {},
    styles: {},
    blocks: {},
    refs: {},
    generated: [],
    onUnknownBlock: "fallbackParagraph",
    ...extra,
  };
}

const frontBlocks: Block[] = [
  { id: "blk_ab", type: "paragraph", attrs: {}, text: [{ text: "Front words here" }] } as Block,
];
const bodyBlocks: Block[] = [
  {
    id: "blk_s",
    type: "section",
    attrs: { title: [{ text: "Two words" }], numbered: true },
    children: [
      {
        id: "blk_p",
        type: "paragraph",
        attrs: {},
        text: [{ text: "One  two\nthree " }, { text: "four", marks: [{ t: "bold" }] }],
      },
      { id: "blk_f1", type: "figure", attrs: { assetId: "ast_1", title: [{ text: "Cap" }], alt: "", numbered: true } },
      { id: "blk_f2", type: "figure", attrs: { assetId: "ast_2", title: [], alt: "", numbered: false } },
    ],
  } as Block,
];
const withFront = (front: Block[]): ContentDoc => ({
  schemaVersion: 1,
  regions: { front: { blocks: front }, body: { blocks: bodyBlocks }, back: { blocks: [] } },
});
const content = withFront(frontBlocks);

describe("computed fields", () => {
  it("evaluates count, wordCount, concat, max/min, formatDate", () => {
    const result = resolve(
      content,
      { submittedOn: "2026-04-02" },
      spec({
        submittedOn: { type: "date", required: true, label: "Submitted" },
        figures: { type: "number", label: "Figures", computed: { fn: "count", of: { types: ["figure"] } } },
        numberedFigures: {
          type: "number",
          label: "N",
          computed: { fn: "count", of: { types: ["figure"], where: { numbered: true } } },
        },
        bodyWords: { type: "number", label: "Words", computed: { fn: "wordCount", of: { role: "body" } } },
        summary: {
          type: "string",
          label: "Summary",
          computed: { fn: "concat", sep: " ", of: ["Figures:", { fn: "count", of: { types: ["figure"] } }] },
        },
        most: {
          type: "number",
          label: "Max",
          computed: {
            fn: "max",
            of: [
              { fn: "count", of: { types: ["figure"] } },
              { fn: "count", of: { types: ["section"] } },
            ],
          },
        },
        month: {
          type: "string",
          label: "Month",
          computed: { fn: "formatDate", of: "submittedOn", format: "MMMM yyyy" },
        },
      }),
    );
    expect(result.fields).toMatchObject({
      figures: 2,
      numberedFigures: 1,
      bodyWords: 7, // "Two words" + "One two three four" + "Cap"
      summary: "Figures: 2",
      most: 2,
      month: "April 2026",
    });
    expect(result.diagnostics).toEqual([]);
  });

  it("ignores stored values for computed fields, with a warning", () => {
    const result = resolve(
      content,
      { figures: 99 },
      spec({ figures: { type: "number", label: "Figures", computed: { fn: "count", of: { types: ["figure"] } } } }),
    );
    expect(result.fields.figures).toBe(2);
    expect(result.diagnostics.map((d) => d.code)).toEqual(["COMPUTED_FIELD_WRITTEN"]);
  });

  it("reports evaluation errors without throwing", () => {
    const result = resolve(
      content,
      { when: "soon" },
      spec({
        when: { type: "string", required: false, label: "When" },
        bad: { type: "string", label: "Bad", computed: { fn: "formatDate", of: "when", format: "yyyy" } },
      }),
    );
    expect(result.fields.bad).toBeUndefined();
    expect(result.diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "COMPUTED_FIELD_ERROR" })]);
  });

  it("shows computed values and formatted dates where fields are displayed", () => {
    const doc = withFront([
      { id: "blk_d", type: "field", attrs: { fieldKey: "submittedOn" } } as Block,
      { id: "blk_c", type: "field", attrs: { fieldKey: "figures" } } as Block,
    ]);
    const result = resolve(
      doc,
      { submittedOn: "2026-04-02" },
      spec({
        submittedOn: { type: "date", required: true, label: "Submitted", format: "MMMM yyyy" },
        figures: { type: "number", label: "Figures", computed: { fn: "count", of: { types: ["figure"] } } },
      }),
    );
    expect(blocks(result, "front").map((b) => b.text)).toEqual([[{ text: "April 2026" }], [{ text: "2" }]]);
    expect(result.fields.submittedOn).toBe("2026-04-02"); // raw value is kept
  });
});
