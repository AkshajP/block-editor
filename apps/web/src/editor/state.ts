import type { Block, BlockId, Inline } from "@block-editor/doc-model";
import { type ElementMeta, STATE } from "@block-editor/lexical-adapter";
import { createState } from "lexical";

/** NodeState slots, matching the adapter's `$` keys (lexical-adapter
 * STATE). Built-in nodes carry `meta`; this editor's decorators carry the
 * whole `block` or `inline` atom. */
export const metaState = createState(STATE.meta, {
  parse: (v) => (v && typeof v === "object" ? (v as ElementMeta) : null),
});

export const blockState = createState(STATE.block, {
  parse: (v) => (v && typeof v === "object" ? (v as Block) : null),
});

export const inlineState = createState(STATE.inline, {
  parse: (v) => (v && typeof v === "object" ? (v as Inline) : null),
});

export const langState = createState(STATE.lang, {
  parse: (v) => (typeof v === "string" ? v : null),
});

/** A fresh block id. */
export function newBlockId(): BlockId {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `blk_${random}`;
}
