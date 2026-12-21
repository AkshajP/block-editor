import { describe, expect, it } from "vitest";

import { templateJsonSchema } from "./jsonSchema";

type S = { [k: string]: any };

describe("templateJsonSchema", () => {
  const names = { styles: ["base", "h1"], counters: ["figure"], fields: ["title"], regions: ["body"], palette: ["paragraph"], macros: ["toc"] };
  const schema = templateJsonSchema(names) as S;
  const style = schema.properties.styles.additionalProperties.properties;

  it("is plain JSON without $refs", () => {
    const text = JSON.stringify(schema);
    expect(text).not.toContain("$ref");
    expect(JSON.parse(text)).toEqual(schema);
  });

  it("offers declared names where the spec refers to them", () => {
    expect(style.inherit.enum).toEqual(["base", "h1"]);
    expect(schema.properties.counters.additionalProperties.properties.resetBy.anyOf[0].enum).toEqual(["figure"]);
    expect(schema.properties.skeleton.items.properties.region.enum).toEqual(["body"]);
    const runs = schema.properties.regions.items.properties.lines.items.anyOf[0].properties.runs.items.anyOf;
    const field = runs.find((r: S) => r.properties.field).properties.field;
    expect(field.anyOf[0].enum).toEqual(["title"]);
    expect(field.anyOf[1].pattern).toMatch(/self/);
  });

  it("describes properties by context", () => {
    expect(schema.properties.page.properties.size.description).toBe("A4 or Letter.");
    expect(style.size.description).toBe("Font size, pt.");
    expect(schema.properties.regions.items.properties.label.description).toBe("The region's name in the editor.");
  });

  it("leaves references open without names", () => {
    const open = templateJsonSchema() as S;
    expect(open.properties.styles.additionalProperties.properties.inherit.enum).toBeUndefined();
  });

  it("doesn't share state between calls", () => {
    templateJsonSchema({ ...names, styles: ["x"] });
    expect((templateJsonSchema(names) as S).properties.styles.additionalProperties.properties.inherit.enum).toEqual(["base", "h1"]);
  });
});
