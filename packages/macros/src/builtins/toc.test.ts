import { describe, expect, it } from "vitest";
import { doc, ctxFor, para, section } from "../__tests__/fixture";
import { toc } from "./toc";

const content = doc(
  [section("blk_abs", "Abstract")],
  [
    section("blk_intro", "Introduction", [para("blk_p", [{ text: "hi" }])], { labelKey: "sec:intro" }),
    section("blk_design", "Design", [
      section("blk_arch", "Architecture", [section("blk_deep", "Deep detail")]),
      section("blk_hidden", "Hidden", [], { tocDepthOverride: 1 }),
    ]),
  ],
  [section("blk_ack", "Acknowledgements", [], { numbered: false })]
);

const run = (options: unknown = {}, rule?: Parameters<typeof ctxFor>[1]) => {
  const { ctx } = ctxFor(content, rule);
  return toc.collect(ctx, toc.options.parse(options));
};

describe("toc", () => {
  it("lists body and back sections in order with their depth (defaults)", () => {
    const entries = run();
    expect(entries.map((e) => [e.targetId, e.depth])).toEqual([
      ["blk_intro", 1],
      ["blk_design", 1],
      ["blk_arch", 2],
      ["blk_deep", 3],
      ["blk_ack", 1],
    ]);
    expect(entries[0]).toMatchObject({
      fields: { title: [{ text: "Introduction" }], labelKey: "sec:intro" },
      pageTargets: ["blk_intro"],
    });
  });

  it("respects maxDepth, numberedOnly, and roles", () => {
    expect(run({ maxDepth: 1, numberedOnly: true, roles: ["front", "body"] }).map((e) => e.targetId)).toEqual([
      "blk_abs",
      "blk_intro",
      "blk_design",
    ]);
  });

  it("drops sections deeper than their tocDepthOverride", () => {
    expect(run().map((e) => e.targetId)).not.toContain("blk_hidden");
  });

  it("drops sections whose template rule has tocDepth: null", () => {
    const entries = run({}, (b) => (b.depth === 2 ? { tocDepth: null } : undefined));
    expect(entries.map((e) => e.targetId)).toEqual(["blk_intro", "blk_design", "blk_deep", "blk_ack"]);
  });

  it("scopes by region id ahead of roles", () => {
    expect(run({ regions: ["front"] }).map((e) => e.targetId)).toEqual(["blk_abs"]);
  });

  it("rejects unknown and out-of-range options", () => {
    expect(toc.options.safeParse({ maxDepth: 0 }).success).toBe(false);
    expect(toc.options.safeParse({ depth: 2 }).success).toBe(false);
    expect(toc.options.safeParse({ matters: ["body"] }).success).toBe(false); // pre-regions option name
  });
});
