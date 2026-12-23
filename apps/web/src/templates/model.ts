import type { ResolvedStyle } from "@block-editor/resolver";
import {
  deepMerge,
  type FieldSpec,
  type PaletteEntry,
  type StyleSpec,
  type TemplateSpec,
  TemplateSpecSchema,
  validateTemplateForPublish,
} from "@block-editor/template";

// Pure helpers behind the template studio: inheritance (own spec vs the
// parent's flattened spec), editing record sections, and validation
// mapped to the studio's sections. No React, no I/O.

export type SectionId =
  | "page"
  | "regions"
  | "fields"
  | "styles"
  | "counters"
  | "blocks"
  | "refs"
  | "generated"
  | "palette"
  | "skeleton"
  | "settings";

export const SECTIONS: { id: SectionId; label: string }[] = [
  { id: "page", label: "Page Setup" },
  { id: "regions", label: "Regions" },
  { id: "fields", label: "Fields" },
  { id: "styles", label: "Styles" },
  { id: "counters", label: "Counters" },
  { id: "blocks", label: "Block Rules" },
  { id: "refs", label: "References" },
  { id: "generated", label: "Generated Pages" },
  { id: "palette", label: "Authoring Palette" },
  { id: "skeleton", label: "Skeleton" },
  { id: "settings", label: "Inheritance & Settings" },
];

/** The spec as documents see it: the parent's flattened spec with this
 * version's own spec merged over it (objects key by key, arrays replace). */
export function effectiveSpec(own: TemplateSpec, parentFlat: TemplateSpec | null): TemplateSpec {
  return parentFlat ? deepMerge(parentFlat, own) : own;
}

/** JSON equality, ignoring key order. */
export function sameJson(a: unknown, b: unknown): boolean {
  return stableJson(a) === stableJson(b);
}

function stableJson(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as Record<string, unknown>)[k]]))
      : v
  );
}

/** Where an effective value comes from. "inherited": the parent's value
 * applies unchanged; "override": this version changes the parent's;
 * "own": the parent has none. */
export type Origin = "inherited" | "override" | "own";

export function originOf(ownValue: unknown, parentValue: unknown): Origin {
  if (parentValue === undefined) return "own";
  if (ownValue === undefined) return "inherited";
  return sameJson(deepMerge(parentValue, ownValue), parentValue) ? "inherited" : "override";
}

// ---------------------------------------------------------------------------
// Record sections: keyed tables a child can add to, override, or inherit
// ---------------------------------------------------------------------------

export type RecordSection = "fields" | "counters" | "styles" | "blocks" | "refs" | "palette";

export function recordOf(spec: TemplateSpec | null, section: RecordSection): Record<string, unknown> {
  if (!spec) return {};
  if (section === "palette") return (spec.authoring?.palette ?? {}) as Record<string, unknown>;
  return (spec[section] ?? {}) as Record<string, unknown>;
}

export interface RecordItem<T> {
  key: string;
  /** The effective value; null for a palette entry the child removed. */
  value: T | null;
  origin: Origin;
  /** A palette entry inherited from the parent and removed here. */
  removed: boolean;
}

export function recordItems<T>(own: TemplateSpec, parentFlat: TemplateSpec | null, section: RecordSection): RecordItem<T>[] {
  const mine = recordOf(own, section);
  const parent = recordOf(parentFlat, section);
  const flat = recordOf(effectiveSpec(own, parentFlat), section);
  return Object.keys(flat).map((key) => ({
    key,
    value: (flat[key] ?? null) as T | null,
    origin: originOf(mine[key], parent[key]),
    removed: flat[key] === null,
  }));
}

/** Set (or, with `undefined`, drop) one entry of this version's own record.
 * Writing the whole effective value keeps the result independent of how
 * the parent's value merges. */
export function setRecordItem(own: TemplateSpec, section: RecordSection, key: string, value: unknown): TemplateSpec {
  const next = { ...recordOf(own, section) };
  if (value === undefined) delete next[key];
  else next[key] = value;
  if (section === "palette") return { ...own, authoring: { ...own.authoring, palette: next as Record<string, PaletteEntry | null> } };
  return { ...own, [section]: next };
}

/** Rename an entry in place, keeping its position. */
export function renameRecordItem(own: TemplateSpec, section: RecordSection, from: string, to: string): TemplateSpec {
  const current = recordOf(own, section);
  const next = Object.fromEntries(Object.entries(current).map(([k, v]) => [k === from ? to : k, v]));
  if (section === "palette") return { ...own, authoring: { ...own.authoring, palette: next as Record<string, PaletteEntry | null> } };
  return { ...own, [section]: next };
}

/** A key not yet used in `taken`: `base`, `base2`, `base3`, … */
export function freshKey(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}${i}`)) return `${base}${i}`;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export interface Issue {
  severity: "error" | "warning";
  message: string;
  section?: SectionId;
  /** "schema": the spec's shape; "publish": publish rules; "preview": the
   * sample document's resolve diagnostics. */
  source: "schema" | "publish" | "preview";
  /** Schema issues: where in the spec. */
  path?: (string | number)[];
}

const PATH_SECTIONS: Record<string, SectionId> = {
  page: "page",
  regions: "regions",
  fields: "fields",
  styles: "styles",
  counters: "counters",
  blocks: "blocks",
  refs: "refs",
  generated: "generated",
  authoring: "palette",
  skeleton: "skeleton",
  watermark: "page",
  extends: "settings",
  onUnknownBlock: "settings",
  specVersion: "settings",
};

/** The studio section a publish-validation message is about. */
export function sectionOfMessage(message: string): SectionId | undefined {
  const rules: [RegExp, SectionId][] = [
    [/^(regions\.|Region |A template (must|needs))/, "regions"],
    [/^blocks[.:]/, "blocks"],
    [/^refs[.:]/, "refs"],
    [/^Generated section/, "generated"],
    [/^authoring\.palette/, "palette"],
    [/^skeleton/, "skeleton"],
    [/^watermark/, "page"],
    [/^(Style |Cycle detected in style)/, "styles"],
    [/^(Counter |Cycle detected in counter)/, "counters"],
    [/^Label run/, "blocks"],
    [/^pageNumber runs/, "blocks"],
  ];
  return rules.find(([re]) => re.test(message))?.[1];
}

/** Everything that would stop the effective spec from publishing. */
export function specIssues(flat: TemplateSpec): Issue[] {
  const issues: Issue[] = [];
  const parsed = TemplateSpecSchema.safeParse(flat);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const path = issue.path.map(String);
      issues.push({
        severity: "error",
        source: "schema",
        section: PATH_SECTIONS[path[0] ?? ""],
        message: `${path.join(".") || "spec"}: ${issue.message}`,
        path: issue.path as (string | number)[],
      });
    }
  }
  try {
    for (const message of validateTemplateForPublish(flat).errors)
      issues.push({ severity: "error", source: "publish", section: sectionOfMessage(message), message });
  } catch (e) {
    issues.push({ severity: "error", source: "publish", message: `Validation failed: ${(e as Error).message}` });
  }
  return issues;
}

/** Issues about one item of a section (a region id, a style name, …),
 * matched by how validation messages name things. */
export function issuesFor(issues: Issue[], section: SectionId, key: string): Issue[] {
  const path = section === "palette" ? `authoring.palette.${key}` : `${section}.${key}`;
  return issues.filter(
    (i) =>
      i.section === section &&
      (i.message.includes(`"${key}"`) || i.message.startsWith(`${path}.`) || i.message.startsWith(`${path}:`) || i.message.startsWith(`${path} `) || i.message === path)
  );
}

export function issueCounts(issues: Issue[]): Partial<Record<SectionId, number>> {
  const out: Partial<Record<SectionId, number>> = {};
  for (const i of issues) if (i.section) out[i.section] = (out[i.section] ?? 0) + 1;
  return out;
}

// ---------------------------------------------------------------------------
// Styles and sample values
// ---------------------------------------------------------------------------

/** A style with its `inherit` chain applied (cycles stop the walk). */
export function resolveStyle(styles: Record<string, StyleSpec>, name: string): ResolvedStyle {
  const chain: StyleSpec[] = [];
  const seen = new Set<string>();
  for (let at: string | undefined = name; at && styles[at] && !seen.has(at); at = styles[at].inherit) {
    seen.add(at);
    chain.unshift(styles[at]);
  }
  const merged: StyleSpec = Object.assign({}, ...chain);
  delete merged.inherit;
  return merged;
}

/** Field values for the preview's sample document: the sample's own
 * values where the template declares the field and the type fits, and a
 * visible placeholder for every other required field. */
export function sampleFieldValues(fields: Record<string, FieldSpec>, sample: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(fields)) {
    if ("computed" in field) continue;
    const value = sample[key];
    const fits =
      value !== undefined &&
      (field.type === "number" ? typeof value === "number" : field.type === "date" ? typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) : typeof value === "string");
    if (fits) out[key] = value;
    else if (field.default !== undefined) out[key] = field.default;
    else if (field.type === "date") out[key] = "2026-01-01";
    else if (field.type === "number") out[key] = 1;
    else if (field.type !== "asset") out[key] = `‹${field.label}›`;
  }
  return out;
}

/** A URL-safe slug from a template name. */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

/** A child spec that extends `parent`: inherits every keyed table, and
 * copies the arrays a child must restate (they replace on extend). */
export function childSpec(parent: { id: string; version: number }, parentFlat: TemplateSpec): TemplateSpec {
  return {
    specVersion: 1,
    extends: parent,
    page: parentFlat.page,
    regions: parentFlat.regions,
    fields: {},
    counters: {},
    styles: {},
    blocks: {},
    refs: {},
    generated: parentFlat.generated,
    ...(parentFlat.skeleton ? { skeleton: parentFlat.skeleton } : {}),
    onUnknownBlock: parentFlat.onUnknownBlock,
  };
}

const escapeSegment = (s: string | number) => `/${String(s).replace(/~/g, "~0").replace(/\//g, "~1")}`;
const toPointer = (...segments: (string | number)[]) => segments.map(escapeSegment).join("");

/** Where in the spec an issue is, as a JSON Pointer, when that can be told
 * from its path (schema issues) or its message (publish issues). */
export function issuePointer(issue: Issue, spec: TemplateSpec): string | null {
  if (issue.path) return toPointer(...issue.path);
  const m = issue.message;
  let r: RegExpExecArray | null;
  const regionIndex = (id: string) => spec.regions.findIndex((x) => x.id === id);
  if ((r = /^regions\.([A-Za-z0-9_-]+)((?:\.[A-Za-z]+|\[\d+\])*)/.exec(m))) {
    const i = regionIndex(r[1]);
    if (i < 0) return toPointer("regions");
    const rest = [...r[2].matchAll(/\.([A-Za-z]+)|\[(\d+)\]/g)].map((x) => x[1] ?? x[2]);
    return toPointer("regions", i, ...rest);
  }
  if ((r = /^Region id "([^"]+)"/.exec(m))) return toPointer("regions", Math.max(0, regionIndex(r[1])));
  if ((r = /^Style "([^"]+)"/.exec(m))) return toPointer("styles", r[1]);
  if ((r = /^Counter "([^"]+)"/.exec(m))) return toPointer("counters", r[1]);
  if ((r = /^Generated section "([^"]+)"/.exec(m))) {
    const i = spec.generated.findIndex((g) => g.id === r![1]);
    return i < 0 ? toPointer("generated") : toPointer("generated", i);
  }
  if ((r = /^authoring\.palette\.([^.\s:]+)/.exec(m))) return toPointer("authoring", "palette", r[1]);
  if ((r = /^skeleton\[(\d+)\]/.exec(m))) return toPointer("skeleton", Number(r[1]));
  for (const table of ["blocks", "refs"] as const) {
    const keys = Object.keys(spec[table] ?? {}).sort((a, b) => b.length - a.length);
    const key = keys.find((k) => m.startsWith(`${table}.${k}.`) || m.startsWith(`${table}.${k}:`) || (m.startsWith(`${table}:`) && m.includes(`"${k}"`)));
    if (key) return toPointer(table, key);
  }
  return null;
}
