import type { MacroDiagnosticCode } from "@block-editor/macros";
import type { RegionRole } from "@block-editor/doc-model";
import type { Numeral, PageBorderSpec, PageSetup, StyleSpec, WatermarkPosition } from "@block-editor/template";

/** A fully-flattened style: the `inherit` chain has been applied. */
export type ResolvedStyle = Omit<StyleSpec, "inherit">;

export interface ResolvedMark {
  t: string;
  href?: string;
  tag?: string;
}

/** A run of text with its resolved style, as produced for labels and refs.
 * `style` holds only the label/run-level styles and is relative to the
 * enclosing block's `style` — renderers cascade it, they don't replace. */
export interface ResolvedRun {
  text: string;
  /** Page-number placeholder; `text` is empty until layout (pass 2) fills
   * it in. In a running header/footer it is the current page's number; in a
   * `display: "page"` ref it is the ref target's page. */
  pageNumber?: true;
  style?: ResolvedStyle;
  marks?: ResolvedMark[];
}

export interface ResolvedLabel {
  placement: "before" | "after" | "above" | "below";
  /** Minimal run list: adjacent runs with identical style + marks are merged. */
  runs: ResolvedRun[];
  /** Plain-text concatenation of `runs`, for TOCs, refs, and debugging. */
  text: string;
  /** True when the label already contains the block's own title
   * (`{ field: "self.title" }`), so renderers must not print the title again. */
  includesTitle: boolean;
}

export interface ResolvedInline {
  text?: string;
  marks?: ResolvedMark[];
  type?: "ref" | "footnote" | "break" | "abbr";
  /** ref: the labelKey as authored. */
  target?: string;
  /** ref: the id of the block the labelKey points at, if it resolved. */
  targetId?: string;
  /** ref: plain-text resolution, e.g. "Figure 2.3". "??" when unresolved. */
  resolvedLabel?: string;
  /** ref: styled resolution. */
  runs?: ResolvedRun[];
  /** abbr: the abbreviation and, if given at this use, its expansion. */
  short?: string;
  expansion?: string;
  /** footnote: resolved footnote body. */
  content?: ResolvedInline[];
}

export interface ResolvedBlock {
  id: string;
  type: string;
  attrs: Record<string, unknown>;
  /** Template region id the block sits in. */
  region: string;
  /** Section nesting depth: 1 for a top-level section, 2 for its subsections;
   * non-section blocks carry the depth of their enclosing section (0 = none). */
  depth: number;
  /** Counter values at this block, after its own increments. */
  counters: Record<string, number>;
  /** `attrs.variant`, when set. */
  variant?: string;
  /** The template palette entry this block matches, when the template has one. */
  paletteKey?: string;
  /** Pagination from the template's `startOnPage`: start this block on a new
   * page, or on the next right-hand page. Content never sets this. */
  breakBefore?: "page" | "recto";
  /** Formatted value of the block's `numbering.counter`, e.g. "3" or "B". */
  number?: string;
  label?: ResolvedLabel;
  text?: ResolvedInline[]; // paragraph text, or section/figure/table title, or field value
  style?: ResolvedStyle;
  /** Figures and tables: the box around the image or grid. */
  frameStyle?: ResolvedStyle;
  /** Tables: each column's share of the table's width, in % (sums to 100),
   * from the author's relative widths. Absent when none are set. */
  colWidths?: number[];
  /** Table cells that are headings: of their column (in the header row) or
   * of their row (in the header column). */
  headerScope?: "col" | "row";
  children?: ResolvedBlock[];
}

export interface ResolvedGeneratedEntry {
  depth: number;
  /** Block the entry points at (link target). */
  targetId: string;
  /** Formatted with the template's `entries[depth].runs`. */
  runs: ResolvedRun[];
  /** The entry line's style (`entries[depth].style`); runs are relative to it. */
  style?: ResolvedStyle;
  leader: "dots" | "none";
  showPage: boolean;
  /** Blocks whose pages this entry shows; empty unless `showPage`. */
  pageKeys: string[];
  /** Formatted page numbers for `pageKeys`; null until layout (pass 2). */
  pages: string[] | null;
}

/** A generated page (contents, list of figures, ...). Its position in the
 * document is a `generated` block whose `attrs.generatedId` is `id`. */
export interface ResolvedGenerated {
  id: string;
  macro: string;
  title: string;
  place: { region: string; order: number };
  entries: ResolvedGeneratedEntry[];
}

/** A running header or footer: the same on every page of its region except
 * for `pageNumber` placeholder runs, which layout fills in per page. */
export interface ResolvedSlots {
  style?: ResolvedStyle;
  left?: ResolvedRun[];
  center?: ResolvedRun[];
  right?: ResolvedRun[];
}

/** A template-owned line: styled runs, or a table of field rows (label,
 * value). `style` is the line's, or the table frame's. */
export type ResolvedLine =
  | { style?: ResolvedStyle; runs: ResolvedRun[] }
  | {
      style?: ResolvedStyle;
      fieldTable: {
        labelStyle?: ResolvedStyle;
        valueStyle?: ResolvedStyle;
        rows: { field: string; label: ResolvedRun[]; value: ResolvedRun[] }[];
      };
    }
  /** An image in the flow; `width` is a percentage of the text width. */
  | { style?: ResolvedStyle; image: { assetId: string; width: number } };

export interface ResolvedPageNumbering {
  numeral: Numeral;
  /** First page number, or "continue" from the previous numbered region
   * (resolved by layout, which knows page counts). */
  start: number | "continue";
  /** Whether `start` is the template's default or the author's override. */
  startFrom: "template" | "author";
}

/** One template region, in document order: its blocks (or fixed lines) and
 * its page treatment. Every region starts on a new page. */
export interface ResolvedRegion {
  id: string;
  label: string;
  kind: "content" | "template";
  role?: RegionRole;
  blocks: ResolvedBlock[];
  /** Template-owned text with fields filled in: a template region's whole
   * content, or a content region's title block before its blocks. */
  lines?: ResolvedLine[];
  pageNumbering: ResolvedPageNumbering | null;
  header?: ResolvedSlots;
  footer?: ResolvedSlots;
  border?: PageBorderSpec;
  /** The watermark on this region's pages: its own, else the document's. */
  watermark?: ResolvedWatermark;
  breakBefore: "page" | "recto";
}

export interface ResolvedWatermark {
  /** In paint order: later items sit on top. */
  items: ResolvedWatermarkItem[];
}

export interface ResolvedWatermarkItem {
  text?: string;
  style?: ResolvedStyle;
  image?: { assetId: string; width: number };
  position: WatermarkPosition;
  offset: { x: number; y: number };
  rotate: number;
  opacity: number;
  layer: "behind" | "front";
}

export type DiagnosticCode =
  | "UNRESOLVED_REF"
  | "MISSING_REQUIRED_FIELD"
  | "UNKNOWN_FIELD"
  | "UNKNOWN_BLOCK_TYPE"
  | "UNDECLARED_COUNTER"
  | "UNKNOWN_STYLE"
  | "DUPLICATE_LABEL_KEY"
  | "PAGE_REF_PENDING"
  | "UNKNOWN_MACRO"
  | "INVALID_MACRO_OPTIONS"
  | "REQUIRED_MISSING"
  | "MARK_NOT_ALLOWED"
  | "NOT_IN_PALETTE"
  | "UNKNOWN_VARIANT"
  | "MISSING_ENTRY_FORMAT"
  | "UNKNOWN_GENERATED"
  | "UNKNOWN_REGION"
  | "REGION_REMAPPED"
  | "TEMPLATE_REGION_CONTENT"
  | "TOP_LEVEL_NOT_ALLOWED"
  | "INVALID_PAGE_START"
  | "PAGE_START_LOCKED"
  | "PAGE_START_UNNUMBERED"
  | "COMPUTED_FIELD_ERROR"
  | "COMPUTED_FIELD_WRITTEN"
  | "PAGE_MAP_UNSTABLE"
  | "TABLE_SHAPE"
  | "TABLE_EMPTY_HEADER"
  | MacroDiagnosticCode;

export interface Diagnostic {
  severity: "error" | "warning";
  code: DiagnosticCode;
  blockId?: string;
  message: string;
}

export interface ResolveResult {
  resolverVersion: string;
  /** The template's page setup, so renderers need nothing but this result. */
  page: PageSetup;
  /** Template regions in document order. */
  regions: ResolvedRegion[];
  generated: ResolvedGenerated[];
  /** Field values: author values, template defaults, and computed fields.
   * Raw values; date `format`s apply only where fields are displayed. */
  fields: Record<string, unknown>;
  diagnostics: Diagnostic[];
  /** Ids of blocks whose page number is needed by pass 2 (layout). */
  pageRefsPending: string[];
}

/** What pagination observed (pass 2 input): each page's region, in order, and
 * the index of the page each block starts on. */
export interface PageLayout {
  pages: { region: string; blank?: boolean }[];
  blocks: Record<string, number>;
}

/** Displayed page numbers from a `PageLayout`. */
export interface PageMap {
  /** Per page, in order: its number in its region's numeral, or null when the
   * page shows none (unnumbered region, blank page). */
  pages: (string | null)[];
  /** Block id → displayed number of the page it starts on ("" when that page
   * is unnumbered). Only blocks found in the layout are present. */
  blocks: Record<string, string>;
}
