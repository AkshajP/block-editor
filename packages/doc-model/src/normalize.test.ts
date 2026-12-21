import { describe, expect, it } from "vitest";
import { normalize } from "./normalize";
import { paragraph, section } from "./fixtures";

describe("normalize", () => {
  it("returns blocks unchanged if children already populated", () => {
    const input = [section("blk_s1", "A", [paragraph("blk_p1")])];
    const result = normalize(input);
    expect(result).toEqual(input);
  });

  it("nests trailing blocks under the preceding section", () => {
    const s = section("blk_s1", "A", []);
    const p = paragraph("blk_p1");
    const result = normalize([s, p]);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("blk_s1");
    expect((result[0] as any).children).toHaveLength(1);
    expect((result[0] as any).children[0].id).toBe("blk_p1");
  });

  it("leaves blocks before the first section at the top level", () => {
    const p = paragraph("blk_p0");
    const s = section("blk_s1", "A", []);
    const result = normalize([p, s]);
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe("blk_p0");
    expect(result[1].id).toBe("blk_s1");
  });

  it("starts a new nesting group on each new sibling section", () => {
    const s1 = section("blk_s1", "A", []);
    const p1 = paragraph("blk_p1");
    const s2 = section("blk_s2", "B", []);
    const p2 = paragraph("blk_p2");
    const result = normalize([s1, p1, s2, p2]);
    expect(result).toHaveLength(2);
    expect((result[0] as any).children.map((c: any) => c.id)).toEqual(["blk_p1"]);
    expect((result[1] as any).children.map((c: any) => c.id)).toEqual(["blk_p2"]);
  });

  it("recursively normalizes nested children arrays", () => {
    const innerSection = section("blk_inner", "Inner", []);
    const innerPara = paragraph("blk_innerp");
    const outer = section("blk_outer", "Outer", [innerSection, innerPara]);
    const result = normalize([outer]);
    const outerChildren = (result[0] as any).children;
    expect(outerChildren).toHaveLength(1);
    expect(outerChildren[0].id).toBe("blk_inner");
    expect(outerChildren[0].children.map((c: any) => c.id)).toEqual(["blk_innerp"]);
  });
});
