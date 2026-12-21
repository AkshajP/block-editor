import { describe, expect, it } from "vitest";
import { doc, ctxFor, figure, para, section } from "../__tests__/fixture";
import { abbreviations } from "./abbreviations";

const content = doc(
  [],
  [
    section("blk_1", "One", [
      para("blk_p1", [
        { text: "A " },
        { type: "abbr", short: "CNN", expansion: "Convolutional Neural Network" },
        { text: " and " },
        { type: "abbr", short: "RNN" },
      ]),
      para("blk_p2", [
        { type: "abbr", short: "CNN" },
        { type: "footnote", content: [{ type: "abbr", short: "API", expansion: "Application Programming Interface" }] },
      ]),
      figure("blk_f", "x"),
    ]),
    section("blk_2", "Two", [
      para("blk_p3", [{ type: "abbr", short: "CNN", expansion: "Cable News Network" }, { type: "abbr", short: "api" }]),
    ]),
  ]
);

function run(options: unknown = {}) {
  const { ctx, diagnostics } = ctxFor(content);
  return { entries: abbreviations.collect(ctx, abbreviations.options.parse(options)), diagnostics };
}

describe("abbreviations", () => {
  it("groups uses by short, alphabetically, case-insensitive with stable tiebreak", () => {
    const { entries } = run();
    expect(entries.map((e) => e.fields.short)).toEqual(["API", "api", "CNN", "RNN"]);
    expect(entries.find((e) => e.fields.short === "CNN")?.fields.expansion).toBe("Convolutional Neural Network");
    expect(entries.find((e) => e.fields.short === "API")?.targetId).toBe("blk_p2"); // found inside a footnote
  });

  it("can sort by first use", () => {
    expect(run({ sort: "firstUse" }).entries.map((e) => e.fields.short)).toEqual(["CNN", "RNN", "API", "api"]);
  });

  it("reports conflicting and missing expansions", () => {
    const { diagnostics } = run();
    expect(diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "ABBR_CONFLICT", blockId: "blk_p3" }),
        expect.objectContaining({ code: "ABBR_NO_EXPANSION", message: expect.stringContaining('"RNN"') }),
        expect.objectContaining({ code: "ABBR_NO_EXPANSION", message: expect.stringContaining('"api"') }),
      ])
    );
    expect(diagnostics).toHaveLength(3);
  });

  it("chooses page targets per showPage", () => {
    const cnn = (showPage: string) => run({ showPage }).entries.find((e) => e.fields.short === "CNN")!.pageTargets;
    expect(cnn("none")).toEqual([]);
    expect(cnn("first")).toEqual(["blk_p1"]);
    expect(cnn("all")).toEqual(["blk_p1", "blk_p2", "blk_p3"]);
  });
});
