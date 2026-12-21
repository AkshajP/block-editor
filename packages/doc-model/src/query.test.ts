import { describe, expect, it } from "vitest";
import { depthOf, matchesPredicate } from "./query";
import { ContentDocSchema } from "./schemas";
import type { Block } from "./types";

const fig = { id: "blk_f", type: "figure", attrs: { assetId: "ast_1", title: [], alt: "", numbered: true } } as Block;
const sec = { id: "blk_s", type: "section", attrs: { title: [], numbered: false }, children: [] } as Block;

describe("matchesPredicate", () => {
  it("matches on types, region, role, depth, and where", () => {
    const at = { region: "main", role: "body" as const, depth: 2 };
    expect(matchesPredicate(fig, at, {})).toBe(true);
    expect(
      matchesPredicate(fig, at, { types: ["figure"], region: "main", role: "body", depth: 2, where: { numbered: true } })
    ).toBe(true);
    expect(matchesPredicate(fig, at, { types: ["table"] })).toBe(false);
    expect(matchesPredicate(fig, at, { region: "prelims" })).toBe(false);
    expect(matchesPredicate(fig, at, { role: "front" })).toBe(false);
    expect(matchesPredicate(fig, { region: "cover", depth: 2 }, { role: "body" })).toBe(false); // no role
    expect(matchesPredicate(fig, at, { depth: 1 })).toBe(false);
    expect(matchesPredicate(fig, at, { where: { numbered: false } })).toBe(false);
  });
});

describe("depthOf", () => {
  it("increments for sections only", () => {
    expect(depthOf(sec, 0)).toBe(1);
    expect(depthOf(sec, 1)).toBe(2);
    expect(depthOf(fig, 2)).toBe(2);
  });
});

describe("AbbrAtom schema", () => {
  const withInline = (inline: unknown) => ({
    schemaVersion: 1,
    regions: { main: { blocks: [{ id: "blk_p", type: "paragraph", attrs: {}, text: [inline] }] } },
  });

  it("accepts an abbreviation with or without expansion", () => {
    expect(ContentDocSchema.safeParse(withInline({ type: "abbr", short: "CNN" })).success).toBe(true);
    expect(
      ContentDocSchema.safeParse(withInline({ type: "abbr", short: "CNN", expansion: "Convolutional Neural Network" })).success
    ).toBe(true);
  });

  it("rejects an empty short or expansion", () => {
    expect(ContentDocSchema.safeParse(withInline({ type: "abbr", short: "" })).success).toBe(false);
    expect(ContentDocSchema.safeParse(withInline({ type: "abbr", short: "X", expansion: "" })).success).toBe(false);
  });
});
