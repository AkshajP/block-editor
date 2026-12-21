import type { BlockId } from "@block-editor/doc-model";
import { resolve } from "@block-editor/resolver";
import { CORE_BASE, flattenTemplate, provisionSkeleton, REPORT_V1 } from "@block-editor/template";
import { describe, expect, it } from "vitest";

import { DEV_CONTENT, DEV_FIELDS } from "@/editor/devFixture";

import { formatSpec } from "./format";
import { type Issue, issuePointer, sampleFieldValues } from "./model";
import { describePick, formLocationOf, pointer, pointerSegments } from "./pick";

const report = flattenTemplate(REPORT_V1, () => CORE_BASE);
let n = 0;
const content = provisionSkeleton(DEV_CONTENT, report, () => `blk_t${n++}` as BlockId).content;
const result = resolve(content, sampleFieldValues(report.fields, DEV_FIELDS), report);

describe("pointers", () => {
  it("escape and split RFC 6901 segments", () => {
    const p = pointer("blocks", "section@main.2", "a/b~c");
    expect(p).toBe("/blocks/section@main.2/a~1b~0c");
    expect(pointerSegments(p)).toEqual(["blocks", "section@main.2", "a/b~c"]);
  });

  it("map to form sections", () => {
    expect(formLocationOf("/regions/0/lines/1", report)).toEqual({ section: "regions", key: "cover", tab: "lines" });
    expect(formLocationOf("/regions/2/footer", report)).toEqual({ section: "regions", key: "main", tab: "running" });
    expect(formLocationOf("/authoring/palette/heading", report)).toEqual({ section: "palette", key: "heading" });
    expect(formLocationOf("/styles/h1", report)).toEqual({ section: "styles", key: "h1" });
  });
});

describe("describePick", () => {
  it("names a template line, its style chain and its fields", () => {
    const pick = describePick({ kind: "line", region: "cover", index: 0 }, report, result)!;
    expect(pick.title).toBe("Line 1 of Cover");
    expect(pick.targets.map((t) => t.pointer)).toEqual(["/regions/0/lines/0", "/styles/coverTitle", "/styles/base", "/fields/title"]);
    expect(pick.selector).toBe('[data-region="cover"] [data-region-line="0"]');
  });

  it("names a footer", () => {
    const pick = describePick({ kind: "band", region: "main", band: "footer" }, report, result)!;
    expect(pick.targets[0]).toMatchObject({ label: "Footer of Report", pointer: "/regions/2/footer" });
    expect(pick.targets.map((t) => t.pointer)).toContain("/fields/institution");
  });

  it("names a block's rules, most specific first, and its style", () => {
    const pick = describePick({ kind: "block", blockId: "blk_intro" }, report, result)!;
    const pointers = pick.targets.map((t) => t.pointer);
    expect(pointers.indexOf("/blocks/section@main")).toBeLessThan(pointers.indexOf("/blocks/section"));
    expect(pointers).toContain("/styles/chapterBand");
    expect(pointers).toContain("/counters/section1");
  });

  it("names a generated page", () => {
    const gen = result.regions.flatMap((r) => r.blocks).find((b) => b.type === "generated")!;
    const pick = describePick({ kind: "block", blockId: gen.id }, report, result)!;
    expect(pick.targets[0].pointer).toBe("/generated/0");
  });
});

describe("issuePointer", () => {
  const at = (message: string, path?: (string | number)[]) => issuePointer({ severity: "error", source: path ? "schema" : "publish", message, path } as Issue, report);

  it("reads publish messages", () => {
    expect(at('regions.cover.lines[1].fieldTable references undeclared field "x"')).toBe("/regions/0/lines/1/fieldTable");
    expect(at("regions.main.footer.left references undeclared field \"x\"")).toBe("/regions/2/footer/left");
    expect(at('Style "fancy" has inherit "nope" which is not a declared style')).toBe("/styles/fancy");
    expect(at('Generated section "gen_toc" uses unknown macro "x"')).toBe("/generated/0");
    expect(at("blocks.section@main.label: something")).toBe("/blocks/section@main");
    expect(at('Label run references undeclared counter "x"')).toBeNull();
  });

  it("uses schema paths", () => {
    expect(at("page.size: bad", ["page", "size"])).toBe("/page/size");
  });
});

describe("formatSpec", () => {
  const text = formatSpec(REPORT_V1);

  it("round-trips", () => {
    expect(JSON.parse(text)).toEqual(REPORT_V1);
  });

  it("orders keys and keeps short things on one line", () => {
    expect(Object.keys(JSON.parse(text)).slice(0, 4)).toEqual(["specVersion", "extends", "page", "regions"]);
    expect(text).toContain('{ "style": "coverTitle", "runs": [{ "field": "title" }] }');
    expect(text.split("\n").every((l) => l.length <= 140)).toBe(true);
  });

  it("puts ids first in regions regardless of stored key order", () => {
    const shuffled = { ...REPORT_V1, regions: REPORT_V1.regions.map((r) => Object.fromEntries(Object.entries(r).reverse())) };
    expect(formatSpec(shuffled)).toBe(text);
  });
});
