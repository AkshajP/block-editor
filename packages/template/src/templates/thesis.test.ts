import { describe, expect, it } from "vitest";
import { CORE_BASE } from "../core-base";
import { flattenTemplate } from "../flatten";
import { TemplateSpecSchema } from "../types";
import { validateTemplateForPublish } from "../validate";
import { THESIS_V1 } from "./thesis";

const flat = flattenTemplate(THESIS_V1, (id, version) =>
  id === "core-base" && version === 1 ? CORE_BASE : null
);

describe("THESIS_V1", () => {
  it("parses as an authored spec", () => {
    expect(TemplateSpecSchema.safeParse(THESIS_V1).success).toBe(true);
  });

  it("flattens over core/base@1 and passes publish validation", () => {
    expect(validateTemplateForPublish(flat)).toEqual({ valid: true, errors: [] });
  });

  it("inherits base counters/styles and adds every MVP macro", () => {
    expect(Object.keys(flat.counters)).toEqual(["section1", "section2", "figure", "table"]);
    expect(flat.styles.tocEntry1).toBeDefined();
    expect(flat.fields.title).toEqual(CORE_BASE.fields.title);
    expect(flat.fields.author).toMatchObject({ required: true, label: "Candidate" });
    expect(flat.generated.map((g) => g.macro)).toEqual(["toc", "listOfFigures", "listOfTables", "abbreviations"]);
  });
});
