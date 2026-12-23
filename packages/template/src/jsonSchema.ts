import { zodToJsonSchema } from "zod-to-json-schema";

import { TemplateSpecSchema } from "./types";

/** A JSON Schema object (draft 7), loosely typed. */
export type JsonSchema = { [key: string]: unknown };

/** Names declared by a (flattened) spec, offered where the spec refers to
 * them. Without names, references are plain strings. */
export interface SpecNames {
  styles: string[];
  counters: string[];
  fields: string[];
  regions: string[];
  palette: string[];
  macros: string[];
}

/** Hover help, by `<parent>.<property>` or by property name, in that order. */
const DESCRIPTIONS: Record<string, string> = {
  "page.size": "A4 or Letter.",
  "regions.id": "The region's id. Content stores blocks under it.",
  "regions.label": "The region's name in the editor.",
  "regions.border": "A page border: { width (pt), color?, style?, inset? (distance from the page edge) }.",
  "regions.watermark": "This region's watermark. null: none here, even if the document has one. Leave out to use the document's.",
  watermark: "A watermark on every page: { items: [...] }. Items are painted in order, so a later one sits on top (text over a logo).",
  "watermark.items": 'Text ({ text, style? }) or an image ({ image: { assetId, width? } }), each with position?, offset?, rotate?, opacity?, layer?.',
  "items.text": "Text stamped on the page, e.g. DRAFT or CONFIDENTIAL.",
  "items.style": "The text's style: font, size, colour, weight.",
  "items.image": "An uploaded image: { assetId, width? }. width is a percentage of the page width (default 50).",
  "items.position": "Where on the text area: center (default), top, bottom, left, right, or a corner (top-left …).",
  "items.offset": "A nudge from the position, pt: { x (right), y (down) }.",
  "items.opacity": "0 (invisible) to 1 (solid). Default 0.15.",
  "items.rotate": "Degrees, clockwise. -45 runs bottom-left to top-right.",
  "items.layer": '"behind" the text (default) or "front", over it.',
  "fields.label": "What authors see in the fields card.",
  "fields.type": "string, richText, number, date (YYYY-MM-DD) or asset.",
  "fields.format": 'Date display, e.g. "D MMMM YYYY".',
  "palette.label": "Shown in the editor's insert menu.",
  "palette.base": "The block type this entry inserts.",
  "generated.id": "A unique id, e.g. gen_toc.",
  "generated.title": "The page's heading.",
  "border.width": "Line width, pt.",
  "borderTop.width": "Line width, pt.",
  "borderBottom.width": "Line width, pt.",
  "styles.width": "Width as a percentage of the text width.",
  "skeleton.title": "A fixed title the author can't change.",
  "skeleton.region": "A content region id.",
  "skeleton.palette": "The palette entry the block is built from.",
  specVersion: "The TemplateSpec format version. Always 1.",
  extends: "The published template this one inherits from: { id: <slug>, version }. Keyed tables merge; lists replace.",
  page: "Paper size, margins (pt) and facing pages.",
  facing: "Mirror the inner/outer margins on left- and right-hand pages.",
  margins: "Page margins in points (72 pt = 1 inch).",
  regions: "The document's page sequence, in order: cover, prelims, main, end … A child's list replaces its parent's.",
  kind: '"content": authors write blocks here. "template": fixed lines only.',
  role: "front, body or back: content moves between templates by role.",
  lines: "Template-owned content, top to bottom: a row of runs, a fieldTable, or an image.",
  "lines.image": "An uploaded image in the flow (a logo): { assetId, width? }. width is a percentage of the text width (default 30); the line's style aligns and spaces it.",
  runs: "Text pieces: { lit }, { field }, { counter }, { pageNumber: true }, each with an optional style.",
  lit: "Literal text, printed as typed (spaces kept).",
  field: 'A field\'s value: a declared field, or "self.<name>" for the block or entry being labelled.',
  counter: "A counter's current value, in its numeral style.",
  pageNumber: "The page number (headers, footers, and refs.*.page only).",
  fieldTable: "A table of field labels and values, one row per field.",
  topLevel: "Block types allowed at the region's top level (default: all).",
  levels: 'What a section is at each nesting level, from level 1: section palette keys (e.g. ["chapter"]). Deeper levels are plain sections.',
  pageNumbering: "null: unnumbered. Otherwise { numeral, start: <n> | \"continue\", authorOverride? }.",
  numeral: "decimal (1), lowerRoman (i), upperRoman (I), lowerAlpha (a), upperAlpha (A).",
  start: 'The first page number, or "continue" from the last numbered region.',
  authorOverride: "Whether authors may change the first page number per document (default true).",
  header: "Running header: left/center/right runs, the same on every page of the region.",
  footer: "Running footer: left/center/right runs, the same on every page of the region.",
  border: "A ruled line: { width (pt), color?, style? }. On regions, inset is the distance from the page edge.",
  startOnPage: '"next": a new page. "recto": the next right-hand page.',
  fields: "Values authors fill in once per document, or computed from the content.",
  required: "Missing required fields are errors in the document.",
  computed: "An expression: count, wordCount, concat, max/min, formatDate.",
  styles: "Named styles. Unset properties come from `inherit`.",
  inherit: "The style this one builds on.",
  font: '"Source Serif 4", "Source Sans 3" or "Source Code Pro".',
  size: "Font size, pt.",
  leading: "Line height, as a multiple of the font size.",
  color: "A CSS colour, e.g. #e00000.",
  align: "left, center, right or justify.",
  spaceBefore: "Space above, pt.",
  spaceAfter: "Space below, pt.",
  indentFirstLine: "First-line indent, pt.",
  indentLeft: "Left indent, pt.",
  keepWithNext: "Don't break the page between this and the next block.",
  keepTogether: "Don't break the page inside this block.",
  background: "A tinted band behind the block (CSS colour).",
  padding: "Inner spacing, pt: a number, or { top, right, bottom, left }.",
  width: "Width as a percentage of the text width (styles), or line width in pt (rules).",
  counters: "Numbering sequences: chapters, sections, figures, tables.",
  incrementOn: "Which blocks advance the counter: { types, depth, region, role, where }.",
  resetBy: "Restart when this counter advances (null: never).",
  startAt: "The first displayed value.",
  blocks: "How blocks look, keyed type[#variant][@region][.depth]; matching rules merge, general to specific.",
  frameStyle: "Figures and tables: the style of the box around the image or grid.",
  label: "Template-generated text around the block (e.g. “Figure 2.1:”). Never editable by authors.",
  labelPlacement: "before, after, above or below the block's text.",
  numbering: "{ counter }: the block is numbered when this counter advances on it.",
  tocDepth: "Depth in the table of contents; null leaves it out.",
  refs: "Cross-reference formats (full, numberOnly, page), keyed like block rules.",
  generated: "Generated pages (contents, lists of figures/tables, abbreviations), placed after their region's content.",
  macro: "What the page collects: toc, listOfFigures, listOfTables, abbreviations.",
  place: "{ region, order }: after that region's content, by ascending order.",
  entries: 'How entries look, by depth ("1", "2", …).',
  leader: '"dots" draws a dot leader to the page number.',
  showPage: "Show the entry's page number.",
  unnumbered: "Used instead of runs for targets that weren't numbered.",
  authoring: "What the editor offers authors: the insert palette.",
  palette: "Insertable blocks by key; null removes an inherited entry.",
  skeleton: "Locked blocks provisioned in every document: authors can't delete, retype or retitle them.",
  slot: "A stable name, stored on the block as attrs.slot.",
  onUnknownBlock: "What happens to a block type the template doesn't know.",
};

type RefKind = "style" | "counter" | "field" | "region" | "macro" | "palette";

/** Which names a string-valued property refers to. */
const REFS: Record<string, RefKind> = {
  style: "style",
  frameStyle: "style",
  labelStyle: "style",
  valueStyle: "style",
  inherit: "style",
  counter: "counter",
  resetBy: "counter",
  field: "field",
  region: "region",
  macro: "macro",
  palette: "palette",
  levels: "palette",
};

function isObject(v: unknown): v is JsonSchema {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function enumFor(kind: RefKind, names: SpecNames): JsonSchema {
  const values = { style: names.styles, counter: names.counters, field: names.fields, region: names.regions, macro: names.macros, palette: names.palette }[kind];
  // Fields may also be "self.*" (the labelled block or entry).
  if (kind === "field") return { anyOf: [{ type: "string", enum: values }, { type: "string", pattern: "^self\\.[A-Za-z]+$" }] };
  return { type: "string", enum: values };
}

/** `parent` is the nearest enclosing property name (arrays, unions and
 * keyed tables don't count), so `regions[].label` looks up "regions.label". */
function annotate(node: unknown, names: SpecNames | undefined, parent: string): void {
  if (Array.isArray(node)) return node.forEach((n) => annotate(n, names, parent));
  if (!isObject(node)) return;
  if (isObject(node.properties)) {
    for (const [prop, schema] of Object.entries(node.properties)) {
      if (!isObject(schema)) continue;
      const description = DESCRIPTIONS[`${parent}.${prop}`] ?? DESCRIPTIONS[prop];
      if (description && !schema.description) schema.description = description;
      const ref = REFS[prop];
      const values = ref && names ? enumFor(ref, names) : null;
      if (values && hasValues(values)) {
        if (schema.type === "string" && !schema.enum) Object.assign(schema, values);
        else if (schema.type === "array" && isObject(schema.items) && schema.items.type === "string") Object.assign(schema.items, values);
        else if (Array.isArray(schema.type) && schema.type.includes("null")) {
          // resetBy: a counter or null.
          const desc = schema.description;
          for (const k of Object.keys(schema)) delete schema[k];
          Object.assign(schema, { anyOf: [values, { type: "null" }], ...(desc ? { description: desc } : {}) });
        }
      }
      annotate(schema, names, prop);
    }
  }
  for (const k of ["items", "additionalProperties", "anyOf", "oneOf", "allOf"]) if (k in node) annotate(node[k], names, parent);
  if (isObject(node.definitions)) for (const d of Object.values(node.definitions)) annotate(d, names, "");
}

function hasValues(schema: JsonSchema): boolean {
  if (Array.isArray(schema.enum)) return schema.enum.length > 0;
  return Array.isArray(schema.anyOf);
}

/**
 * The TemplateSpec as JSON Schema, for editors: completion, hover help and
 * shape checks. With `names`, references (styles, counters, fields,
 * regions, macros, palette entries) complete to, and are checked against,
 * what the spec declares. Publish validation still has the last word.
 */
export function templateJsonSchema(names?: SpecNames): JsonSchema {
  const schema = structuredClone(baseSchema());
  annotate(schema, names, "");
  return schema;
}

let base: JsonSchema | null = null;
function baseSchema(): JsonSchema {
  if (base) return base;
  // Inlined (editors resolve $refs unevenly). Nested computed expressions
  // recurse, so their inner levels are unchecked; the converter warns about
  // that each time, which isn't news.
  const warn = console.warn;
  console.warn = () => {};
  try {
    base = zodToJsonSchema(TemplateSpecSchema as never, { target: "jsonSchema7", $refStrategy: "none" }) as JsonSchema;
  } finally {
    console.warn = warn;
  }
  delete base.$schema;
  return base;
}
