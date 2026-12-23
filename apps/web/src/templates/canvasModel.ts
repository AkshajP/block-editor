import {
  type FieldSpec,
  type GeneratedSpec,
  type LabelRun,
  type RegionSpec,
  ruleKeys,
  type RunningSlotsSpec,
  type StyleSpec,
  type TemplateLineSpec,
  type TemplateSpec,
  type WatermarkItem,
  type WatermarkPlacement,
  type WatermarkSpec,
} from "@block-editor/template";

import { freshKey, recordOf, resolveStyle, setRecordItem } from "./model";

// Pure helpers behind the canvas editor: what is selected, which style it
// uses, and edits that keep every styled thing on its own style. No React.

export type Band = "header" | "footer";
export type Side = "left" | "center" | "right";

/** A sample block the canvas shows in a content region, styled by its rule. */
export interface SampleBlock {
  type: "section" | "paragraph" | "figure" | "table" | "generated";
  depth: number;
  variant?: string;
}

export type CanvasSelection =
  | { kind: "region"; region: string }
  /** A template line; `part` picks a field table's label or value cells, `run` one run. */
  | { kind: "line"; region: string; index: number; part?: "label" | "value"; run?: number }
  | { kind: "band"; region: string; band: Band; side: Side; run?: number }
  | ({ kind: "block"; region: string } & SampleBlock)
  | { kind: "entry"; gen: string; depth: string }
  /** A watermark item; `region` is the section whose page it was picked on. */
  | { kind: "watermark"; scope: WatermarkScope; index: number; region?: string };

/** Where a selection's style is named in the spec. */
export type StyleRef =
  | { kind: "line"; region: string; index: number; part?: "label" | "value" }
  | { kind: "run"; at: RunsAt; run: number }
  | { kind: "band"; region: string; band: Band }
  | { kind: "rule"; key: string }
  | { kind: "entry"; gen: string; depth: string }
  | { kind: "watermark"; scope: WatermarkScope; index: number };

export type RunsAt = { kind: "line"; region: string; index: number } | { kind: "band"; region: string; band: Band; side: Side };

export const camel = (...parts: string[]): string =>
  parts
    .flatMap((p) => p.split(/[^A-Za-z0-9]+/))
    .filter(Boolean)
    .map((w, i) => (i === 0 ? w[0].toLowerCase() + w.slice(1) : w[0].toUpperCase() + w.slice(1)))
    .join("");

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export function regionOf(spec: TemplateSpec, id: string): RegionSpec | undefined {
  return spec.regions.find((r) => r.id === id);
}

export function runsAt(spec: TemplateSpec, at: RunsAt): LabelRun[] | undefined {
  const region = regionOf(spec, at.region);
  if (!region) return undefined;
  if (at.kind === "band") return region[at.band]?.[at.side];
  const line = region.lines?.[at.index];
  return line && "runs" in line ? line.runs : undefined;
}

/** The rule key a sample block's style is edited through: the most specific
 * matching rule that sets a style, else the type's own key. */
export function ruleKeyFor(spec: TemplateSpec, region: string, b: SampleBlock): string {
  const keys = ruleKeys(b.type, b.depth, b.variant, region);
  for (const k of [...keys].reverse()) if (spec.blocks[k]?.style !== undefined) return k;
  if (b.type === "section" && b.depth > 1) return `section.${b.depth}`;
  return b.variant ? `${b.type}#${b.variant}` : b.type;
}

export function styleRefOf(spec: TemplateSpec, sel: CanvasSelection): StyleRef | null {
  switch (sel.kind) {
    case "region":
      return null;
    case "line":
      if (sel.run !== undefined) return { kind: "run", at: { kind: "line", region: sel.region, index: sel.index }, run: sel.run };
      return { kind: "line", region: sel.region, index: sel.index, part: sel.part };
    case "band":
      if (sel.run !== undefined) return { kind: "run", at: { kind: "band", region: sel.region, band: sel.band, side: sel.side }, run: sel.run };
      return { kind: "band", region: sel.region, band: sel.band };
    case "block":
      return { kind: "rule", key: ruleKeyFor(spec, sel.region, sel) };
    case "entry":
      return { kind: "entry", gen: sel.gen, depth: sel.depth };
    case "watermark": {
      const item = watermarkItemsAt(spec, sel.scope)[sel.index];
      return item && "text" in item ? { kind: "watermark", scope: sel.scope, index: sel.index } : null;
    }
  }
}

export function styleNameAt(spec: TemplateSpec, ref: StyleRef): string | undefined {
  switch (ref.kind) {
    case "line": {
      const line = regionOf(spec, ref.region)?.lines?.[ref.index];
      if (!line) return undefined;
      if (ref.part && "fieldTable" in line) return ref.part === "label" ? line.fieldTable.labelStyle : line.fieldTable.valueStyle;
      return line.style;
    }
    case "run":
      return runsAt(spec, ref.at)?.[ref.run]?.style;
    case "band":
      return regionOf(spec, ref.region)?.[ref.band]?.style ?? undefined;
    case "rule":
      return spec.blocks[ref.key]?.style;
    case "entry":
      return spec.generated.find((g) => g.id === ref.gen)?.entries[ref.depth]?.style;
    case "watermark": {
      const item = watermarkItemsAt(spec, ref.scope)[ref.index];
      return item && "text" in item ? item.style : undefined;
    }
  }
}

/** Run styles are relative to their line's; every other style is whole. */
export const isRelative = (ref: StyleRef) => ref.kind === "run";

/** How many places name a style: styled things, plus styles inheriting it. */
export function styleUses(spec: TemplateSpec, name: string): number {
  let n = 0;
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      if ((k === "style" || k === "frameStyle" || k === "labelStyle" || k === "valueStyle" || k === "inherit") && x === name) n++;
      else walk(x);
    }
  };
  walk({ ...spec, styles: undefined });
  walk(spec.styles);
  return n;
}

/** The style a selection shows with: its own, over its line's for a run. */
export function effectiveStyleOf(spec: TemplateSpec, sel: CanvasSelection): StyleSpec {
  const ref = styleRefOf(spec, sel);
  if (!ref) return {};
  const own = (name: string | undefined) => (name ? resolveStyle(spec.styles, name) : {});
  if (ref.kind === "run") {
    const container: StyleRef = ref.at.kind === "line" ? { kind: "line", region: ref.at.region, index: ref.at.index } : { kind: "band", region: ref.at.region, band: ref.at.band };
    return { ...own(styleNameAt(spec, container)), ...own(styleNameAt(spec, ref)) };
  }
  return own(styleNameAt(spec, ref));
}

// ---------------------------------------------------------------------------
// Writing. Lists (regions, generated) replace the parent's, so they're
// written whole from the effective spec; keyed tables write one entry.
// ---------------------------------------------------------------------------

export function setRegions(own: TemplateSpec, flat: TemplateSpec, fn: (rs: RegionSpec[]) => RegionSpec[]): TemplateSpec {
  return { ...own, regions: fn(flat.regions) };
}

export function updateRegion(own: TemplateSpec, flat: TemplateSpec, id: string, fn: (r: RegionSpec) => RegionSpec): TemplateSpec {
  return setRegions(own, flat, (rs) => rs.map((r) => (r.id === id ? fn(r) : r)));
}

export function setLines(own: TemplateSpec, flat: TemplateSpec, region: string, fn: (lines: TemplateLineSpec[]) => TemplateLineSpec[]): TemplateSpec {
  return updateRegion(own, flat, region, (r) => {
    const lines = fn(r.lines ?? []);
    const next: RegionSpec = { ...r, lines };
    if (!lines.length) delete next.lines;
    return next;
  });
}

export function setGenerated(own: TemplateSpec, flat: TemplateSpec, fn: (g: GeneratedSpec[]) => GeneratedSpec[]): TemplateSpec {
  return { ...own, generated: fn(flat.generated) };
}

export function setRunsAt(own: TemplateSpec, flat: TemplateSpec, at: RunsAt, runs: LabelRun[]): TemplateSpec {
  if (at.kind === "line") return setLines(own, flat, at.region, (ls) => ls.map((l, i) => (i === at.index && "runs" in l ? { ...l, runs } : l)));
  return updateRegion(own, flat, at.region, (r) => {
    const band: RunningSlotsSpec = { ...(r[at.band] ?? {}) };
    if (runs.length) band[at.side] = runs;
    else delete band[at.side];
    return { ...r, [at.band]: band };
  });
}

function setStyleName(own: TemplateSpec, flat: TemplateSpec, ref: StyleRef, name: string): TemplateSpec {
  switch (ref.kind) {
    case "line":
      return setLines(own, flat, ref.region, (ls) =>
        ls.map((l, i) => {
          if (i !== ref.index) return l;
          if (ref.part && "fieldTable" in l) return { ...l, fieldTable: { ...l.fieldTable, [ref.part === "label" ? "labelStyle" : "valueStyle"]: name } };
          return { ...l, style: name };
        })
      );
    case "run": {
      const runs = runsAt(flat, ref.at) ?? [];
      return setRunsAt(own, flat, ref.at, runs.map((r, i) => (i === ref.run ? { ...r, style: name } : r)));
    }
    case "band":
      return updateRegion(own, flat, ref.region, (r) => ({ ...r, [ref.band]: { ...(r[ref.band] ?? {}), style: name } }));
    case "rule":
      return setRecordItem(own, "blocks", ref.key, { ...(flat.blocks[ref.key] ?? {}), style: name });
    case "entry":
      return setGenerated(own, flat, (gs) => gs.map((g) => (g.id === ref.gen ? { ...g, entries: { ...g.entries, [ref.depth]: { ...g.entries[ref.depth], style: name } } } : g)));
    case "watermark":
      return setItems(own, flat, ref.scope, watermarkItemsAt(flat, ref.scope).map((it, i) => (i === ref.index && "text" in it ? { ...it, style: name } : it)));
  }
}

/** A readable, unused style name for what's styled. */
export function autoStyleName(spec: TemplateSpec, ref: StyleRef): string {
  let base: string;
  switch (ref.kind) {
    case "line": {
      const line = regionOf(spec, ref.region)?.lines?.[ref.index];
      if (line && "fieldTable" in line) base = camel(ref.region, "table", ref.part ?? "");
      else if (line && "image" in line) base = camel(ref.region, "image");
      else {
        const field = line && "runs" in line ? line.runs.find((r): r is Extract<LabelRun, { field: string }> => "field" in r) : undefined;
        base = camel(ref.region, field ? field.field : "text");
      }
      break;
    }
    case "run": {
      const run = runsAt(spec, ref.at)?.[ref.run];
      base = camel(ref.at.region, ref.at.kind === "band" ? ref.at.band : "", run && "field" in run ? run.field : run && "pageNumber" in run ? "pageNumber" : "run");
      break;
    }
    case "band":
      base = camel(ref.region, ref.band);
      break;
    case "rule": {
      const m = /^([A-Za-z]+)(?:#([A-Za-z0-9_-]+))?(?:@([A-Za-z0-9_-]+))?(?:\.(\d+))?$/.exec(ref.key);
      const [type, variant, region, depth] = m ? [m[1], m[2], m[3], m[4]] : [ref.key];
      const word = type === "section" ? "heading" : type === "figure" || type === "table" ? `${type}Caption` : type === "generated" ? "generatedTitle" : type;
      base = camel(region ?? "", variant ?? "", word, type === "section" ? (depth ?? "1") : "");
      break;
    }
    case "entry":
      base = camel(ref.gen, "entry", ref.depth);
      break;
    case "watermark":
      base = camel(ref.scope === "document" ? "" : ref.scope, "watermark");
      break;
  }
  return freshKey(base || "style", Object.keys(spec.styles));
}

/** The style everything new starts from. */
export const baseStyleOf = (spec: TemplateSpec) => (spec.styles.base ? "base" : undefined);

function cleanStyle(s: StyleSpec): StyleSpec {
  return Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) as StyleSpec;
}

/**
 * Apply formatting to what's selected. A style only it uses is edited in
 * place; otherwise (none yet, or shared) it gets a new, auto-named style
 * based on the old one, so nothing else changes.
 */
export function applyStyle(own: TemplateSpec, flat: TemplateSpec, sel: CanvasSelection, patch: Partial<StyleSpec>): TemplateSpec {
  const ref = styleRefOf(flat, sel);
  if (!ref) return own;
  const current = styleNameAt(flat, ref);
  if (current && flat.styles[current] && styleUses(flat, current) === 1)
    return setRecordItem(own, "styles", current, cleanStyle({ ...flat.styles[current], ...patch }));
  const name = autoStyleName(flat, ref);
  const inherit = current && flat.styles[current] ? current : isRelative(ref) ? undefined : baseStyleOf(flat);
  const next = setRecordItem(own, "styles", name, cleanStyle({ ...(inherit ? { inherit } : {}), ...patch }));
  return setStyleName(next, { ...flat, styles: { ...flat.styles, [name]: {} } }, ref, name);
}

/** Drop styles this version added that nothing names any more. */
export function pruneStyles(own: TemplateSpec, parentFlat: TemplateSpec | null, flat: TemplateSpec, candidates: (string | undefined)[]): TemplateSpec {
  let next = own;
  for (const name of candidates) {
    if (!name || parentFlat?.styles[name] !== undefined || !recordOf(own, "styles")[name]) continue;
    if (styleUses(flat, name) === 0) next = setRecordItem(next, "styles", name, undefined);
  }
  return next;
}

/** Every style named by a line (or its runs). */
export function stylesOfLine(line: TemplateLineSpec | undefined): (string | undefined)[] {
  if (!line) return [];
  if ("fieldTable" in line) return [line.style, line.fieldTable.labelStyle, line.fieldTable.valueStyle];
  if ("image" in line) return [line.style];
  return [line.style, ...line.runs.map((r) => r.style)];
}

/** What the canvas shows for a JSON Pointer into the spec (a preview pick, an issue). */
export function canvasSelectionOf(pointer: string, spec: TemplateSpec): CanvasSelection | null {
  const [head, a, b, c] = pointer
    .split("/")
    .slice(1)
    .map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
  if (head === "regions") {
    const region = spec.regions[Number(a)];
    if (!region) return null;
    if (b === "lines" && region.lines?.[Number(c)]) return { kind: "line", region: region.id, index: Number(c) };
    if ((b === "header" || b === "footer") && region[b]) return { kind: "band", region: region.id, band: b, side: "center" };
    return { kind: "region", region: region.id };
  }
  if (head === "generated") {
    const g = spec.generated[Number(a)];
    if (!g) return null;
    if (b === "entries" && c && g.entries[c]) return { kind: "entry", gen: g.id, depth: c };
    return { kind: "block", region: g.place.region, type: "generated", depth: 0, variant: g.id };
  }
  if (head === "blocks" && a) {
    const m = /^([A-Za-z]+)(?:#([A-Za-z0-9_-]+))?(?:@([A-Za-z0-9_-]+))?(?:\.(\d+))?$/.exec(a);
    if (!m) return null;
    const [, type, variant, at, depth] = m;
    const region = at ?? spec.regions.find((r) => r.kind === "content")?.id;
    if (!region) return null;
    if (type === "section") return { kind: "block", region, type, depth: Number(depth ?? 1) };
    if (type === "paragraph" || type === "figure") return { kind: "block", region, type, depth: 1 };
    if (type === "generated") {
      const g = spec.generated.find((x) => x.id === variant) ?? spec.generated.find((x) => !at || x.place.region === at);
      return g ? { kind: "block", region: g.place.region, type, depth: 0, variant: g.id } : null;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Watermarks
// ---------------------------------------------------------------------------

/** "document" (every page) or a region id. */
export type WatermarkScope = "document" | string;

export function watermarkAt(spec: TemplateSpec, scope: WatermarkScope): WatermarkSpec | null | undefined {
  return scope === "document" ? spec.watermark : regionOf(spec, scope)?.watermark;
}

/** Set a watermark as is (`null`: none; `undefined`: a region uses the document's). */
export function setWatermark(own: TemplateSpec, flat: TemplateSpec, scope: WatermarkScope, mark: WatermarkSpec | null | undefined): TemplateSpec {
  if (scope === "document") {
    const out = { ...own };
    if (mark === undefined) delete out.watermark;
    else out.watermark = mark;
    return out;
  }
  return updateRegion(own, flat, scope, (r) => {
    const out: RegionSpec = { ...r };
    if (mark === undefined) delete out.watermark;
    else out.watermark = mark;
    return out;
  });
}

/** The effective spec after an edit to `own`, for the next step of a compound edit. */
function after(flat: TemplateSpec, spec: TemplateSpec): TemplateSpec {
  return { ...flat, regions: spec.regions ?? flat.regions, watermark: "watermark" in spec ? spec.watermark : flat.watermark, styles: { ...flat.styles, ...spec.styles } };
}

export function watermarkItemsAt(spec: TemplateSpec, scope: WatermarkScope): WatermarkItem[] {
  return watermarkAt(spec, scope)?.items ?? [];
}

function setItems(own: TemplateSpec, flat: TemplateSpec, scope: WatermarkScope, items: WatermarkItem[]): TemplateSpec {
  // An emptied watermark goes: the document then has none, and a section
  // keeps having none rather than falling back to the document's.
  return setWatermark(own, flat, scope, items.length ? { items } : scope === "document" ? undefined : null);
}

/** Default looks for new text items, as styles of their own. */
export const WATERMARK_TEXT_STYLE: Partial<StyleSpec> = { size: 72, bold: true, color: "#888888" };

/**
 * Add an item on top of a scope's watermark (a section that had none or
 * used the document's gets its own). Text gets an automatically named style.
 */
export function addWatermarkItem(own: TemplateSpec, flat: TemplateSpec, scope: WatermarkScope, item: WatermarkItem, style: Partial<StyleSpec> = WATERMARK_TEXT_STYLE): { spec: TemplateSpec; index: number } {
  const items = [...watermarkItemsAt(flat, scope), item];
  let spec = setItems(own, flat, scope, items);
  const index = items.length - 1;
  if ("text" in item && !(item.style && flat.styles[item.style])) spec = applyStyle(spec, after(flat, spec), { kind: "watermark", scope, index }, style);
  return { spec, index };
}

export function updateWatermarkItem(own: TemplateSpec, flat: TemplateSpec, scope: WatermarkScope, index: number, patch: Partial<WatermarkPlacement> & { text?: string; image?: { assetId: string; width?: number } }): TemplateSpec {
  const items = watermarkItemsAt(flat, scope).map((it, i) => (i === index ? (Object.fromEntries(Object.entries({ ...it, ...patch }).filter(([, v]) => v !== undefined)) as unknown as WatermarkItem) : it));
  return setItems(own, flat, scope, items);
}

export function removeWatermarkItem(own: TemplateSpec, flat: TemplateSpec, scope: WatermarkScope, index: number): TemplateSpec {
  return setItems(own, flat, scope, watermarkItemsAt(flat, scope).filter((_, i) => i !== index));
}

/** Move an item up (later, on top) or down the paint order. */
export function moveWatermarkItem(own: TemplateSpec, flat: TemplateSpec, scope: WatermarkScope, index: number, delta: -1 | 1): TemplateSpec {
  const items = [...watermarkItemsAt(flat, scope)];
  const j = index + delta;
  if (j < 0 || j >= items.length) return own;
  [items[index], items[j]] = [items[j], items[index]];
  return setItems(own, flat, scope, items);
}

/** Give other sections the same watermark as `from` (theirs, not the document's). */
export function copyWatermark(own: TemplateSpec, flat: TemplateSpec, from: string, targets: string[]): TemplateSpec {
  const mark = regionOf(flat, from)?.watermark;
  if (!mark) return own;
  return setRegions(own, flat, (rs) => rs.map((r) => (targets.includes(r.id) && r.id !== from ? { ...r, watermark: mark } : r)));
}

// ---------------------------------------------------------------------------
// Inserting
// ---------------------------------------------------------------------------

/** A new field from a label: a camelCase key not yet taken. */
export function newField(spec: TemplateSpec, label: string, type: "string" | "date" | "number" | "richText"): { key: string; field: FieldSpec } {
  const key = freshKey(camel(label) || "field", Object.keys(spec.fields));
  const field: FieldSpec = { type, required: true, label: label.trim() || key };
  if (type === "date") field.format = "d MMMM yyyy";
  return { key, field };
}

/** Insert a line (with its own new style) after `after`, or at the end. */
export function insertLine(own: TemplateSpec, flat: TemplateSpec, region: string, line: TemplateLineSpec, after?: number, style: Partial<StyleSpec> = {}): { spec: TemplateSpec; index: number } {
  const lines = regionOf(flat, region)?.lines ?? [];
  const index = after === undefined ? lines.length : Math.min(after + 1, lines.length);
  let spec = setLines(own, flat, region, (ls) => [...ls.slice(0, index), line, ...ls.slice(index)]);
  const nextFlat = { ...flat, regions: spec.regions };
  const sel: CanvasSelection = { kind: "line", region, index };
  spec = applyStyle(spec, nextFlat, sel, style);
  return { spec, index };
}

/** An image line (a logo, a crest) with a style of its own that centres and spaces it. */
export function insertImageLine(own: TemplateSpec, flat: TemplateSpec, region: string, assetId: string, after?: number, width = 30): { spec: TemplateSpec; index: number } {
  return insertLine(own, flat, region, { image: { assetId, width } }, after, { align: "center", spaceBefore: 6, spaceAfter: 12 });
}

/** Change an image line's image or width. */
export function updateLineImage(own: TemplateSpec, flat: TemplateSpec, region: string, index: number, patch: { assetId?: string; width?: number }): TemplateSpec {
  return setLines(own, flat, region, (ls) => ls.map((l, i) => (i === index && "image" in l ? { ...l, image: { ...l.image, ...patch } } : l)));
}

/** A field table line, with a frame, label and value style of its own. */
export function insertFieldTable(own: TemplateSpec, flat: TemplateSpec, region: string, fields: string[], after?: number): { spec: TemplateSpec; index: number } {
  const res = insertLine(own, flat, region, { fieldTable: { fields } }, after, { width: 80, align: "center" });
  let spec = res.spec;
  const at = () => ({ ...flat, regions: spec.regions, styles: { ...flat.styles, ...spec.styles } });
  spec = applyStyle(spec, at(), { kind: "line", region, index: res.index, part: "label" }, { bold: true, padding: { top: 3, right: 6, bottom: 3, left: 6 } });
  spec = applyStyle(spec, at(), { kind: "line", region, index: res.index, part: "value" }, { padding: { top: 3, right: 6, bottom: 3, left: 6 } });
  return { spec, index: res.index };
}

export type NewRegionKind = "cover" | "front" | "body" | "back";

/** A new region ("section" in the canvas), after `after` or at the end. */
export function insertRegion(own: TemplateSpec, flat: TemplateSpec, kind: NewRegionKind, after?: string): { spec: TemplateSpec; id: string } {
  const taken = flat.regions.map((r) => r.id);
  const presets: Record<NewRegionKind, Omit<RegionSpec, "id">> = {
    cover: { label: "Cover page", kind: "template", role: "front", pageNumbering: null },
    front: { label: "Front matter", kind: "content", role: "front", pageNumbering: { numeral: "lowerRoman", start: 1 } },
    body: { label: "Main text", kind: "content", role: "body", pageNumbering: { numeral: "decimal", start: 1 } },
    back: { label: "Back matter", kind: "content", role: "back", pageNumbering: { numeral: "decimal", start: "continue" } },
  };
  const id = freshKey(kind === "cover" ? "cover" : kind === "body" ? "main" : kind, taken);
  const region: RegionSpec = { id, ...presets[kind] };
  let spec = setRegions(own, flat, (rs) => {
    const i = after ? rs.findIndex((r) => r.id === after) : -1;
    return i < 0 ? [...rs, region] : [...rs.slice(0, i + 1), region, ...rs.slice(i + 1)];
  });
  if (kind === "cover") {
    const title = Object.keys(flat.fields).find((f) => f === "title");
    const next = { ...flat, regions: spec.regions };
    spec = insertLine(spec, next, id, title ? { runs: [{ field: title }] } : { runs: [{ lit: "Title" }] }, undefined, { size: 24, bold: true, align: "center", spaceBefore: 120, spaceAfter: 24 }).spec;
  }
  return { spec, id };
}

export function removeRegion(own: TemplateSpec, flat: TemplateSpec, id: string): TemplateSpec {
  const fallback = flat.regions.find((r) => r.id !== id && r.kind === "content")?.id;
  let spec = setRegions(own, flat, (rs) => rs.filter((r) => r.id !== id));
  if (flat.generated.some((g) => g.place.region === id))
    spec = fallback ? setGenerated(spec, flat, (gs) => gs.map((g) => (g.place.region === id ? { ...g, place: { ...g.place, region: fallback } } : g))) : setGenerated(spec, flat, (gs) => gs.filter((g) => g.place.region !== id));
  if ((flat.skeleton ?? []).some((s) => s.region === id)) spec = { ...spec, skeleton: (flat.skeleton ?? []).filter((s) => s.region !== id) };
  return spec;
}

export function moveRegion(own: TemplateSpec, flat: TemplateSpec, id: string, delta: -1 | 1): TemplateSpec {
  return setRegions(own, flat, (rs) => {
    const i = rs.findIndex((r) => r.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= rs.length) return rs;
    const next = [...rs];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });
}

/** A generated page (contents, list of figures, …) at the end of a region. */
export function insertGenerated(own: TemplateSpec, flat: TemplateSpec, region: string, macro: { name: string; label: string; maxDepth: number; entryFields: readonly string[] }): { spec: TemplateSpec; id: string } {
  const id = freshKey(`gen_${camel(macro.name)}`, flat.generated.map((g) => g.id));
  const order = Math.max(0, ...flat.generated.filter((g) => g.place.region === region).map((g) => g.place.order)) + 10;
  const field = macro.entryFields.includes("title") ? "self.title" : `self.${macro.entryFields[0] ?? "title"}`;
  const entries: GeneratedSpec["entries"] = {};
  for (let d = 1; d <= Math.min(macro.maxDepth, 2); d++) entries[String(d)] = { runs: [{ field }], leader: "dots", showPage: true };
  let spec = setGenerated(own, flat, (gs) => [...gs, { id, macro: macro.name, title: macro.label, place: { region, order }, entries }]);
  for (const depth of Object.keys(entries)) {
    const next = { ...flat, generated: spec.generated, styles: { ...flat.styles, ...spec.styles } };
    spec = applyStyle(spec, next, { kind: "entry", gen: id, depth }, depth === "1" ? { spaceBefore: 6 } : { indentLeft: 18 * (Number(depth) - 1) });
  }
  return { spec, id };
}
