import { z } from "zod";
import {
  type BlockPredicate,
  BlockPredicateSchema,
  RegionIdSchema,
  type RegionRole,
  RegionRoleSchema,
  SlotSchema,
} from "@block-editor/doc-model";

export { type BlockPredicate, BlockPredicateSchema, type RegionRole, RegionRoleSchema };

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export interface PageSetup {
  size: "A4" | "Letter";
  margins: { top: number; bottom: number; inner: number; outer: number };
  facing: boolean;
}

export const PageSetupSchema: z.ZodType<PageSetup> = z.object({
  size: z.enum(["A4", "Letter"]),
  margins: z.object({
    top: z.number(),
    bottom: z.number(),
    inner: z.number(),
    outer: z.number(),
  }),
  facing: z.boolean(),
});

export type Numeral =
  | "decimal"
  | "lowerRoman"
  | "upperRoman"
  | "lowerAlpha"
  | "upperAlpha";

export const NumeralSchema = z.enum([
  "decimal",
  "lowerRoman",
  "upperRoman",
  "lowerAlpha",
  "upperAlpha",
]);

// ---------------------------------------------------------------------------
// Counters / Predicates
// ---------------------------------------------------------------------------

export interface CounterSpec {
  incrementOn: BlockPredicate;
  resetBy: string | null;
  startAt: number;
  numeral: Numeral;
}

export const CounterSpecSchema: z.ZodType<CounterSpec> = z.object({
  incrementOn: BlockPredicateSchema,
  resetBy: z.string().nullable(),
  startAt: z.number(),
  numeral: NumeralSchema,
});

// ---------------------------------------------------------------------------
// Label runs
// ---------------------------------------------------------------------------

/** `pageNumber` is a page number, filled in by layout (pass 2), in the
 * numeral of the page's region. In region headers and footers it is the
 * current page's number; in a `refs.*.page` format it is the ref target's
 * page. It is valid nowhere else. */
export type LabelRun =
  | { lit: string; style?: string }
  | { counter: string; style?: string }
  | { field: string; style?: string }
  | { pageNumber: true; style?: string };

export const LabelRunSchema: z.ZodType<LabelRun> = z.union([
  z.object({ lit: z.string(), style: z.string().optional() }),
  z.object({ counter: z.string(), style: z.string().optional() }),
  z.object({ field: z.string(), style: z.string().optional() }),
  z.object({ pageNumber: z.literal(true), style: z.string().optional() }),
]);

export interface LabelSpec {
  runs: LabelRun[];
  style?: string;
}

export const LabelSpecSchema: z.ZodType<LabelSpec> = z.object({
  runs: z.array(LabelRunSchema),
  style: z.string().optional(),
});

// ---------------------------------------------------------------------------
// Fields / Computed expressions
// ---------------------------------------------------------------------------

// NOTE: a `{ fn: "pageCount" }` variant is deferred (pass-2) and intentionally
// omitted for now.
export type ComputedExpr =
  | { fn: "count"; of: BlockPredicate }
  | { fn: "wordCount"; of: BlockPredicate }
  | { fn: "formatDate"; of: string; format: string }
  | { fn: "concat"; of: (string | ComputedExpr)[]; sep?: string }
  | { fn: "max" | "min"; of: ComputedExpr[] };

export const ComputedExprSchema: z.ZodType<ComputedExpr> = z.lazy(() =>
  z.union([
    z.object({ fn: z.literal("count"), of: BlockPredicateSchema }),
    z.object({ fn: z.literal("wordCount"), of: BlockPredicateSchema }),
    z.object({
      fn: z.literal("formatDate"),
      of: z.string(),
      format: z.string(),
    }),
    z.object({
      fn: z.literal("concat"),
      of: z.array(z.union([z.string(), ComputedExprSchema])),
      sep: z.string().optional(),
    }),
    z.object({
      fn: z.union([z.literal("max"), z.literal("min")]),
      of: z.array(ComputedExprSchema),
    }),
  ])
);

export type FieldSpec =
  | {
      type: "string" | "richText" | "number" | "date" | "asset";
      required: boolean;
      label: string;
      default?: unknown;
      format?: string;
    }
  | {
      type: "number" | "string";
      computed: ComputedExpr;
      label: string;
    };

export const FieldSpecSchema: z.ZodType<FieldSpec> = z.union([
  z.object({
    type: z.enum(["string", "richText", "number", "date", "asset"]),
    required: z.boolean(),
    label: z.string(),
    default: z.unknown().optional(),
    format: z.string().optional(),
  }),
  z.object({
    type: z.enum(["number", "string"]),
    computed: ComputedExprSchema,
    label: z.string(),
  }),
]);

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

/** A ruled line: borders and table rules. */
export interface RuleSpec {
  width: number; // pt
  color?: string;
  style?: "solid" | "double" | "dashed" | "dotted";
}

export const RuleSpecSchema: z.ZodType<RuleSpec> = z.object({
  width: z.number().min(0),
  color: z.string().optional(),
  style: z.enum(["solid", "double", "dashed", "dotted"]).optional(),
});

/** pt, all sides or per side. */
export type BoxSpacing = number | { top?: number; right?: number; bottom?: number; left?: number };

const BoxSpacingSchema: z.ZodType<BoxSpacing> = z.union([
  z.number().min(0),
  z.object({
    top: z.number().min(0).optional(),
    right: z.number().min(0).optional(),
    bottom: z.number().min(0).optional(),
    left: z.number().min(0).optional(),
  }),
]);

export type BulletStyle = "disc" | "circle" | "square" | "dash" | "none";

export interface StyleSpec {
  inherit?: string;
  /** A bundled font family (@block-editor/fonts), e.g. "Source Serif 4". */
  font?: string;
  size?: number;
  leading?: number;
  bold?: boolean;
  italic?: boolean;
  smallCaps?: boolean;
  color?: string;
  align?: "left" | "center" | "right" | "justify";
  spaceBefore?: number;
  spaceAfter?: number;
  indentFirstLine?: number;
  indentLeft?: number;
  keepWithNext?: boolean;
  keepTogether?: boolean;
  widows?: number;
  orphans?: number;
  /** Print properties: a tinted band behind the block, rules, inner
   * spacing, and width as a percentage of the text width. */
  background?: string;
  border?: RuleSpec;
  borderTop?: RuleSpec;
  borderBottom?: RuleSpec;
  padding?: BoxSpacing;
  width?: number;
  /** List markers: `bullet` for unordered lists, `listNumber` for ordered. */
  bullet?: BulletStyle;
  listNumber?: Numeral;
}

export const StyleSpecSchema: z.ZodType<StyleSpec> = z.object({
  inherit: z.string().optional(),
  font: z.string().optional(),
  size: z.number().optional(),
  leading: z.number().optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  smallCaps: z.boolean().optional(),
  color: z.string().optional(),
  align: z.enum(["left", "center", "right", "justify"]).optional(),
  spaceBefore: z.number().optional(),
  spaceAfter: z.number().optional(),
  indentFirstLine: z.number().optional(),
  indentLeft: z.number().optional(),
  keepWithNext: z.boolean().optional(),
  keepTogether: z.boolean().optional(),
  widows: z.number().optional(),
  orphans: z.number().optional(),
  background: z.string().optional(),
  border: RuleSpecSchema.optional(),
  borderTop: RuleSpecSchema.optional(),
  borderBottom: RuleSpecSchema.optional(),
  padding: BoxSpacingSchema.optional(),
  width: z.number().gt(0).max(100).optional(),
  bullet: z.enum(["disc", "circle", "square", "dash", "none"]).optional(),
  listNumber: NumeralSchema.optional(),
});

// ---------------------------------------------------------------------------
// Blocks / Refs
// ---------------------------------------------------------------------------

export interface BlockRenderSpec {
  /** The block's text style: a heading, a caption, a paragraph. */
  style?: string;
  /** Figures and tables: the style of the box around the image or grid
   * (border, padding, width), separate from the caption's `style`. */
  frameStyle?: string;
  label?: LabelSpec;
  labelPlacement?: "before" | "after" | "above" | "below";
  /** Pagination is template-only: "next" starts the block on a new page,
   * "recto" on the next right-hand page. Content cannot break pages. */
  startOnPage?: "any" | "next" | "recto";
  numbering?: { counter: string };
  tocDepth?: number | null;
}

export const BlockRenderSpecSchema: z.ZodType<BlockRenderSpec> = z.object({
  style: z.string().optional(),
  frameStyle: z.string().optional(),
  label: LabelSpecSchema.optional(),
  labelPlacement: z.enum(["before", "after", "above", "below"]).optional(),
  startOnPage: z.enum(["any", "next", "recto"]).optional(),
  numbering: z.object({ counter: z.string() }).optional(),
  tocDepth: z.number().nullable().optional(),
});

export interface RefFormatSpec {
  full?: LabelSpec;
  numberOnly?: LabelSpec;
  /** `display: "page"`, e.g. `[{ lit: "p. " }, { pageNumber: true }]`.
   * Without it, a page ref shows just the page number. */
  page?: LabelSpec;
}

export const RefFormatSpecSchema: z.ZodType<RefFormatSpec> = z.object({
  full: LabelSpecSchema.optional(),
  numberOnly: LabelSpecSchema.optional(),
  page: LabelSpecSchema.optional(),
});

// ---------------------------------------------------------------------------
// Generated
// ---------------------------------------------------------------------------

export interface GeneratedEntrySpec {
  style?: string;
  leader?: "dots" | "none";
  showPage?: boolean;
  runs: LabelRun[];
  /** Used instead of `runs` (and `style`, if it has one) when the entry's
   * target has a numbering rule but wasn't numbered (e.g.
   * "Acknowledgements" in a TOC whose runs start with the chapter number). */
  unnumbered?: { style?: string; runs: LabelRun[] };
}

/** A generated page (contents, list of figures, abbreviations, ...). `macro`
 * names a macro from @block-editor/macros, which decides what is collected;
 * `options` are that macro's options, validated at publish. `entries` maps
 * an entry depth ("1", "2", ...) to how entries at that depth look. */
export interface GeneratedSpec {
  id: string; // gen_xxx
  macro: string;
  title: string;
  /** Region id; placed after the region's content, by ascending order. */
  place: { region: string; order: number };
  options?: Record<string, unknown>;
  entries: Record<string, GeneratedEntrySpec>;
}

export const GeneratedSpecSchema: z.ZodType<GeneratedSpec> = z.object({
  id: z.string(),
  macro: z.string(),
  title: z.string(),
  place: z.object({
    region: RegionIdSchema,
    order: z.number(),
  }),
  options: z.record(z.string(), z.unknown()).optional(),
  entries: z.record(
    z.string(),
    z.object({
      style: z.string().optional(),
      leader: z.enum(["dots", "none"]).optional(),
      showPage: z.boolean().optional(),
      runs: z.array(LabelRunSchema),
      unnumbered: z.object({ style: z.string().optional(), runs: z.array(LabelRunSchema) }).optional(),
    })
  ),
});

// ---------------------------------------------------------------------------
// Authoring: which blocks the editor offers under this template
// ---------------------------------------------------------------------------

/** Block types an author can insert directly. Structural children
 * (listItem, tableRow, tableCell) and generated pages are never inserted. */
export const INSERTABLE_TYPES = [
  "section",
  "paragraph",
  "list",
  "figure",
  "table",
  "equation",
  "quote",
  "code",
  "field",
] as const;
export type InsertableType = (typeof INSERTABLE_TYPES)[number];

/** Author-applied text marks (doc-model `Mark["t"]`). */
export const MARK_TYPES = ["bold", "italic", "underline", "strike", "code", "sup", "sub", "link", "lang"] as const;
export type MarkType = (typeof MARK_TYPES)[number];

/** Parts of a block a palette entry can require to be non-empty. */
export const REQUIRABLE_PARTS = ["title", "text", "alt", "latex", "code", "children"] as const;
export type RequirablePart = (typeof REQUIRABLE_PARTS)[number];

export interface PaletteEntry {
  /** Shown in the editor's insert menu. */
  label: string;
  /** The semantic block type this entry inserts. */
  base: InsertableType;
  /** Written to `attrs.variant`; selects `blocks["<base>#<variant>"]`.
   * (base, variant) must be unique across the palette. Sections don't store
   * it: a section's variant comes from its region's `levels`. */
  variant?: string;
  /** Semantic attr defaults for a new block, e.g. `{ numbered: true }`. */
  defaults?: Record<string, unknown>;
  /** Parts that must be non-empty; empty ones are REQUIRED_MISSING errors. */
  require?: RequirablePart[];
  /** Marks the author may apply in this block's text/title. Default "all".
   * Others are stripped on resolve; the editor disables them. */
  marks?: "all" | MarkType[];
  /** Where the editor puts the cursor after inserting. */
  focus?: RequirablePart;
  /** Palette keys inserted as initial children (container bases only). */
  children?: string[];
}

export const PaletteEntrySchema: z.ZodType<PaletteEntry> = z
  .object({
    label: z.string().min(1),
    base: z.enum(INSERTABLE_TYPES),
    variant: z.string().min(1).optional(),
    defaults: z.record(z.string(), z.unknown()).optional(),
    require: z.array(z.enum(REQUIRABLE_PARTS)).optional(),
    marks: z.union([z.literal("all"), z.array(z.enum(MARK_TYPES))]).optional(),
    focus: z.enum(REQUIRABLE_PARTS).optional(),
    children: z.array(z.string()).optional(),
  })
  .strict();

export interface AuthoringSpec {
  /** Keyed by palette id. `null` removes an entry inherited via `extends`. */
  palette: Record<string, PaletteEntry | null>;
}

export const AuthoringSpecSchema: z.ZodType<AuthoringSpec> = z.object({
  palette: z.record(z.string(), PaletteEntrySchema.nullable()),
});

// ---------------------------------------------------------------------------
// Regions: the template's page sequence (cover, prelims, main, end, ...)
// ---------------------------------------------------------------------------

export interface PageNumberingSpec {
  numeral: Numeral;
  /** First page number: a value, or "continue" from the previous numbered
   * region. Authors may override it per document (`RegionContent.pageStart`)
   * unless `authorOverride` is false. */
  start: number | "continue";
  authorOverride?: boolean;
}

/** Running header or footer: the same on every page of the region, except
 * for computed runs (`{ pageNumber: true }`). */
export interface RunningSlotsSpec {
  style?: string;
  left?: LabelRun[];
  center?: LabelRun[];
  right?: LabelRun[];
}

export interface PageBorderSpec {
  width: number; // pt
  color?: string;
  style?: "solid" | "double" | "dashed" | "dotted";
  /** Distance from the page edge, pt. */
  inset?: number;
}

/** Where a watermark item sits on the text area (inside the page margins). */
export const WATERMARK_POSITIONS = ["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"] as const;
export type WatermarkPosition = (typeof WATERMARK_POSITIONS)[number];

/** How one watermark item is placed and drawn. */
export interface WatermarkPlacement {
  /** Default "center". */
  position?: WatermarkPosition;
  /** Nudge from the position, pt (x right, y down). */
  offset?: { x?: number; y?: number };
  /** Degrees, clockwise; default 0. */
  rotate?: number;
  /** 0–1; default 0.15. */
  opacity?: number;
  /** Behind the text (default) or over it. */
  layer?: "behind" | "front";
}

/** One piece of a watermark: text in a style, or an uploaded image whose
 * `width` is a percentage of the page width (default 50). */
export type WatermarkItem =
  | (WatermarkPlacement & { text: string; style?: string })
  | (WatermarkPlacement & { image: { assetId: string; width?: number } });

/** A watermark stamped on every page: items painted in order, so a later
 * item sits on top of an earlier one (e.g. text over a logo). */
export interface WatermarkSpec {
  items: WatermarkItem[];
}

const WatermarkPlacementShape = {
  position: z.enum(WATERMARK_POSITIONS).optional(),
  offset: z.object({ x: z.number().optional(), y: z.number().optional() }).strict().optional(),
  rotate: z.number().min(-180).max(180).optional(),
  opacity: z.number().min(0).max(1).optional(),
  layer: z.enum(["behind", "front"]).optional(),
};

export const WatermarkItemSchema: z.ZodType<WatermarkItem> = z.union([
  z.object({ ...WatermarkPlacementShape, text: z.string(), style: z.string().optional() }).strict(),
  z
    .object({
      ...WatermarkPlacementShape,
      image: z
        .object({
          assetId: z.string().regex(/^ast_/, "assetId must start with 'ast_'"),
          width: z.number().gt(0).max(100).optional(),
        })
        .strict(),
    })
    .strict(),
]);

export const WatermarkSpecSchema: z.ZodType<WatermarkSpec> = z.object({ items: z.array(WatermarkItemSchema) }).strict();

/** A line of template-owned content (cover pages, declarations, title
 * blocks): runs; a table of fields — one row per field, its label from the
 * field's `label`, its value as the field displays; or an uploaded image
 * (a logo, a crest). `style` styles the line (alignment and spacing for an
 * image), or the table's frame. */
export type TemplateLineSpec =
  | { style?: string; runs: LabelRun[] }
  | { style?: string; fieldTable: FieldTableSpec }
  | { style?: string; image: LineImageSpec };

/** An image in the flow: `width` is a percentage of the text width
 * (default 30); its height follows the image. */
export interface LineImageSpec {
  assetId: string;
  width?: number;
}

export interface FieldTableSpec {
  fields: string[];
  labelStyle?: string;
  valueStyle?: string;
}

const TemplateLineSpecSchema: z.ZodType<TemplateLineSpec> = z.union([
  z.object({ style: z.string().optional(), runs: z.array(LabelRunSchema) }).strict(),
  z
    .object({
      style: z.string().optional(),
      fieldTable: z
        .object({
          fields: z.array(z.string()).min(1),
          labelStyle: z.string().optional(),
          valueStyle: z.string().optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      style: z.string().optional(),
      image: z
        .object({
          assetId: z.string().regex(/^ast_/, "assetId must start with 'ast_'"),
          width: z.number().gt(0).max(100).optional(),
        })
        .strict(),
    })
    .strict(),
]);

export interface RegionSpec {
  id: string;
  label: string;
  /** "content": authors write blocks. "template": fixed `lines` only; the
   * author fills nothing but fields. */
  kind: "content" | "template";
  /** Semantic role, for portability across templates and for predicates. */
  role?: RegionRole;
  /** Template-owned text: a template region's whole content, or what a
   * content region prints before the author's blocks (e.g. a title block). */
  lines?: TemplateLineSpec[];
  /** Block types allowed at the region's top level (default: all). */
  topLevel?: string[];
  /** What a section is at each nesting level, from level 1: palette keys of
   * section entries (e.g. `["chapter"]`: every top-level section here is a
   * Chapter). Deeper levels are the plain section entry (no variant). A
   * section's type comes from where it sits, never from the content. */
  levels?: string[];
  pageNumbering: PageNumberingSpec | null;
  header?: RunningSlotsSpec | null;
  footer?: RunningSlotsSpec | null;
  border?: PageBorderSpec | null;
  /** This region's watermark; `null` turns the document's off here, and
   * leaving it out uses the document's (`TemplateSpec.watermark`). */
  watermark?: WatermarkSpec | null;
  /** Every region starts a new page; "recto" starts it on a right-hand one. */
  startOnPage?: "next" | "recto";
}

const SlotRunsSchema = z.array(LabelRunSchema).optional();

export const RegionSpecSchema: z.ZodType<RegionSpec> = z
  .object({
    id: RegionIdSchema,
    label: z.string().min(1),
    kind: z.enum(["content", "template"]),
    role: RegionRoleSchema.optional(),
    lines: z.array(TemplateLineSpecSchema).optional(),
    topLevel: z.array(z.string()).optional(),
    levels: z.array(z.string().min(1)).max(6).optional(),
    pageNumbering: z
      .object({
        numeral: NumeralSchema,
        start: z.union([z.number().int().min(0), z.literal("continue")]),
        authorOverride: z.boolean().optional(),
      })
      .nullable(),
    header: z.object({ style: z.string().optional(), left: SlotRunsSchema, center: SlotRunsSchema, right: SlotRunsSchema }).nullable().optional(),
    footer: z.object({ style: z.string().optional(), left: SlotRunsSchema, center: SlotRunsSchema, right: SlotRunsSchema }).nullable().optional(),
    border: z
      .object({
        width: z.number().positive(),
        color: z.string().optional(),
        style: z.enum(["solid", "double", "dashed", "dotted"]).optional(),
        inset: z.number().min(0).optional(),
      })
      .nullable()
      .optional(),
    watermark: WatermarkSpecSchema.nullable().optional(),
    startOnPage: z.enum(["next", "recto"]).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Locked skeleton: structure provisioned at document creation
// ---------------------------------------------------------------------------

/** A block the template provisions in every document (and in documents
 * switched to it). The block carries `attrs.slot`; authors can't delete it
 * or change its type or variant, and, when `title` is set, can't retitle it.
 * Its content stays theirs, and it can move. */
export interface SkeletonEntry {
  /** Stable name, unique in the template; stored as the block's `attrs.slot`. */
  slot: string;
  /** A content region id. */
  region: string;
  /** The palette entry the block is built from (`createBlock`); without an
   * `authoring` palette, an insertable base type. */
  palette: string;
  /** A fixed plain-text title (sections, figures, tables only). */
  title?: string;
}

export const SkeletonEntrySchema: z.ZodType<SkeletonEntry> = z
  .object({
    slot: SlotSchema,
    region: RegionIdSchema,
    palette: z.string().min(1),
    title: z.string().trim().min(1).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// TemplateSpec
// ---------------------------------------------------------------------------

export interface TemplateSpec {
  specVersion: 1;
  extends?: { id: string; version: number } | null;
  page: PageSetup;
  /** Regions in document order. A child template's list replaces its
   * parent's (arrays replace on extend). */
  regions: RegionSpec[];
  fields: Record<string, FieldSpec>;
  counters: Record<string, CounterSpec>;
  styles: Record<string, StyleSpec>;
  blocks: Record<string, BlockRenderSpec>;
  refs: Record<string, RefFormatSpec>;
  generated: GeneratedSpec[];
  /** Absent: the editor offers every insertable type, nothing is required,
   * and all marks are allowed (templates published before authoring). */
  authoring?: AuthoringSpec;
  /** Locked structure provisioned into documents, in order per region. A
   * child template's list replaces its parent's. */
  skeleton?: SkeletonEntry[];
  /** A watermark on every page; a region's own `watermark` replaces it
   * there (`null` there: none). */
  watermark?: WatermarkSpec | null;
  onUnknownBlock: "error" | "fallbackParagraph";
}

export const TemplateSpecSchema: z.ZodType<TemplateSpec> = z.object({
  specVersion: z.literal(1),
  extends: z
    .object({ id: z.string(), version: z.number() })
    .nullable()
    .optional(),
  page: PageSetupSchema,
  regions: z.array(RegionSpecSchema).min(1),
  fields: z.record(z.string(), FieldSpecSchema),
  counters: z.record(z.string(), CounterSpecSchema),
  styles: z.record(z.string(), StyleSpecSchema),
  blocks: z.record(z.string(), BlockRenderSpecSchema),
  refs: z.record(z.string(), RefFormatSpecSchema),
  generated: z.array(GeneratedSpecSchema),
  authoring: AuthoringSpecSchema.optional(),
  skeleton: z.array(SkeletonEntrySchema).optional(),
  watermark: WatermarkSpecSchema.nullable().optional(),
  onUnknownBlock: z.enum(["error", "fallbackParagraph"]),
});
