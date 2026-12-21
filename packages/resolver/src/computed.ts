import { type Block, type ContentDoc, type Inline, matchesPredicate } from "@block-editor/doc-model";
import { type RegionLayout, walkContent, type WalkedBlock } from "@block-editor/macros";
import type { ComputedExpr, TemplateSpec } from "@block-editor/template";
import { formatDate } from "./dates";
import type { DiagnosticCode } from "./types";

type Report = (severity: "error" | "warning", code: DiagnosticCode, message: string) => void;
type Value = string | number;

const MAX_NESTING = 16;

/** Text as counted for words: abbreviations count as their short form and a
 * cross-reference as one word (its label isn't resolved yet); footnotes are
 * excluded. */
function plainText(inlines: unknown): string {
  if (!Array.isArray(inlines)) return "";
  return (inlines as Inline[])
    .map((i) => {
      if ("text" in i) return i.text;
      if (i.type === "abbr") return i.short;
      if (i.type === "ref") return "ref";
      return " ";
    })
    .join("");
}

/** A block's own words: paragraph text plus its title (not its children's). */
function ownText(block: Block): string {
  const attrs = ((block as { attrs?: Record<string, unknown> }).attrs ?? {}) as Record<string, unknown>;
  return [plainText((block as { text?: unknown }).text), plainText(attrs.title)].join(" ");
}

/** Whitespace-separated tokens containing a letter or digit ("—" and "."
 * alone aren't words). */
function countWords(text: string): number {
  return text.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
}

/**
 * Evaluate the template's computed fields: a closed whitelist of functions
 * (SCHEMA.md §3.4), never an expression language. Pure; runs before the main
 * walk so labels and field blocks can show computed values.
 */
export function evaluateComputedFields(
  spec: TemplateSpec,
  content: ContentDoc,
  fields: Record<string, unknown>,
  report: Report,
  layout: RegionLayout = {}
): Record<string, unknown> {
  const computedKeys = Object.entries(spec.fields).filter(([, f]) => "computed" in f);
  if (computedKeys.length === 0) return fields;

  const walked: WalkedBlock[] = walkContent(content, layout);
  const out: Record<string, unknown> = { ...fields };

  const evaluate = (expr: ComputedExpr, depth: number): Value => {
    if (depth > MAX_NESTING) throw new Error(`nested more than ${MAX_NESTING} levels`);
    switch (expr.fn) {
      case "count":
        return walked.filter((w) => matchesPredicate(w.block, w, expr.of)).length;
      case "wordCount":
        return walked
          .filter((w) => matchesPredicate(w.block, w, expr.of))
          .reduce((n, w) => n + countWords(ownText(w.block)), 0);
      case "formatDate": {
        const formatted = formatDate(out[expr.of], expr.format);
        if (formatted === null) throw new Error(`field "${expr.of}" is not an ISO date`);
        return formatted;
      }
      case "concat":
        return expr.of
          .map((part) => (typeof part === "string" ? part : String(evaluate(part, depth + 1))))
          .join(expr.sep ?? "");
      case "max":
      case "min": {
        const values = expr.of.map((e) => Number(evaluate(e, depth + 1)));
        if (values.length === 0 || values.some(Number.isNaN)) throw new Error(`${expr.fn} needs numbers`);
        return expr.fn === "max" ? Math.max(...values) : Math.min(...values);
      }
    }
  };

  for (const [key, field] of computedKeys) {
    if (!("computed" in field)) continue;
    if (key in fields) {
      report("warning", "COMPUTED_FIELD_WRITTEN", `"${key}" is computed by the template; the stored value is ignored`);
    }
    try {
      const value = evaluate(field.computed, 0);
      out[key] = field.type === "number" ? Number(value) : String(value);
    } catch (e) {
      delete out[key];
      report("error", "COMPUTED_FIELD_ERROR", `Computed field "${key}": ${(e as Error).message}`);
    }
  }
  return out;
}

/** Field values as shown in the document: date fields with a `format` are
 * formatted; everything else is passed through. */
export function displayFields(spec: TemplateSpec, fields: Record<string, unknown>): Record<string, unknown> {
  const out = { ...fields };
  for (const [key, field] of Object.entries(spec.fields)) {
    if ("computed" in field || field.type !== "date" || !field.format) continue;
    const formatted = formatDate(out[key], field.format);
    if (formatted !== null) out[key] = formatted;
  }
  return out;
}
