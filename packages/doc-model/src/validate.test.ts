import { describe, expect, it } from "vitest";
import { validateContentTree } from "./validate";
import { docOf, paragraph, section, validDoc } from "./fixtures";
import type { Block } from "./types";

describe("validateContentTree", () => {
  it("passes on a valid doc", () => {
    const result = validateContentTree(validDoc());
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("allows a generated block at the top of any region (templates narrow regions)", () => {
    const doc = docOf({
      front: [],
      body: [{ id: "blk_g1" as any, type: "generated", attrs: { generatedId: "gen_1" as any } }],
      back: [],
    });
    expect(validateContentTree(doc).valid).toBe(true);
  });

  it("rejects list items at the top of a region", () => {
    const doc = docOf({
      front: [],
      body: [{ id: "blk_li" as any, type: "listItem", attrs: {}, children: [] } as Block],
      back: [],
    });
    const result = validateContentTree(doc);
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain("<region body>");
  });

  it("rejects a generated block nested inside a section (any block except generated)", () => {
    const doc = docOf({
      front: [],
      body: [
        section("blk_s1", "A", [
          { id: "blk_g1" as any, type: "generated", attrs: { generatedId: "gen_1" as any } } as Block,
        ]),
      ],
      back: [],
    });
    const result = validateContentTree(doc);
    expect(result.valid).toBe(false);
  });

  it("rejects a paragraph directly under a list (list only allows listItem)", () => {
    const doc = docOf({
      front: [],
      body: [
        {
          id: "blk_list1" as any,
          type: "list",
          attrs: { ordered: false },
          children: [paragraph("blk_p1")],
        },
      ],
      back: [],
    });
    const result = validateContentTree(doc);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('parent "list"'))).toBe(true);
  });

  it("rejects a table child that is not a tableRow", () => {
    const doc = docOf({
      front: [],
      body: [
        {
          id: "blk_table1" as any,
          type: "table",
          attrs: { title: [], numbered: false, header: "none", columns: 1 },
          children: [paragraph("blk_p1")],
        },
      ],
      back: [],
    });
    const result = validateContentTree(doc);
    expect(result.valid).toBe(false);
  });

  it("rejects a tableCell child that is not paragraph/list/figure", () => {
    const doc = docOf({
      front: [],
      body: [
        {
          id: "blk_table1" as any,
          type: "table",
          attrs: { title: [], numbered: false, header: "none", columns: 1 },
          children: [
            {
              id: "blk_row1" as any,
              type: "tableRow",
              attrs: {},
              children: [
                {
                  id: "blk_cell1" as any,
                  type: "tableCell",
                  attrs: {},
                  children: [section("blk_badsection", "nope", [])],
                },
              ],
            },
          ],
        },
      ],
      back: [],
    });
    const result = validateContentTree(doc);
    expect(result.valid).toBe(false);
  });

  it("allows sections in front and back matter", () => {
    const doc = docOf({
      front: [section("blk_s1", "A", [])],
      body: [],
      back: [section("blk_s2", "B", [])],
    });
    const result = validateContentTree(doc);
    expect(result.valid).toBe(true);
  });

  it("detects duplicate block ids", () => {
    const doc = docOf({
      front: [paragraph("blk_dup")],
      body: [paragraph("blk_dup")],
      back: [],
    });
    const result = validateContentTree(doc);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("Duplicate block id"))).toBe(true);
  });

  it("detects duplicate labelKeys", () => {
    const doc = docOf({
      front: [],
      body: [
        section("blk_s1", "A", [], "fig:intro"),
        section("blk_s2", "B", [], "fig:intro"),
      ],
      back: [],
    });
    const result = validateContentTree(doc);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("Duplicate labelKey"))).toBe(true);
  });

  it("collects multiple violations, not just the first", () => {
    const doc = docOf({
      front: [paragraph("blk_dup")],
      body: [
        paragraph("blk_dup"),
        {
          id: "blk_list1" as any,
          type: "list",
          attrs: { ordered: false },
          children: [paragraph("blk_p1")],
        },
      ],
      back: [],
    });
    const result = validateContentTree(doc);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(2);
  });
});
