import { describe, expect, it } from "vitest";
import { formatNumeral, parseNumeral } from "./numerals";

describe("formatNumeral", () => {
  it("formats decimal", () => {
    expect(formatNumeral(7, "decimal")).toBe("7");
    expect(formatNumeral(0, "decimal")).toBe("0");
  });

  it("formats roman numerals", () => {
    expect(formatNumeral(1, "upperRoman")).toBe("I");
    expect(formatNumeral(4, "upperRoman")).toBe("IV");
    expect(formatNumeral(9, "lowerRoman")).toBe("ix");
    expect(formatNumeral(14, "lowerRoman")).toBe("xiv");
    expect(formatNumeral(1994, "upperRoman")).toBe("MCMXCIV");
    expect(formatNumeral(3999, "upperRoman")).toBe("MMMCMXCIX");
  });

  it("formats bijective alpha", () => {
    expect(formatNumeral(1, "upperAlpha")).toBe("A");
    expect(formatNumeral(26, "upperAlpha")).toBe("Z");
    expect(formatNumeral(27, "upperAlpha")).toBe("AA");
    expect(formatNumeral(52, "lowerAlpha")).toBe("az");
    expect(formatNumeral(703, "upperAlpha")).toBe("AAA");
  });

  it("falls back to decimal outside a numeral's range", () => {
    expect(formatNumeral(0, "upperRoman")).toBe("0");
    expect(formatNumeral(-2, "lowerAlpha")).toBe("-2");
    expect(formatNumeral(4000, "upperRoman")).toBe("4000");
  });
});

describe("parseNumeral", () => {
  it("parses digits as decimal in any style", () => {
    expect(parseNumeral("3", "lowerRoman")).toBe(3);
    expect(parseNumeral(" 12 ", "upperAlpha")).toBe(12);
  });

  it("parses roman numerals in either case", () => {
    expect(parseNumeral("iii", "lowerRoman")).toBe(3);
    expect(parseNumeral("III", "lowerRoman")).toBe(3);
    expect(parseNumeral("xiv", "decimal")).toBe(14);
    expect(parseNumeral("MCMXCIV", "upperRoman")).toBe(1994);
  });

  it("parses letters bijectively in alpha regions", () => {
    expect(parseNumeral("C", "upperAlpha")).toBe(3);
    expect(parseNumeral("aa", "lowerAlpha")).toBe(27);
  });

  it("resolves ambiguous letters by the region's style", () => {
    expect(parseNumeral("c", "lowerRoman")).toBe(100);
    expect(parseNumeral("c", "lowerAlpha")).toBe(3);
    expect(parseNumeral("i", "decimal")).toBe(1);
  });

  it("rejects input that doesn't fit the region's style", () => {
    expect(parseNumeral("x1", "decimal")).toBeNull();
    expect(parseNumeral("", "decimal")).toBeNull();
    expect(parseNumeral("iiii", "lowerRoman")).toBeNull(); // not a valid roman numeral
    expect(parseNumeral("zz", "decimal")).toBeNull();
    expect(parseNumeral("ii", "upperAlpha")).toBe(243); // letters (9×26 + 9), in an alpha region
  });
});
