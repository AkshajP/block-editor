import { describe, expect, it } from "vitest";
import { flattenTemplate, deepMerge } from "./flatten";
import type { TemplateSpec } from "./types";
import { CORE_BASE } from "./core-base";

const BASE = CORE_BASE;

function baseSpec(overrides: Partial<TemplateSpec> = {}): TemplateSpec {
  return {
    ...BASE,
    ...overrides,
  };
}

describe("deepMerge", () => {
  it("merges plain objects key-by-key recursively", () => {
    const base = { a: { x: 1, y: 2 }, b: 1 };
    const override = { a: { y: 3, z: 4 } };
    expect(deepMerge(base, override)).toEqual({ a: { x: 1, y: 3, z: 4 }, b: 1 });
  });

  it("replaces arrays wholesale instead of concatenating", () => {
    const base = { list: [1, 2, 3] };
    const override = { list: [9] };
    expect(deepMerge(base, override)).toEqual({ list: [9] });
  });

  it("replaces an object with an array if override type differs", () => {
    const base = { value: { a: 1 } };
    const override = { value: [1, 2] };
    expect(deepMerge(base, override)).toEqual({ value: [1, 2] });
  });

  it("keeps base keys not present in override", () => {
    const base = { a: 1, b: 2 };
    const override = { a: 10 };
    expect(deepMerge(base, override)).toEqual({ a: 10, b: 2 });
  });
});

describe("flattenTemplate", () => {
  it("returns the spec unchanged when there is no extends chain", () => {
    const spec = baseSpec({ extends: null });
    const flat = flattenTemplate(spec, () => null);
    expect(flat).toEqual(spec);
  });

  it("deep-merges a single level of inheritance, child overriding parent", () => {
    const parent = baseSpec({
      extends: null,
      styles: { body: { font: "Georgia", size: 11 } },
    });
    const child = baseSpec({
      extends: { id: "parent", version: 1 },
      styles: { body: { size: 12 }, heading1: { font: "Arial" } },
    });

    const flat = flattenTemplate(child, (id, version) =>
      id === "parent" && version === 1 ? parent : null
    );

    expect(flat.styles.body).toEqual({ font: "Georgia", size: 12 });
    expect(flat.styles.heading1).toEqual({ font: "Arial" });
  });

  it("merges multiple levels of inheritance oldest-first", () => {
    const grandparent = baseSpec({
      extends: null,
      counters: { figure: { incrementOn: { types: ["figure"] }, resetBy: null, startAt: 1, numeral: "decimal" } },
    });
    const parent = baseSpec({
      extends: { id: "grandparent", version: 1 },
      counters: { figure: { startAt: 5 } as never },
    });
    const child = baseSpec({
      extends: { id: "parent", version: 1 },
      counters: { table: { incrementOn: { types: ["table"] }, resetBy: null, startAt: 1, numeral: "decimal" } },
    });

    const flat = flattenTemplate(child, (id, version) => {
      if (id === "grandparent" && version === 1) return grandparent;
      if (id === "parent" && version === 1) return parent;
      return null;
    });

    expect(flat.counters.figure.startAt).toBe(5);
    expect(flat.counters.figure.numeral).toBe("decimal");
    expect(flat.counters.table).toBeTruthy();
  });

  it("replaces arrays wholesale across the extends chain (generated sections)", () => {
    const parent = baseSpec({
      extends: null,
      generated: [
        {
          id: "gen_toc",
          macro: "toc",
          title: "Table of Contents",
          place: { region: "front", order: 0 },
          entries: {},
        },
      ],
    });
    const child = baseSpec({
      extends: { id: "parent", version: 1 },
      generated: [
        {
          id: "gen_lof",
          macro: "listOfFigures",
          title: "List of Figures",
          place: { region: "front", order: 1 },
          entries: {},
        },
      ],
    });

    const flat = flattenTemplate(child, (id, version) =>
      id === "parent" && version === 1 ? parent : null
    );

    expect(flat.generated).toHaveLength(1);
    expect(flat.generated[0].id).toBe("gen_lof");
  });

  it("throws when the extends chain cannot be resolved", () => {
    const child = baseSpec({ extends: { id: "missing", version: 1 } });
    expect(() => flattenTemplate(child, () => null)).toThrow(/not found/);
  });

  it("detects a direct self-referencing cycle", () => {
    const selfRef: TemplateSpec = baseSpec({
      extends: { id: "self", version: 1 },
    });
    expect(() =>
      flattenTemplate(selfRef, (id, version) =>
        id === "self" && version === 1 ? selfRef : null
      )
    ).toThrow(/Cycle detected/);
  });

  it("detects an indirect cycle (A -> B -> A)", () => {
    const specA: TemplateSpec = baseSpec({
      extends: { id: "b", version: 1 },
    });
    const specB: TemplateSpec = baseSpec({
      extends: { id: "a", version: 1 },
    });

    expect(() =>
      flattenTemplate(specA, (id, version) => {
        if (id === "a" && version === 1) return specA;
        if (id === "b" && version === 1) return specB;
        return null;
      })
    ).toThrow(/Cycle detected/);
  });
});
