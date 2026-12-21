import { describe, expect, it } from "vitest";
import { builtInMacros, getMacro, listMacros } from "./registry";

describe("macro registry", () => {
  it("has the MVP built-ins", () => {
    expect(listMacros().map((m) => m.name)).toEqual(["toc", "listOfFigures", "listOfTables", "abbreviations"]);
    expect(getMacro("toc")?.label).toBe("Table of contents");
    expect(getMacro("nope")).toBeUndefined();
  });

  it.each(builtInMacros.map((m) => [m.name, m] as const))("%s: options default from {} and declares its contract", (_name, macro) => {
    expect(macro.options.safeParse({}).success).toBe(true);
    expect(macro.maxDepth).toBeGreaterThanOrEqual(1);
    expect(macro.entryFields.length).toBeGreaterThan(0);
    expect(new Set(macro.entryFields).size).toBe(macro.entryFields.length);
  });

  it("does not depend on template, resolver, react, lexical, or yjs", async () => {
    const pkg = (await import("../package.json")).default as { dependencies?: Record<string, string> };
    const deps = Object.keys(pkg.dependencies ?? {});
    for (const banned of ["@block-editor/template", "@block-editor/resolver", "react", "lexical", "yjs"]) {
      expect(deps).not.toContain(banned);
    }
  });
});
