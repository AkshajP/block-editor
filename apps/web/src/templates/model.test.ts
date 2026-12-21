import { CORE_BASE, flattenTemplate, REPORT_V1, type TemplateSpec } from "@block-editor/template";
import { describe, expect, it } from "vitest";

import { childSpec, effectiveSpec, issuesFor, originOf, recordItems, renameRecordItem, resolveStyle, sampleFieldValues, sectionOfMessage, setRecordItem, specIssues } from "./model";

const parentFlat = flattenTemplate(CORE_BASE, () => null);
const resolveParent = (id: string, v: number) => (id === "core-base" && v === 1 ? CORE_BASE : null);

describe("effectiveSpec", () => {
  it("matches flattenTemplate for a system child", () => {
    expect(effectiveSpec(REPORT_V1, parentFlat)).toEqual(flattenTemplate(REPORT_V1, resolveParent));
  });

  it("a fresh child spec flattens to its parent's tables and passes publish", () => {
    const child = childSpec({ id: "core-base", version: 1 }, parentFlat);
    const flat = effectiveSpec(child, parentFlat);
    expect(flat.styles).toEqual(parentFlat.styles);
    expect(flat.regions).toEqual(parentFlat.regions);
    expect(specIssues(flat)).toEqual([]);
  });
});

describe("origins and record edits", () => {
  const child = childSpec({ id: "core-base", version: 1 }, parentFlat);

  it("classifies inherited, overridden and new values", () => {
    expect(originOf(undefined, { size: 11 })).toBe("inherited");
    expect(originOf({ size: 11 }, { size: 11 })).toBe("inherited");
    expect(originOf({ size: 12 }, { size: 11 })).toBe("override");
    expect(originOf({ size: 12 }, undefined)).toBe("own");
  });

  it("overrides an inherited style and resets it", () => {
    const edited = setRecordItem(child, "styles", "h1", { ...parentFlat.styles.h1, size: 30 });
    const items = recordItems(edited, parentFlat, "styles");
    expect(items.find((i) => i.key === "h1")).toMatchObject({ origin: "override", value: { size: 30, bold: true } });
    expect(items.find((i) => i.key === "body")?.origin).toBe("inherited");
    const reset = setRecordItem(edited, "styles", "h1", undefined);
    expect(effectiveSpec(reset, parentFlat).styles.h1).toEqual(parentFlat.styles.h1);
  });

  it("removes an inherited palette entry with null", () => {
    const edited = setRecordItem(child, "palette", "code", null);
    const item = recordItems(edited, parentFlat, "palette").find((i) => i.key === "code");
    expect(item).toMatchObject({ removed: true, value: null });
  });

  it("renames in place, keeping order", () => {
    const own: TemplateSpec = { ...child, counters: { a: parentFlat.counters.figure, b: parentFlat.counters.table } };
    expect(Object.keys(renameRecordItem(own, "counters", "a", "z").counters)).toEqual(["z", "b"]);
  });
});

describe("validation", () => {
  it("maps schema and publish problems to sections and items", () => {
    const own = setRecordItem(childSpec({ id: "core-base", version: 1 }, parentFlat), "styles", "fancy", { inherit: "missing", font: "Comic Sans" });
    const issues = specIssues(effectiveSpec(own, parentFlat));
    expect(issues.length).toBeGreaterThanOrEqual(2);
    expect(issues.every((i) => i.section === "styles")).toBe(true);
    expect(issuesFor(issues, "styles", "fancy")).toHaveLength(issues.length);
  });

  it("reports a broken shape by path", () => {
    const flat = { ...parentFlat, page: { ...parentFlat.page, size: "A5" } } as unknown as TemplateSpec;
    expect(specIssues(flat)[0]).toMatchObject({ source: "schema", section: "page" });
  });

  it("knows which section a message is about", () => {
    expect(sectionOfMessage('Generated section "gen_toc" uses unknown macro "x"')).toBe("generated");
    expect(sectionOfMessage("regions.body.header.left can't use counters")).toBe("regions");
    expect(sectionOfMessage('Counter "a" has resetBy "b" which is not a declared counter')).toBe("counters");
  });
});

describe("styles and samples", () => {
  it("applies the inherit chain", () => {
    expect(resolveStyle(parentFlat.styles, "h1")).toMatchObject({ font: "Source Serif 4", size: 22, bold: true });
    expect(resolveStyle({ a: { inherit: "b", size: 1 }, b: { inherit: "a", bold: true } }, "a")).toEqual({ size: 1, bold: true });
  });

  it("fills required fields the sample lacks", () => {
    const values = sampleFieldValues(
      {
        title: { type: "richText", required: true, label: "Title" },
        when: { type: "date", required: true, label: "Date" },
        n: { type: "number", computed: { fn: "count", of: {} }, label: "N" },
      },
      { title: "Hello", when: "not a date" }
    );
    expect(values).toEqual({ title: "Hello", when: "2026-01-01" });
  });
});
