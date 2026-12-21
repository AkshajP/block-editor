import { describe, expect, it } from "vitest";
import { doc, ctxFor, figure, section, table } from "../__tests__/fixture";
import { listOfFigures } from "./listOfFigures";
import { listOfTables } from "./listOfTables";

const content = doc(
  [figure("blk_cover", "Cover art")],
  [
    section("blk_1", "One", [
      figure("blk_f1", "Encoder", { labelKey: "fig:enc" }),
      table("blk_t1", "Results"),
      figure("blk_logo", "Logo", { numbered: false }),
    ]),
    section("blk_2", "Two", [figure("blk_f2", "Decoder"), table("blk_t2", "Ablations")]),
  ]
);

describe("listOfFigures", () => {
  it("lists numbered figures from every region in document order", () => {
    const { ctx } = ctxFor(content);
    const entries = listOfFigures.collect(ctx, listOfFigures.options.parse({}));
    expect(entries.map((e) => e.targetId)).toEqual(["blk_cover", "blk_f1", "blk_f2"]);
    expect(entries[1]).toEqual({
      depth: 1,
      targetId: "blk_f1",
      fields: { title: [{ text: "Encoder" }], labelKey: "fig:enc" },
      counters: {},
      pageTargets: ["blk_f1"],
    });
  });

  it("can include unnumbered figures and restrict by role or region id", () => {
    const { ctx } = ctxFor(content);
    const entries = listOfFigures.collect(ctx, listOfFigures.options.parse({ numberedOnly: false, roles: ["body"] }));
    expect(listOfFigures.collect(ctx, listOfFigures.options.parse({ regions: ["front"] })).map((e) => e.targetId)).toEqual(["blk_cover"]);
    expect(entries.map((e) => e.targetId)).toEqual(["blk_f1", "blk_logo", "blk_f2"]);
  });
});

describe("listOfTables", () => {
  it("lists tables only", () => {
    const { ctx } = ctxFor(content);
    const entries = listOfTables.collect(ctx, listOfTables.options.parse({}));
    expect(entries.map((e) => e.targetId)).toEqual(["blk_t1", "blk_t2"]);
  });
});
