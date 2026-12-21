import { describe, expect, it } from "vitest";
import { styleToCss } from "./styleToCss";

describe("styleToCss", () => {
  it("maps print properties: bands, rules, padding, width", () => {
    expect(
      styleToCss({
        background: "#e8ecf3",
        borderTop: { width: 1, color: "#333333" },
        borderBottom: { width: 0.5, style: "dashed" },
        border: { width: 0.75, style: "double", color: "#000000" },
        padding: { top: 2, left: 6 },
      })
    ).toEqual({
      backgroundColor: "#e8ecf3",
      printColorAdjust: "exact",
      borderTop: "1pt solid #333333",
      borderBottom: "0.5pt dashed currentColor",
      border: "0.75pt double #000000",
      padding: "2pt 0pt 0pt 6pt",
    });
    expect(styleToCss({ padding: 4 })).toEqual({ padding: "4pt" });
  });

  it("places a narrower box by its alignment", () => {
    expect(styleToCss({ width: 80, align: "center" })).toEqual({
      width: "80%",
      textAlign: "center",
      marginLeft: "auto",
      marginRight: "auto",
    });
    expect(styleToCss({ width: 50 })).toEqual({ width: "50%" });
  });

  it("picks the list marker by list kind", () => {
    const list = { bullet: "dash", listNumber: "lowerRoman" } as const;
    expect(styleToCss(list)).toEqual({ listStyleType: '"– "' });
    expect(styleToCss(list, { ordered: true })).toEqual({ listStyleType: "lower-roman" });
    expect(styleToCss({ bullet: "disc" }, { ordered: true })).toEqual({});
  });
});
