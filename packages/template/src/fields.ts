import { InlineSchema } from "@block-editor/doc-model";
import { z } from "zod";
import type { FieldSpec } from "./types";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isCalendarDate(value: string): boolean {
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day <= days;
}

const RichTextSchema = z.array(InlineSchema);

/** Why a value doesn't fit its field's type, or null when it does. */
function valueProblem(field: FieldSpec, value: unknown): string | null {
  switch (field.type) {
    case "string":
      return typeof value === "string" ? null : "must be text";
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? null : "must be a number";
    case "date":
      return typeof value === "string" && isCalendarDate(value) ? null : "must be a date (YYYY-MM-DD)";
    case "richText":
      return RichTextSchema.safeParse(value).success ? null : "must be rich text (inline runs)";
    case "asset":
      return typeof value === "string" && value.startsWith("ast_") ? null : "must be an asset id";
  }
}

export interface FieldValueProblem {
  key: string;
  message: string;
}

/**
 * Check author-supplied field values against the template's fields: every
 * key must be a declared, non-computed field, and every value must fit the
 * field's type. Missing required fields aren't problems here (a draft can
 * be incomplete); the resolver reports them.
 */
export function validateFieldValues(fields: Record<string, FieldSpec>, values: Record<string, unknown>): FieldValueProblem[] {
  const problems: FieldValueProblem[] = [];
  for (const [key, value] of Object.entries(values)) {
    const field = Object.hasOwn(fields, key) ? fields[key] : undefined;
    if (!field) {
      problems.push({ key, message: `"${key}" isn't a field of this template` });
      continue;
    }
    if ("computed" in field) {
      problems.push({ key, message: `"${field.label}" is computed and can't be written` });
      continue;
    }
    const problem = valueProblem(field, value);
    if (problem) problems.push({ key, message: `"${field.label}" ${problem}` });
  }
  return problems;
}

/** The values that fit `fields` (for carrying values across a template
 * switch), and the keys dropped. */
export function keepValidFieldValues(
  fields: Record<string, FieldSpec>,
  values: Record<string, unknown>
): { kept: Record<string, unknown>; dropped: string[] } {
  const bad = new Set(validateFieldValues(fields, values).map((p) => p.key));
  const kept = Object.fromEntries(Object.entries(values).filter(([k]) => !bad.has(k)));
  return { kept, dropped: [...bad].sort() };
}
