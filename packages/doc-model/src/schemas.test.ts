import { describe, expect, it } from "vitest";
import { ContentDocSchema, BlockSchema } from "./schemas";
import { validDoc } from "./fixtures";

describe("ContentDocSchema", () => {
  it("accepts a valid doc", () => {
    const result = ContentDocSchema.safeParse(validDoc());
    expect(result.success).toBe(true);
  });

  it("accepts nested sections, lists, tables, quotes, figures", () => {
    const doc = validDoc();
    doc.regions.body.blocks.push({
      id: "blk_fig1" as any,
      type: "figure",
      attrs: {
        assetId: "ast_1" as any,
        title: [{ text: "Fig" }],
        alt: "alt text",
        numbered: true,
      },
    });
    doc.regions.body.blocks.push({
      id: "blk_list1" as any,
      type: "list",
      attrs: { ordered: false },
      children: [
        {
          id: "blk_li1" as any,
          type: "listItem",
          attrs: {},
          children: [{ id: "blk_p2" as any, type: "paragraph", attrs: {}, text: [{ text: "item" }] }],
        },
      ],
    });
    const result = ContentDocSchema.safeParse(doc);
    expect(result.success).toBe(true);
  });

  it("rejects doc missing required fields", () => {
    const result = ContentDocSchema.safeParse({ schemaVersion: 1 });
    expect(result.success).toBe(false);
  });

  it("rejects wrong schemaVersion", () => {
    const doc = { ...validDoc(), schemaVersion: 2 };
    const result = ContentDocSchema.safeParse(doc);
    expect(result.success).toBe(false);
  });

  it("rejects block with wrong discriminant / unknown type", () => {
    const result = BlockSchema.safeParse({ id: "blk_x", type: "bogus", attrs: {} });
    expect(result.success).toBe(false);
  });

  it("rejects a paragraph missing text", () => {
    const result = BlockSchema.safeParse({ id: "blk_x", type: "paragraph", attrs: {} });
    expect(result.success).toBe(false);
  });

  it("rejects a figure with an assetId not prefixed by ast_", () => {
    const result = BlockSchema.safeParse({
      id: "blk_x",
      type: "figure",
      attrs: {
        assetId: "not-an-asset-id",
        title: [],
        alt: "alt",
        numbered: false,
      },
    });
    expect(result.success).toBe(false);
  });

  it("rejects a blockId not prefixed by blk_", () => {
    const result = BlockSchema.safeParse({
      id: "not_a_block_id",
      type: "paragraph",
      attrs: {},
      text: [],
    });
    expect(result.success).toBe(false);
  });

  it("rejects an invalid mark discriminant", () => {
    const result = BlockSchema.safeParse({
      id: "blk_x",
      type: "paragraph",
      attrs: {},
      text: [{ text: "hi", marks: [{ t: "bogus" }] }],
    });
    expect(result.success).toBe(false);
  });

  it("accepts a footnote atom with nested inline content", () => {
    const result = BlockSchema.safeParse({
      id: "blk_x",
      type: "paragraph",
      attrs: {},
      text: [{ type: "footnote", content: [{ text: "note" }] }],
    });
    expect(result.success).toBe(true);
  });

  it("accepts a ref atom", () => {
    const result = BlockSchema.safeParse({
      id: "blk_x",
      type: "paragraph",
      attrs: {},
      text: [{ type: "ref", target: "blk_other", display: "full" }],
    });
    expect(result.success).toBe(true);
  });

  it("has no author-controlled pagination or layout", () => {
    const pageBreak = { id: "blk_pb", type: "pageBreak", attrs: {} };
    expect(ContentDocSchema.safeParse({ schemaVersion: 1, regions: { main: { blocks: [pageBreak] } } }).success).toBe(false);

    // Unknown attrs (old layout hints) are stripped on parse, never stored.
    const figure = {
      id: "blk_f",
      type: "figure",
      attrs: { assetId: "ast_1", title: [], alt: "", numbered: true, widthFraction: 0.5, placement: "float", variant: "wide" },
    };
    const parsed = ContentDocSchema.parse({ schemaVersion: 1, regions: { main: { blocks: [figure] } } });
    expect(parsed.regions.main.blocks[0].attrs).toEqual({ assetId: "ast_1", title: [], alt: "", numbered: true, variant: "wide" });
  });

  it("stores no section variant: a section's type comes from where it sits", () => {
    const section = { id: "blk_s", type: "section", attrs: { title: [], numbered: true, variant: "chapter" }, children: [] };
    const parsed = ContentDocSchema.parse({ schemaVersion: 1, regions: { main: { blocks: [section] } } });
    expect(parsed.regions.main.blocks[0].attrs).toEqual({ title: [], numbered: true });
  });
});
