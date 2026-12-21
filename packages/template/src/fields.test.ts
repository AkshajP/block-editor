import { describe, expect, it } from "vitest";
import { keepValidFieldValues, validateFieldValues } from "./fields";
import type { FieldSpec } from "./types";

const fields: Record<string, FieldSpec> = {
  title: { type: "string", required: true, label: "Title" },
  pages: { type: "number", required: false, label: "Pages" },
  due: { type: "date", required: true, label: "Due date" },
  summary: { type: "richText", required: false, label: "Summary" },
  logo: { type: "asset", required: false, label: "Logo" },
  words: { type: "number", label: "Words", computed: { fn: "wordCount", of: {} } },
};

describe("validateFieldValues", () => {
  it("accepts values of the right type, and missing required fields", () => {
    expect(
      validateFieldValues(fields, {
        title: "A",
        pages: 3,
        due: "2024-02-29",
        summary: [{ text: "Hi", marks: [{ t: "bold" }] }, { type: "abbr", short: "CNN" }],
        logo: "ast_1",
      })
    ).toEqual([]);
    expect(validateFieldValues(fields, {})).toEqual([]);
  });

  it("rejects unknown and computed keys", () => {
    expect(validateFieldValues(fields, { nope: 1, words: 5, toString: "x" }).map((p) => p.message)).toEqual([
      '"nope" isn\'t a field of this template',
      '"Words" is computed and can\'t be written',
      '"toString" isn\'t a field of this template',
    ]);
  });

  it("rejects values that don't fit the type", () => {
    const problems = validateFieldValues(fields, {
      title: 4,
      pages: "3",
      due: "2023-02-29",
      summary: "plain",
      logo: "file.png",
    });
    expect(problems).toEqual([
      { key: "title", message: '"Title" must be text' },
      { key: "pages", message: '"Pages" must be a number' },
      { key: "due", message: '"Due date" must be a date (YYYY-MM-DD)' },
      { key: "summary", message: '"Summary" must be rich text (inline runs)' },
      { key: "logo", message: '"Logo" must be an asset id' },
    ]);
  });

  it("rejects null, NaN, and dates with a time or bad month", () => {
    expect(validateFieldValues(fields, { title: null, pages: Number.NaN, due: "2024-01-01T00:00" }).map((p) => p.key)).toEqual([
      "title",
      "pages",
      "due",
    ]);
    expect(validateFieldValues(fields, { due: "2024-13-01" })).toHaveLength(1);
  });
});

describe("keepValidFieldValues", () => {
  it("keeps what fits and lists what was dropped", () => {
    expect(keepValidFieldValues(fields, { title: "A", pages: "x", author: "B", words: 2 })).toEqual({
      kept: { title: "A" },
      dropped: ["author", "pages", "words"],
    });
  });
});
