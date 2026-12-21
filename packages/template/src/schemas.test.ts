import { describe, expect, it } from "vitest";
import { TemplateSpecSchema, FieldSpecSchema, LabelRunSchema, ComputedExprSchema } from "./schemas";
import { CORE_BASE } from "./core-base";

describe("TemplateSpecSchema", () => {
  it("accepts CORE_BASE", () => {
    expect(TemplateSpecSchema.safeParse(CORE_BASE).success).toBe(true);
  });

  it("rejects a spec missing required top-level keys", () => {
    const result = TemplateSpecSchema.safeParse({
      specVersion: 1,
      page: CORE_BASE.page,
    });
    expect(result.success).toBe(false);
  });

  it("rejects an invalid specVersion", () => {
    const result = TemplateSpecSchema.safeParse({
      ...CORE_BASE,
      specVersion: 2,
    });
    expect(result.success).toBe(false);
  });
});

describe("FieldSpecSchema", () => {
  it("accepts a plain field", () => {
    const result = FieldSpecSchema.safeParse({
      type: "string",
      required: true,
      label: "Title",
    });
    expect(result.success).toBe(true);
  });

  it("accepts a computed field", () => {
    const result = FieldSpecSchema.safeParse({
      type: "number",
      computed: { fn: "count", of: { types: ["figure"] } },
      label: "Figure Count",
    });
    expect(result.success).toBe(true);
  });

  it("rejects a field with an invalid type", () => {
    const result = FieldSpecSchema.safeParse({
      type: "banana",
      required: true,
      label: "Oops",
    });
    expect(result.success).toBe(false);
  });
});

describe("LabelRunSchema", () => {
  it.each([
    { lit: "Figure " },
    { counter: "figure" },
    { field: "self.title" },
  ])("accepts %o", (run) => {
    expect(LabelRunSchema.safeParse(run).success).toBe(true);
  });

  it("rejects a run with no recognized key", () => {
    expect(LabelRunSchema.safeParse({ foo: "bar" }).success).toBe(false);
  });
});

describe("ComputedExprSchema", () => {
  it("accepts a nested concat expression", () => {
    const result = ComputedExprSchema.safeParse({
      fn: "concat",
      of: ["a", { fn: "count", of: { types: ["figure"] } }],
      sep: ", ",
    });
    expect(result.success).toBe(true);
  });

  it("accepts a max expression over nested computed exprs", () => {
    const result = ComputedExprSchema.safeParse({
      fn: "max",
      of: [
        { fn: "count", of: { types: ["figure"] } },
        { fn: "wordCount", of: { types: ["paragraph"] } },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("rejects an unknown fn", () => {
    const result = ComputedExprSchema.safeParse({ fn: "nope", of: {} });
    expect(result.success).toBe(false);
  });
});
