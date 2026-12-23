// Content Model types (SCHEMA.md §2.1-2.3)

export type BlockId = `blk_${string}`;

/** Content of one template-declared region (SCHEMA.md §2.1). */
export interface RegionContent {
  blocks: Block[];
  /** Author override of the region's first page number, written in any
   * numeral form ("3", "iii", "III", "C"); parsed in the region's numeral
   * style. Omitted: the template's default applies. */
  pageStart?: string;
  /** The region's role when the content was written, so the blocks land in
   * the right place if the document moves to a template with other region
   * ids. */
  role?: "front" | "body" | "back";
}

/** A document: blocks per region. Region ids are declared by the
 * document's template (e.g. "cover", "prelims", "main", "end"). */
export interface ContentDoc {
  schemaVersion: 1;
  regions: Record<string, RegionContent>;
}

export type Block =
  | SectionBlock
  | ParagraphBlock
  | ListBlock
  | ListItemBlock
  | FigureBlock
  | TableBlock
  | TableRowBlock
  | TableCellBlock
  | EquationBlock
  | QuoteBlock
  | CodeBlock
  | FieldBlock
  | GeneratedBlock;

export interface SectionBlock {
  id: BlockId;
  type: "section";
  attrs: {
    title: Inline[];
    numbered: boolean;
    tocDepthOverride?: number;
    labelKey?: string;
    /** Set on a block the template provisioned as part of its locked
     * skeleton (`TemplateSpec.skeleton`): authors can't delete it, change
     * its type, or (if the template fixes one) its title. Only the slot's
     * name is stored; what's locked comes from the template. */
    slot?: string;
  };
  children: Block[];
}

export interface ParagraphBlock {
  id: BlockId;
  type: "paragraph";
  attrs: {
    role?: "body" | "abstract" | "epigraph" | "note";
    /** Template-declared variant (e.g. "wide"): selects the template's
     * `blocks["<type>#<variant>"]` rule and palette entry. Carries no
     * presentation itself. Sections have none: their variant comes from
     * where they sit (the template region's `levels`). */
    variant?: string;
    slot?: string; // see SectionBlock.attrs.slot
  };
  text: Inline[];
}

export interface ListBlock {
  id: BlockId;
  type: "list";
  attrs: {
    ordered: boolean;
    variant?: string; // see ParagraphBlock.attrs.variant
    slot?: string; // see SectionBlock.attrs.slot
  };
  children: Block[]; // ListItemBlock[]
}

export interface ListItemBlock {
  id: BlockId;
  type: "listItem";
  attrs: {};
  children: Block[];
}

export interface FigureBlock {
  id: BlockId;
  type: "figure";
  attrs: {
    assetId: `ast_${string}`;
    title: Inline[];
    alt: string;
    numbered: boolean;
    labelKey?: string;
    variant?: string; // see ParagraphBlock.attrs.variant
    slot?: string; // see SectionBlock.attrs.slot
  };
}

export interface TableBlock {
  id: BlockId;
  type: "table";
  attrs: {
    title: Inline[];
    numbered: boolean;
    labelKey?: string;
    /** Which cells are headings: the first row (column headings), the first
     * column (row headings), both, or none. */
    header: TableHeader;
    columns: number;
    /** Per-column settings, one entry per column when present. */
    cols?: TableColumn[];
    variant?: string; // see ParagraphBlock.attrs.variant
    slot?: string; // see SectionBlock.attrs.slot
  };
  children: Block[]; // TableRowBlock[]
}

export type TableHeader = "none" | "firstRow" | "firstColumn" | "both";

/** One column's settings. `width` is a relative weight (the author's
 * share of the table's width, any positive scale; renderers normalise);
 * `numeric` says the column holds numbers, and the template decides what
 * that looks like (e.g. right-aligned). */
export interface TableColumn {
  width?: number;
  numeric?: boolean;
}

export interface TableRowBlock {
  id: BlockId;
  type: "tableRow";
  attrs: {};
  children: Block[]; // TableCellBlock[]
}

export interface TableCellBlock {
  id: BlockId;
  type: "tableCell";
  attrs: {};
  children: Block[]; // paragraph | list | figure
}

export interface EquationBlock {
  id: BlockId;
  type: "equation";
  attrs: {
    latex: string;
    numbered: boolean;
    labelKey?: string;
    variant?: string; // see ParagraphBlock.attrs.variant
    slot?: string; // see SectionBlock.attrs.slot
  };
}

export interface QuoteBlock {
  id: BlockId;
  type: "quote";
  attrs: {
    attribution?: string;
    variant?: string; // see ParagraphBlock.attrs.variant
    slot?: string; // see SectionBlock.attrs.slot
  };
  children: Block[];
}

export interface CodeBlock {
  id: BlockId;
  type: "code";
  attrs: {
    language?: string;
    code: string;
    variant?: string; // see ParagraphBlock.attrs.variant
    slot?: string; // see SectionBlock.attrs.slot
  };
}

export interface FieldBlock {
  id: BlockId;
  type: "field";
  attrs: { fieldKey: string; slot?: string };
}

export interface GeneratedBlock {
  id: BlockId;
  type: "generated";
  attrs: { generatedId: `gen_${string}` };
}

export type Inline = TextRun | RefAtom | FootnoteAtom | BreakAtom | AbbrAtom;

export interface TextRun {
  text: string;
  marks?: Mark[];
}

export type Mark =
  | { t: "bold" }
  | { t: "italic" }
  | { t: "underline" }
  | { t: "strike" }
  | { t: "code" }
  | { t: "sup" }
  | { t: "sub" }
  | { t: "link"; href: string }
  | { t: "lang"; tag: string };

export interface RefAtom {
  type: "ref";
  target: string;
  display: "full" | "numberOnly" | "page";
}

export interface FootnoteAtom {
  type: "footnote";
  content: Inline[];
}

export interface BreakAtom {
  type: "break";
}

/** An abbreviation use, e.g. "CNN". At least one occurrence of a given
 * `short` should carry the `expansion`; the abbreviations macro collects
 * them, and the template decides how a use renders in running text. */
export interface AbbrAtom {
  type: "abbr";
  short: string;
  expansion?: string;
}
