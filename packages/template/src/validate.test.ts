import { describe, expect, it } from "vitest";
import { validateTemplateForPublish } from "./validate";
import { CORE_BASE } from "./core-base";

const BASE = CORE_BASE;
import type { TemplateSpec } from "./types";

function spec(overrides: Partial<TemplateSpec> = {}): TemplateSpec {
  return { ...BASE, ...overrides };
}

describe("validateTemplateForPublish", () => {
  it("passes CORE_BASE unchanged", () => {
    const result = validateTemplateForPublish(CORE_BASE);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("accepts only bundled font families", () => {
    const errors = validateTemplateForPublish(
      spec({ styles: { ...BASE.styles, code: { font: "Source Code Pro" }, fancy: { font: "Comic Sans MS" } } })
    ).errors;
    expect(errors).toEqual([
      'Style "fancy" uses font "Comic Sans MS", which isn\'t available; use one of "Source Serif 4", "Source Sans 3", "Source Code Pro"',
    ]);
  });

  it("flags a {counter} run referencing an undeclared counter", () => {
    const bad = spec({
      refs: {
        figure: {
          full: { runs: [{ counter: "doesNotExist" }] },
        },
      },
    });
    const result = validateTemplateForPublish(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('undeclared counter "doesNotExist"'))).toBe(true);
  });

  it("flags a counter resetBy referencing an undeclared counter", () => {
    const bad = spec({
      counters: {
        figure: {
          incrementOn: { types: ["figure"] },
          resetBy: "nope",
          startAt: 1,
          numeral: "decimal",
        },
      },
    });
    const result = validateTemplateForPublish(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('resetBy "nope"'))).toBe(true);
  });

  it("flags a cycle in counter resetBy chains", () => {
    const bad = spec({
      counters: {
        a: { incrementOn: {}, resetBy: "b", startAt: 1, numeral: "decimal" },
        b: { incrementOn: {}, resetBy: "a", startAt: 1, numeral: "decimal" },
      },
    });
    const result = validateTemplateForPublish(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("Cycle detected in counter resetBy chain"))).toBe(true);
  });

  it("flags a {field} run referencing an undeclared, non-self field", () => {
    const bad = spec({
      refs: {
        figure: {
          full: { runs: [{ field: "doesNotExist" }] },
        },
      },
    });
    const result = validateTemplateForPublish(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('undeclared field "doesNotExist"'))).toBe(true);
  });

  it("allows a {field} run that starts with self.", () => {
    const ok = spec({
      refs: {
        figure: {
          full: { runs: [{ field: "self.anything" }] },
        },
      },
    });
    const result = validateTemplateForPublish(ok);
    expect(result.valid).toBe(true);
  });

  it("flags a style inherit that does not resolve", () => {
    const bad = spec({
      styles: {
        body: { inherit: "ghost" },
      },
    });
    const result = validateTemplateForPublish(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('inherit "ghost"'))).toBe(true);
  });

  it("flags a cycle in style inherit chains", () => {
    const bad = spec({
      styles: {
        a: { inherit: "b" },
        b: { inherit: "a" },
      },
    });
    const result = validateTemplateForPublish(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("Cycle detected in style inherit chain"))).toBe(true);
  });

  it("flags a generated page placed in an undeclared region", () => {
    const bad = spec({
      generated: [
        {
          id: "gen_toc",
          macro: "toc",
          title: "TOC",
          place: { region: "margin", order: 0 },
          entries: {},
        },
      ],
    });
    const result = validateTemplateForPublish(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('undeclared region "margin"'))).toBe(true);
  });

  it("flags duplicate generated ids", () => {
    const bad = spec({
      generated: [
        { id: "gen_toc", macro: "toc", title: "A", place: { region: "front", order: 0 }, entries: {} },
        { id: "gen_toc", macro: "listOfFigures", title: "B", place: { region: "front", order: 1 }, entries: {} },
      ],
    });
    const result = validateTemplateForPublish(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('"gen_toc" is used 2 times'))).toBe(true);
  });

  it("collects multiple distinct violations in a single pass", () => {
    const bad = spec({
      counters: {
        a: { incrementOn: {}, resetBy: "ghost", startAt: 1, numeral: "decimal" },
      },
      styles: {
        body: { inherit: "ghost-style" },
      },
      refs: {
        figure: { full: { runs: [{ counter: "nope" }, { field: "nope2" }] } },
      },
      generated: [
        { id: "dup", macro: "toc", title: "A", place: { region: "margin", order: 0 }, entries: {} },
        { id: "dup", macro: "listOfFigures", title: "B", place: { region: "front", order: 1 }, entries: {} },
      ],
    });

    const result = validateTemplateForPublish(bad);
    expect(result.valid).toBe(false);
    // resetBy, style inherit, counter run, field run, region, duplicate id
    expect(result.errors.length).toBeGreaterThanOrEqual(6);
  });

  describe("generated macros", () => {
    const gen = (overrides: Record<string, unknown>) =>
      spec({
        generated: [
          {
            id: "gen_x",
            macro: "toc",
            title: "Contents",
            place: { region: "front", order: 0 },
            entries: {},
            ...overrides,
          } as never,
        ],
      });

    it("accepts a known macro with valid options, depths, and fields", () => {
      const result = validateTemplateForPublish(
        gen({
          options: { maxDepth: 2 },
          entries: {
            "1": { runs: [{ field: "self.title" }] },
            "2": { leader: "dots", showPage: true, runs: [{ field: "self.title" }] },
          },
        })
      );
      expect(result.errors).toEqual([]);
    });

    it("rejects an unknown macro", () => {
      const result = validateTemplateForPublish(gen({ macro: "listOfUnicorns" }));
      expect(result.errors).toEqual(['Generated section "gen_x" uses unknown macro "listOfUnicorns"']);
    });

    it("rejects options the macro doesn't accept", () => {
      const result = validateTemplateForPublish(gen({ options: { maxDepth: 99, colour: "red" } }));
      expect(result.errors.some((e) => e.includes("invalid options.maxDepth"))).toBe(true);
      expect(result.errors.some((e) => e.includes("colour"))).toBe(true);
    });

    it("rejects entry depths beyond the macro's maxDepth", () => {
      const result = validateTemplateForPublish(
        gen({ macro: "listOfFigures", entries: { "2": { runs: [] }, x: { runs: [] } } })
      );
      expect(result.errors).toHaveLength(2);
      expect(result.errors[0]).toContain("emits depths 1..1");
    });

    it("rejects self.* fields the macro doesn't expose", () => {
      const result = validateTemplateForPublish(
        gen({ macro: "abbreviations", entries: { "1": { runs: [{ field: "self.short" }, { field: "self.title" }] } } })
      );
      expect(result.errors).toEqual([
          'Generated section "gen_x" entries["1"] references self.title, but abbreviations exposes: short, expansion',
      ]);
    });
  });
});
