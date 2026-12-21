import { describe, expect, it } from "vitest";
import { checkRuleKey, hasVariantRule, resolveRule, ruleKeys } from "./rules";

describe("ruleKeys", () => {
  it("orders keys from general to specific", () => {
    expect(ruleKeys("section", 2, "chapter")).toEqual(["section", "section.2", "section#chapter", "section#chapter.2"]);
    expect(ruleKeys("figure", 1, "wide")).toEqual(["figure", "figure#wide"]);
    expect(ruleKeys("paragraph", 0)).toEqual(["paragraph"]);
    expect(ruleKeys("paragraph", 0, undefined, "end")).toEqual(["paragraph", "paragraph@end"]);
    expect(ruleKeys("section", 1, "chapter", "main")).toEqual([
      "section", "section@main", "section.1", "section@main.1",
      "section#chapter", "section#chapter@main", "section#chapter.1", "section#chapter@main.1",
    ]);
  });
});

describe("resolveRule", () => {
  const table = {
    section: { style: "h1", label: { runs: [{ lit: "A" }] }, tocDepth: 1 },
    "section.2": { style: "h2" },
    "section#chapter": { startOnPage: "recto", label: { runs: [{ lit: "Chapter" }] } },
  };

  it("merges matching rules, specific keys winning; arrays replace", () => {
    expect(resolveRule(table, "section", 1, "chapter")).toEqual({
      style: "h1",
      tocDepth: 1,
      startOnPage: "recto",
      label: { runs: [{ lit: "Chapter" }] },
    });
    expect(resolveRule(table, "section", 2)).toEqual({ style: "h2", label: { runs: [{ lit: "A" }] }, tocDepth: 1 });
    expect(resolveRule(table, "figure", 0)).toBeUndefined();
  });

  it("applies region rules to blocks in that region only", () => {
    const t = { paragraph: { style: "body", spaceAfter: 0 }, "paragraph@end": { style: "endBody" } };
    expect(resolveRule(t, "paragraph", 0, undefined, "end")).toEqual({ style: "endBody", spaceAfter: 0 });
    expect(resolveRule(t, "paragraph", 0, undefined, "main")).toEqual({ style: "body", spaceAfter: 0 });
  });

  it("knows whether a variant has any rule", () => {
    expect(hasVariantRule(table, "section", "chapter")).toBe(true);
    expect(hasVariantRule(table, "section", "appendix")).toBe(false);
  });
});

describe("checkRuleKey", () => {
  it.each([
    ["section", null],
    ["section.2", null],
    ["figure#wide", null],
    ["section#chapter.1", null],
    ["paragraph@end", null],
    ["section#chapter@main.2", null],
    ["paragraph@End", "malformed"],
    ["figure.2", "only valid for sections"],
    ["pageBreak", "unknown block type"],
    ["section#", "malformed"],
    ["section.0", "≥ 1"],
  ])("%s", (key, problem) => {
    const result = checkRuleKey(key);
    if (problem === null) expect(result).toBeNull();
    else expect(result).toContain(problem);
  });
});
