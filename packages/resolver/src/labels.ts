import type { Inline } from "@block-editor/doc-model";
import type { CounterSpec, LabelRun } from "@block-editor/template";
import { formatNumeral } from "./numerals";
import { mergeStyles, StyleResolver, styleKey } from "./styles";
import type { DiagnosticCode, ResolvedRun, ResolvedStyle } from "./types";

export interface RunContext {
  /** Attrs of the block `self.*` refers to. */
  selfAttrs: Record<string, unknown>;
  /** Top-level field values (defaults applied). */
  fields: Record<string, unknown>;
  /** Counter snapshot to read `{ counter }` runs from. */
  counters: Record<string, number>;
  counterSpecs: Record<string, CounterSpec>;
  styles: StyleResolver;
  report: (code: DiagnosticCode, message: string) => void;
}

/** Turn a field value (string, number, rich text) into styled runs. */
export function valueToRuns(
  value: unknown,
  style: ResolvedStyle | undefined
): ResolvedRun[] {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) {
    return (value as Inline[]).flatMap((inline): ResolvedRun[] => {
      if ("text" in inline) {
        return [
          {
            text: inline.text,
            ...(style ? { style } : {}),
            ...(inline.marks?.length ? { marks: inline.marks } : {}),
          },
        ];
      }
      if (inline.type === "break") return [{ text: " ", ...(style ? { style } : {}) }];
      // Atoms (refs, footnotes) inside a label value aren't rendered.
      return [];
    });
  }
  return [{ text: String(value), ...(style ? { style } : {}) }];
}

/** Turn a value into the Inline[] shape used for block text. */
export function valueToInlines(value: unknown): Inline[] | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (Array.isArray(value)) return value as Inline[];
  return [{ text: String(value) }];
}

function lookupField(path: string, ctx: RunContext): unknown {
  if (path.startsWith("self.")) return ctx.selfAttrs[path.slice("self.".length)];
  if (!(path in ctx.fields)) {
    ctx.report("UNKNOWN_FIELD", `Label references unknown field "${path}"`);
  }
  return ctx.fields[path];
}

/** Materialise label runs: substitute counters and fields, apply styles
 * (label-level style under run-level style), then merge adjacent runs that
 * ended up identical in style and marks. */
export function buildRuns(
  runs: LabelRun[],
  labelStyleName: string | undefined,
  ctx: RunContext
): ResolvedRun[] {
  const labelStyle = resolveNamed(labelStyleName, ctx);
  const out: ResolvedRun[] = [];

  for (const run of runs) {
    const style = mergeStyles(labelStyle, resolveNamed(run.style, ctx));
    if ("lit" in run) {
      out.push({ text: run.lit, ...(style ? { style } : {}) });
    } else if ("counter" in run) {
      const spec = ctx.counterSpecs[run.counter];
      if (!spec) {
        ctx.report("UNDECLARED_COUNTER", `Label references undeclared counter "${run.counter}"`);
        continue;
      }
      const value = ctx.counters[run.counter] ?? spec.startAt - 1;
      out.push({ text: formatNumeral(value, spec.numeral), ...(style ? { style } : {}) });
    } else if ("field" in run) {
      out.push(...valueToRuns(lookupField(run.field, ctx), style));
    } else if ("pageNumber" in run) {
      // Filled in per page by layout; never merged with neighbours.
      out.push({ text: "", pageNumber: true, ...(style ? { style } : {}) });
    }
  }

  return mergeRuns(out);
}

function resolveNamed(name: string | undefined, ctx: RunContext): ResolvedStyle | undefined {
  if (!name) return undefined;
  if (!ctx.styles.has(name)) {
    ctx.report("UNKNOWN_STYLE", `Unknown style "${name}"`);
    return undefined;
  }
  return ctx.styles.resolve(name);
}

export function mergeRuns(runs: ResolvedRun[]): ResolvedRun[] {
  const out: ResolvedRun[] = [];
  for (const run of runs) {
    if (run.text === "" && !run.pageNumber) continue;
    const prev = out[out.length - 1];
    if (
      prev &&
      !prev.pageNumber &&
      !run.pageNumber &&
      styleKey(prev.style) === styleKey(run.style) &&
      styleKey(prev.marks) === styleKey(run.marks)
    ) {
      out[out.length - 1] = { ...prev, text: prev.text + run.text };
    } else {
      out.push(run);
    }
  }
  return out;
}

export function runsText(runs: ResolvedRun[]): string {
  return runs.map((r) => r.text).join("");
}
