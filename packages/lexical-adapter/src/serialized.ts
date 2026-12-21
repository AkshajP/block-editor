/**
 * The serialized Lexical nodes the editor uses (Lexical 0.54 JSON), typed
 * loosely and locally so the adapter is pure data with no Lexical runtime.
 * Node types: lexical's root/paragraph/text/linebreak, @lexical/rich-text's
 * heading/quote, @lexical/list's list/listitem, @lexical/link's link, and
 * this editor's decorators (`DECORATOR_TYPES`).
 *
 * Block identity and semantic attrs ride along in Lexical NodeState, under
 * the reserved `$` key: `$.block` on every node that stands for a block.
 */

export type SerializedNode = {
  type: string;
  version: number;
  $?: Record<string, unknown>;
  [key: string]: unknown;
};

export type SerializedElement = SerializedNode & {
  children: SerializedNode[];
  direction: "ltr" | "rtl" | null;
  format: string;
  indent: number;
};

export interface SerializedText extends SerializedNode {
  type: "text";
  text: string;
  format: number;
  detail: number;
  mode: "normal" | "token" | "segmented";
  style: string;
}

export interface SerializedEditorState {
  root: SerializedElement;
}

/** NodeState keys (`$.<key>`). */
export const STATE = {
  /** Element nodes standing for a block: `{ id, attrs, rest? }`. */
  meta: "meta",
  /** Block decorators: the whole block. */
  block: "block",
  /** Inline decorators: the whole inline atom. */
  inline: "inline",
  /** Text nodes: a `lang` mark's tag. */
  lang: "lang",
} as const;

/** Block-level decorators: their state holds the whole block, edited by the
 * decorator's UI. */
export const BLOCK_DECORATORS = {
  figure: "be-figure",
  table: "be-table",
  equation: "be-equation",
  code: "be-code",
  field: "be-field",
  generated: "be-generated",
} as const;

/** Inline decorators: atoms within text. */
export const INLINE_DECORATORS = {
  ref: "be-ref",
  abbr: "be-abbr",
  footnote: "be-footnote",
} as const;

/** Lexical text format bits (lexical/LexicalConstants). */
export const FORMAT = {
  bold: 1,
  italic: 2,
  strike: 4,
  underline: 8,
  code: 16,
  sub: 32,
  sup: 64,
} as const;
