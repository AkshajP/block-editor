import { getMacro } from "@block-editor/macros";
import { FONT_FAMILIES, fontFamily } from "@block-editor/fonts";
import { validateAuthoring } from "./authoring";
import { validateLevels } from "./levels";
import { validateSkeleton } from "./skeleton";
import { checkRuleKey } from "./rules";
import { ALLOWED_CHILDREN } from "@block-editor/doc-model";
import type { GeneratedSpec, LabelRun, LabelSpec, RunningSlotsSpec, TemplateSpec, WatermarkSpec } from "./types";

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Validates a flattened TemplateSpec against the invariants required before
 * a template version may be published. Collects *all* violations rather
 * than failing fast.
 */
export function validateTemplateForPublish(
  flatSpec: TemplateSpec
): ValidationResult {
  const errors: string[] = [];
  const regionIds = (flatSpec.regions ?? []).map((r) => r.id);

  const declaredCounters = new Set(Object.keys(flatSpec.counters ?? {}));
  const declaredFields = new Set(Object.keys(flatSpec.fields ?? {}));
  const declaredStyles = new Set(Object.keys(flatSpec.styles ?? {}));

  // Collect every LabelRun across the spec: block render labels, ref
  // formats, and generated entry runs.
  const allRuns: LabelRun[] = [];

  for (const [blockKey, block] of Object.entries(flatSpec.blocks ?? {})) {
    if (block.label) {
      allRuns.push(...collectRuns(block.label, `blocks.${blockKey}.label`, errors));
    }
  }

  for (const [refKey, ref] of Object.entries(flatSpec.refs ?? {})) {
    for (const variant of ["full", "numberOnly", "page"] as const) {
      const labelSpec = ref[variant];
      if (labelSpec) {
        const runs = collectRuns(labelSpec, `refs.${refKey}.${variant}`, errors);
        // In a page ref, { pageNumber } is the target's page.
        allRuns.push(...(variant === "page" ? runs.filter((r) => !("pageNumber" in r)) : runs));
      }
    }
  }

  for (const gen of flatSpec.generated ?? []) {
    for (const entry of Object.values(gen.entries ?? {})) {
      allRuns.push(...(entry.runs ?? []), ...(entry.unnumbered?.runs ?? []));
    }
  }

  // Also pull runs nested inside computed expressions used by fields, since
  // those don't reference counters/fields via LabelRun but may still be
  // worth walking for counter/field predicate references. (No LabelRuns live
  // inside ComputedExpr, so nothing further to collect there.)

  for (const run of allRuns) {
    if ("counter" in run) {
      if (!declaredCounters.has(run.counter)) {
        errors.push(
          `Label run references undeclared counter "${run.counter}"`
        );
      }
    } else if ("field" in run) {
      if (!declaredFields.has(run.field) && !run.field.startsWith("self.")) {
        errors.push(
          `Label run references undeclared field "${run.field}" (must be a declared field or start with "self.")`
        );
      }
    }
  }

  // counters[*].resetBy must reference a declared counter, with no cycles.
  for (const [counterKey, counter] of Object.entries(flatSpec.counters ?? {})) {
    if (counter.resetBy != null && !declaredCounters.has(counter.resetBy)) {
      errors.push(
        `Counter "${counterKey}" has resetBy "${counter.resetBy}" which is not a declared counter`
      );
    }
  }
  errors.push(
    ...findResetByCycles(flatSpec.counters ?? {}).map(
      (cycle) => `Cycle detected in counter resetBy chain: ${cycle}`
    )
  );

  // styles[*].inherit must resolve with no cycles; fonts must be bundled
  // (templates are untrusted, and a PDF must not depend on installed fonts).
  for (const [styleKey, style] of Object.entries(flatSpec.styles ?? {})) {
    if (style.font !== undefined && !fontFamily(style.font)) {
      errors.push(
        `Style "${styleKey}" uses font "${style.font}", which isn't available; use one of ${FONT_FAMILIES.map((f) => `"${f.family}"`).join(", ")}`
      );
    }
    if (style.inherit != null && !declaredStyles.has(style.inherit)) {
      errors.push(
        `Style "${styleKey}" has inherit "${style.inherit}" which is not a declared style`
      );
    }
  }
  errors.push(
    ...findStyleInheritCycles(flatSpec.styles ?? {}).map(
      (cycle) => `Cycle detected in style inherit chain: ${cycle}`
    )
  );

  // generated[*].place.region must be declared, generated[*].id unique.
  const seenGeneratedIds = new Map<string, number>();
  for (const gen of flatSpec.generated ?? []) {
    if (!regionIds.includes(gen.place?.region)) {
      errors.push(
        `Generated section "${gen.id}" is placed in undeclared region "${gen.place?.region}"`
      );
    }
    seenGeneratedIds.set(gen.id, (seenGeneratedIds.get(gen.id) ?? 0) + 1);
  }
  for (const [id, count] of seenGeneratedIds) {
    if (count > 1) {
      errors.push(`Generated section id "${id}" is used ${count} times; ids must be unique`);
    }
  }

  for (const gen of flatSpec.generated ?? []) {
    errors.push(...validateGenerated(gen));
  }

  for (const table of ["blocks", "refs"] as const) {
    for (const key of Object.keys(flatSpec[table] ?? {})) {
      const problem = checkRuleKey(key, regionIds);
      if (problem) errors.push(`${table}: ${problem}`);
    }
  }

  errors.push(...validateAuthoring(flatSpec));
  errors.push(...validateLevels(flatSpec));
  errors.push(...validateSkeleton(flatSpec));
  errors.push(...validateRegions(flatSpec, declaredFields, declaredStyles));

  // { pageNumber } only means something in running headers/footers (the
  // current page) and page refs (the target's page).
  if (allRuns.some((run) => "pageNumber" in run)) {
    errors.push("pageNumber runs are only allowed in region headers and footers and in refs.*.page");
  }

  for (const [name, counter] of Object.entries(flatSpec.counters ?? {})) {
    const region = counter.incrementOn.region;
    if (region !== undefined && !regionIds.includes(region)) {
      errors.push(`Counter "${name}" counts in undeclared region "${region}"`);
    }
  }

  return { valid: errors.length === 0, errors };
}

/** A generated page must name a registered macro, pass that macro's options
 * schema, use only entry depths the macro emits, and reference only the
 * `self.*` fields the macro exposes. */
function validateGenerated(gen: GeneratedSpec): string[] {
  const where = `Generated section "${gen.id}"`;
  const macro = getMacro(gen.macro);
  if (!macro) return [`${where} uses unknown macro "${gen.macro}"`];

  const errors: string[] = [];
  const parsed = macro.options.safeParse(gen.options ?? {});
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const path = issue.path.length ? `options.${issue.path.join(".")}` : "options";
      errors.push(`${where} (${macro.name}) has invalid ${path}: ${issue.message}`);
    }
  }

  for (const [depthKey, entry] of Object.entries(gen.entries ?? {})) {
    const depth = Number(depthKey);
    if (!Number.isInteger(depth) || depth < 1 || depth > macro.maxDepth) {
      errors.push(
        `${where} has entries["${depthKey}"], but ${macro.name} emits depths 1..${macro.maxDepth}`
      );
    }
    for (const run of [...(entry.runs ?? []), ...(entry.unnumbered?.runs ?? [])]) {
      if (!("field" in run) || !run.field.startsWith("self.")) continue;
      const field = run.field.slice("self.".length);
      if (!macro.entryFields.includes(field)) {
        errors.push(
          `${where} entries["${depthKey}"] references self.${field}, but ${macro.name} exposes: ${macro.entryFields.join(", ")}`
        );
      }
    }
  }
  return errors;
}

/** Regions: unique ids, at least one content region, kind-appropriate
 * settings, and running headers/footers/lines built only from runs that are
 * the same on every page (literals, fields) plus `pageNumber`. */
function validateRegions(
  spec: TemplateSpec,
  declaredFields: Set<string>,
  declaredStyles: Set<string>
): string[] {
  const errors: string[] = [];
  const regions = spec.regions ?? [];
  const seen = new Set<string>();

  if (regions.length === 0) errors.push("A template must declare at least one region");
  if (regions.length > 0 && !regions.some((r) => r.kind === "content")) {
    errors.push("A template needs at least one content region for authors to write in");
  }

  const checkStyle = (name: string | undefined, where: string) => {
    if (name !== undefined && !declaredStyles.has(name)) errors.push(`${where} uses undeclared style "${name}"`);
  };
  const checkRuns = (runs: LabelRun[] | undefined, where: string, allowPageNumber: boolean) => {
    for (const run of runs ?? []) {
      checkStyle(run.style, where);
      if ("counter" in run) {
        errors.push(`${where} can't use counters: running text is the same on every page (only pageNumber is computed)`);
      } else if ("field" in run) {
        if (run.field.startsWith("self.")) errors.push(`${where} can't use ${run.field}; there is no "self" here`);
        else if (!declaredFields.has(run.field)) errors.push(`${where} references undeclared field "${run.field}"`);
      } else if ("pageNumber" in run && !allowPageNumber) {
        errors.push(`${where} can't use pageNumber`);
      }
    }
  };
  const checkSlots = (slots: RunningSlotsSpec | null | undefined, where: string) => {
    if (!slots) return;
    checkStyle(slots.style, where);
    for (const side of ["left", "center", "right"] as const) checkRuns(slots[side], `${where}.${side}`, true);
  };

  const checkWatermark = (w: WatermarkSpec | null | undefined, where: string) => {
    if (!w) return;
    if (!w.items?.length) errors.push(`${where} needs at least one item (text or an image)`);
    w.items?.forEach((item, i) => {
      if ("text" in item) {
        if (!item.text.trim()) errors.push(`${where}.items[${i}] has no text`);
        checkStyle(item.style, `${where}.items[${i}]`);
      }
    });
  };
  checkWatermark(spec.watermark, "watermark");

  for (const region of regions) {
    const where = `regions.${region.id}`;
    if (seen.has(region.id)) errors.push(`Region id "${region.id}" is declared twice`);
    seen.add(region.id);
    checkWatermark(region.watermark, `${where}.watermark`);

    if (region.kind === "template") {
      if (!region.lines?.length) errors.push(`${where} is a template region but has no lines`);
      if (region.topLevel) errors.push(`${where}.topLevel: template regions hold no author blocks`);
    }
    region.lines?.forEach((line, i) => {
      const at = `${where}.lines[${i}]`;
      checkStyle(line.style, at);
      if ("runs" in line) {
        checkRuns(line.runs, at, false);
        return;
      }
      if ("image" in line) return;
      checkStyle(line.fieldTable.labelStyle, `${at}.fieldTable.labelStyle`);
      checkStyle(line.fieldTable.valueStyle, `${at}.fieldTable.valueStyle`);
      for (const field of line.fieldTable.fields) {
        if (!declaredFields.has(field)) errors.push(`${at}.fieldTable references undeclared field "${field}"`);
      }
    });

    for (const type of region.topLevel ?? []) {
      if (!ALLOWED_CHILDREN.region.includes(type as never)) {
        errors.push(`${where}.topLevel: "${type}" can't be at the top of a region`);
      }
    }

    checkSlots(region.header, `${where}.header`);
    checkSlots(region.footer, `${where}.footer`);
    if (!region.pageNumbering) {
      for (const [name, slots] of [["header", region.header], ["footer", region.footer]] as const) {
        for (const side of ["left", "center", "right"] as const) {
          if (slots?.[side]?.some((r) => "pageNumber" in r)) {
            errors.push(`${where}.${name}.${side} shows pageNumber, but the region's pages aren't numbered`);
          }
        }
      }
    }
  }
  return errors;
}

function collectRuns(
  labelSpec: LabelSpec,
  _location: string,
  _errors: string[]
): LabelRun[] {
  return labelSpec.runs ?? [];
}

function findResetByCycles(
  counters: TemplateSpec["counters"]
): string[] {
  const cycles: string[] = [];
  const keys = Object.keys(counters);

  for (const start of keys) {
    const visited = new Set<string>();
    let current: string | null = start;
    const path: string[] = [];

    while (current != null) {
      if (visited.has(current)) {
        path.push(current);
        cycles.push(path.join(" -> "));
        break;
      }
      visited.add(current);
      path.push(current);

      const counter: TemplateSpec["counters"][string] | undefined =
        counters[current];
      if (!counter) break;
      current = counter.resetBy;
    }
  }

  // De-duplicate equivalent cycles (same cycle discovered from different
  // starting points produces the same rotation signature).
  const unique = new Map<string, string>();
  for (const cycle of cycles) {
    const parts = cycle.split(" -> ");
    const cyclePart = parts.slice(parts.indexOf(parts[parts.length - 1]));
    const signature = [...new Set(cyclePart)].sort().join(",");
    if (!unique.has(signature)) {
      unique.set(signature, cycle);
    }
  }

  return [...unique.values()];
}

function findStyleInheritCycles(
  styles: TemplateSpec["styles"]
): string[] {
  const cycles: string[] = [];
  const keys = Object.keys(styles);

  for (const start of keys) {
    const visited = new Set<string>();
    let current: string | null | undefined = start;
    const path: string[] = [];

    while (current != null) {
      if (visited.has(current)) {
        path.push(current);
        cycles.push(path.join(" -> "));
        break;
      }
      visited.add(current);
      path.push(current);

      const style: TemplateSpec["styles"][string] | undefined =
        styles[current];
      if (!style) break;
      current = style.inherit ?? null;
    }
  }

  const unique = new Map<string, string>();
  for (const cycle of cycles) {
    const parts = cycle.split(" -> ");
    const cyclePart = parts.slice(parts.indexOf(parts[parts.length - 1]));
    const signature = [...new Set(cyclePart)].sort().join(",");
    if (!unique.has(signature)) {
      unique.set(signature, cycle);
    }
  }

  return [...unique.values()];
}
