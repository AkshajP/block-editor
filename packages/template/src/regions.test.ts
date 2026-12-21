import { describe, expect, it } from "vitest";
import { CORE_BASE } from "./core-base";
import { flattenTemplate } from "./flatten";
import { REPORT_V1 } from "./templates/report";
import type { RegionSpec, TemplateSpec } from "./types";
import { validateTemplateForPublish } from "./validate";

const BASE = CORE_BASE;
const withRegions = (regions: RegionSpec[], extra: Partial<TemplateSpec> = {}): TemplateSpec => ({ ...BASE, regions, ...extra });
const content = (id: string, extra: Partial<RegionSpec> = {}): RegionSpec => ({
  id,
  label: id,
  kind: "content",
  pageNumbering: { numeral: "decimal", start: 1 },
  ...extra,
});
const errors = (spec: TemplateSpec) => validateTemplateForPublish(spec).errors;

describe("region validation", () => {
  it("needs at least one content region and unique ids", () => {
    expect(errors(withRegions([]))).toContain("A template must declare at least one region");
    expect(
      errors(withRegions([{ id: "cover", label: "C", kind: "template", lines: [{ runs: [{ lit: "x" }] }], pageNumbering: null }]))
    ).toContain("A template needs at least one content region for authors to write in");
    expect(errors(withRegions([content("main"), content("main")]))).toContain('Region id "main" is declared twice');
  });

  it("needs lines in template regions and allows a title block in content regions", () => {
    expect(errors(withRegions([content("main"), { id: "cover", label: "C", kind: "template", pageNumbering: null }]))).toContain(
      "regions.cover is a template region but has no lines"
    );
    expect(errors(withRegions([content("main", { lines: [{ runs: [{ lit: "Report" }] }] })]))).toEqual([]);
  });

  it("checks field tables' fields and styles", () => {
    const errs = errors(
      withRegions([content("main", { lines: [{ fieldTable: { fields: ["nope"], labelStyle: "missing" } }] })])
    );
    expect(errs).toContain('regions.main.lines[0].fieldTable references undeclared field "nope"');
    expect(errs).toContain('regions.main.lines[0].fieldTable.labelStyle uses undeclared style "missing"');
  });

  it("keeps author blocks valid at a region's top level", () => {
    expect(errors(withRegions([content("main", { topLevel: ["listItem"] })]))).toContain(
      'regions.main.topLevel: "listItem" can\'t be at the top of a region'
    );
  });

  it("allows only literals, fields, and pageNumber in running headers and footers", () => {
    const errs = errors(
      withRegions([
        content("main", {
          footer: { left: [{ field: "author" }, { counter: "figure" }], right: [{ field: "self.title" }, { field: "nope" }] },
        }),
      ])
    );
    expect(errs).toEqual([
      "regions.main.footer.left can't use counters: running text is the same on every page (only pageNumber is computed)",
      'regions.main.footer.right can\'t use self.title; there is no "self" here',
      'regions.main.footer.right references undeclared field "nope"',
    ]);
  });

  it("rejects pageNumber outside headers/footers and in unnumbered regions", () => {
    expect(
      errors(withRegions([content("main", { pageNumbering: null, footer: { center: [{ pageNumber: true }] } })]))
    ).toContain("regions.main.footer.center shows pageNumber, but the region's pages aren't numbered");
    expect(
      errors(
        withRegions([
          content("main"),
          { id: "cover", label: "C", kind: "template", lines: [{ runs: [{ pageNumber: true }] }], pageNumbering: null },
        ])
      )
    ).toContain("regions.cover.lines[0] can't use pageNumber");
    expect(
      errors(withRegions([content("main")], { blocks: { figure: { label: { runs: [{ pageNumber: true }] } } } }))
    ).toContain("pageNumber runs are only allowed in region headers and footers and in refs.*.page");
    expect(
      errors(withRegions([content("main")], { refs: { figure: { page: { runs: [{ lit: "p. " }, { pageNumber: true }] } } } }))
    ).not.toContain("pageNumber runs are only allowed in region headers and footers and in refs.*.page");
  });

  it("checks that placements, @region rules, and counters name declared regions", () => {
    const errs = errors(
      withRegions([content("main")], {
        blocks: { "paragraph@appendix": { style: "body" } },
        counters: {
          ...BASE.counters,
          x: { incrementOn: { types: ["figure"], region: "ghost" }, resetBy: null, startAt: 1, numeral: "decimal" },
        },
      })
    );
    expect(errs).toContain('blocks: "paragraph@appendix" names undeclared region "appendix"');
    expect(errs).toContain('Counter "x" counts in undeclared region "ghost"');
  });
});

describe("REPORT_V1", () => {
  const flat = flattenTemplate(REPORT_V1, (id, v) => (id === "core-base" && v === 1 ? CORE_BASE : null));

  it("flattens over core/base@1 and publishes cleanly", () => {
    expect(validateTemplateForPublish(flat).errors).toEqual([]);
  });

  it("has the four regions with their own page treatment", () => {
    expect(flat.regions.map((r) => [r.id, r.kind, r.pageNumbering?.numeral ?? null, r.border ? "border" : "-"])).toEqual([
      ["cover", "template", null, "-"],
      ["prelims", "content", "lowerRoman", "-"],
      ["main", "content", "decimal", "border"],
      ["end", "content", "decimal", "-"],
    ]);
    expect(flat.regions[3].pageNumbering?.start).toBe("continue");
    expect(flat.blocks["paragraph@end"]).toEqual({ style: "endBody" });
    expect(flat.authoring?.palette.heading).toBeDefined(); // inherited palette
  });
});
