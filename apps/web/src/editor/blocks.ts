"use client";

import type { Block } from "@block-editor/doc-model";
import { blockToNodes,type ElementMeta } from "@block-editor/lexical-adapter";
import {
  allowedMarks,
  createBlock,
  INSERTABLE_TYPES,
  type PaletteEntry,
  paletteEntryFor,
  type PaletteItem,
  paletteOf,
  plainTitle,
  type SkeletonEntry,
  skeletonPaletteEntry,
  type TemplateSpec,
} from "@block-editor/template";
import { $isListItemNode, $isListNode, type ListItemNode } from "@lexical/list";
import { $isHeadingNode, $isQuoteNode } from "@lexical/rich-text";
import {
  $createParagraphNode,
  $getRoot,
  $getSelection,
  $getState,
  $isDecoratorNode,
  $isElementNode,
  $isParagraphNode,
  $isRangeSelection,
  $parseSerializedNode,
  $setState,
  type ElementNode,
  type LexicalNode,
} from "lexical";

import { isBlockDecorator } from "./nodes";
import { blockState, metaState, newBlockId } from "./state";

/** The palette, or every insertable type when the template has none. */
export function editorPalette(spec: TemplateSpec): PaletteItem[] {
  return (
    paletteOf(spec) ??
    INSERTABLE_TYPES.filter((t) => t !== "field").map((base) => ({ key: base, entry: { label: base[0].toUpperCase() + base.slice(1), base } }))
  );
}

/** The block a top-level editor node stands for: its base type and variant. */
export function $blockKind(node: LexicalNode): { type: string; variant?: string } | null {
  const variantOf = (meta: ElementMeta | null) =>
    typeof meta?.attrs?.variant === "string" ? { variant: meta.attrs.variant as string } : {};
  if ($isHeadingNode(node)) return { type: "section", ...variantOf($getState(node, metaState)) };
  if ($isParagraphNode(node)) return { type: "paragraph", ...variantOf($getState(node, metaState)) };
  if ($isQuoteNode(node)) return { type: "quote", ...variantOf($getState(node, metaState)) };
  if ($isListNode(node)) return { type: "list", ...variantOf($getState(node, metaState)) };
  if (isBlockDecorator(node)) {
    const block = $getState(node, blockState);
    return block ? { type: block.type, ...variantOf({ id: block.id, attrs: block.attrs as Record<string, unknown> }) } : null;
  }
  return null;
}

/** The top-level node holding the selection's anchor. */
export function $selectedTopNode(): LexicalNode | null {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return null;
  const node = selection.anchor.getNode();
  return node.getKey() === "root" ? null : node.getTopLevelElementOrThrow();
}

/** The palette entry a top-level node's block was made from. A list's text
 * sits in its items; the list's entry decides the marks. */
export function $entryForNode(palette: PaletteItem[], top: LexicalNode | null): PaletteEntry | undefined {
  const kind = top && $blockKind(top);
  if (!kind) return undefined;
  return paletteEntryFor(palette, { type: kind.type, attrs: kind.variant ? { variant: kind.variant } : {} } as Block)?.entry;
}

/** The palette entry the selection's block was made from. */
export function $selectedEntry(palette: PaletteItem[]): PaletteEntry | undefined {
  return $entryForNode(palette, $selectedTopNode());
}

export type MarkName = "bold" | "italic" | "underline" | "strike" | "code" | "sup" | "sub" | "link";

/** Content marks ↔ Lexical text formats. */
export const MARK_FORMATS: Record<Exclude<MarkName, "link">, "bold" | "italic" | "underline" | "strikethrough" | "code" | "superscript" | "subscript"> = {
  bold: "bold",
  italic: "italic",
  underline: "underline",
  strike: "strikethrough",
  code: "code",
  sup: "superscript",
  sub: "subscript",
};

export function markAllowed(entry: PaletteEntry | undefined, mark: MarkName): boolean {
  const allowed = allowedMarks(entry);
  return allowed === "all" || allowed.has(mark);
}

/** The heading level a new section at the selection should take: a sibling
 * of the section the selection is in, or a top-level one. */
function $levelHere(): number {
  let node = $selectedTopNode();
  while (node) {
    if ($isHeadingNode(node)) return Number(node.getTag().slice(1));
    node = node.getPreviousSibling();
  }
  return 1;
}

/** Insert a block built from a palette entry after the selection's block
 * (replacing it if it's an empty paragraph), and put the caret where the
 * entry says. */
export function $insertPaletteBlock(spec: TemplateSpec, key: string): void {
  const item = editorPalette(spec).find((p) => p.key === key);
  if (!item) return;
  const block = paletteOf(spec)
    ? createBlock(spec, key, newBlockId)
    : createBlock({ authoring: { palette: { [key]: item.entry } } }, key, newBlockId);
  const nodes = blockToNodes(block, item.entry.base === "section" ? $levelHere() : 1).map((json) => $parseSerializedNode(json as never));
  if (nodes.length === 0) return;

  const top = $selectedTopNode();
  const replace = top && $isParagraphNode(top) && top.getTextContentSize() === 0;
  if (top) {
    let after: LexicalNode = top;
    for (const node of nodes) {
      after.insertAfter(node);
      after = node;
    }
    if (replace) top.remove();
  } else {
    $getRoot().append(...nodes);
  }

  // Caret: a heading or paragraph takes it directly; after a card, a fresh
  // paragraph does (it's dropped on save if left empty).
  const first = nodes[0];
  if ($isElementNode(first)) {
    (first as ElementNode).selectStart();
  } else if ($isDecoratorNode(first)) {
    const last = nodes[nodes.length - 1];
    const next = last.getNextSibling();
    if (next && $isParagraphNode(next) && next.getTextContentSize() === 0) next.selectStart();
    else {
      const paragraph = $createParagraphNode();
      last.insertAfter(paragraph);
      paragraph.select();
    }
  }
}

/** Ensure every block node carries a unique id, re-iding pasted copies,
 * and index ids → node keys (for diagnostics and scrolling). Paragraphs get
 * an id once they hold text; an empty, never-saved paragraph stays
 * anonymous and isn't saved. Returns whether anything had to change. */
export function $ensureBlockIds(index: Map<string, string>, apply: boolean): boolean {
  const seen = new Set<string>();
  let changed = false;
  index.clear();

  const claim = (id: string | undefined, key: string): boolean => {
    if (!id || seen.has(id)) return false;
    seen.add(id);
    index.set(id, key);
    return true;
  };

  const element = (node: ElementNode, needsParagraph: boolean, sharedId = false) => {
    const meta = $getState(node, metaState);
    const idOk = meta && (sharedId ? (index.set(meta.id, index.get(meta.id) ?? node.getKey()), true) : claim(meta.id, node.getKey()));
    const paragraphOk = !needsParagraph || (meta?.paragraphId !== undefined && claim(meta.paragraphId, node.getKey()));
    if (idOk && paragraphOk) return;
    changed = true;
    if (!apply) return;
    // A copy (pasted, duplicated) is never the template's locked block.
    const attrs = idOk || !meta ? (meta?.attrs ?? {}) : withoutSlot(meta.attrs);
    const next: ElementMeta = {
      ...(meta ?? {}),
      attrs,
      id: idOk && meta ? meta.id : newBlockId(),
      ...(needsParagraph ? { paragraphId: paragraphOk && meta?.paragraphId ? meta.paragraphId : newBlockId() } : {}),
    };
    $setState(node, metaState, next);
    claim(next.id, node.getKey());
    if (next.paragraphId) claim(next.paragraphId, node.getKey());
  };

  const list = (node: ElementNode) => {
    element(node, false);
    for (const child of node.getChildren()) {
      if (!$isListItemNode(child)) continue;
      const kids = (child as ListItemNode).getChildren();
      const nestedOnly = kids.length > 0 && kids.every((k) => $isListNode(k));
      if (!nestedOnly) element(child as ListItemNode, true);
      for (const k of kids) if ($isListNode(k)) list(k);
    }
  };

  /** A decorator's block with any id already seen replaced; `fresh` says
   * whether anything was. */
  const reid = (block: Block, fresh: { any: boolean }): Block => {
    const children = (block as { children?: Block[] }).children;
    let id = block.id;
    let attrs = (block as { attrs: Record<string, unknown> }).attrs;
    if (seen.has(id)) {
      id = newBlockId();
      attrs = withoutSlot(attrs);
      fresh.any = true;
    }
    seen.add(id);
    return { ...block, id, attrs, ...(children ? { children: children.map((c) => reid(c, fresh)) } : {}) } as Block;
  };

  for (const node of $getRoot().getChildren()) {
    if ($isHeadingNode(node)) element(node, false);
    else if ($isQuoteNode(node)) element(node, true, true);
    else if ($isListNode(node)) list(node);
    else if ($isParagraphNode(node)) {
      if ($getState(node, metaState) || node.getTextContentSize() > 0) element(node, false);
    } else if (isBlockDecorator(node)) {
      const block = $getState(node, blockState);
      if (!block) continue;
      const fresh = { any: false };
      const next = reid(block, fresh);
      if (fresh.any) {
        changed = true;
        if (apply) $setState(node, blockState, next);
      }
      const mark = (b: Block) => {
        index.set(b.id, node.getKey());
        for (const c of (b as { children?: Block[] }).children ?? []) mark(c);
      };
      mark(next);
    }
  }
  return changed;
}

function withoutSlot(attrs: Record<string, unknown>): Record<string, unknown> {
  if (!("slot" in attrs)) return attrs;
  const { slot: _slot, ...rest } = attrs;
  return rest;
}

/** A locked-skeleton block as the editor holds it. */
export interface LockedBlock {
  slot: string;
  entry: SkeletonEntry;
  nodeKey: string;
  type: string;
  variant?: string;
  title: string;
}

/** The slot a top-level node's block carries, if the template declares it. */
export function $slotOf(node: LexicalNode, spec: TemplateSpec): SkeletonEntry | undefined {
  const attrs = isBlockDecorator(node) ? $getState(node, blockState)?.attrs : $getState(node, metaState)?.attrs;
  const slot = (attrs as { slot?: unknown } | undefined)?.slot;
  return typeof slot === "string" ? spec.skeleton?.find((e) => e.slot === slot) : undefined;
}

/** The template's locked blocks in the editor, top level only (skeleton
 * blocks sit at a region's top level). */
export function $lockedBlocks(spec: TemplateSpec): LockedBlock[] {
  if (!spec.skeleton?.length) return [];
  const out: LockedBlock[] = [];
  for (const node of $getRoot().getChildren()) {
    const entry = $slotOf(node, spec);
    const kind = entry && $blockKind(node);
    if (!entry || !kind) continue;
    const block = isBlockDecorator(node) ? $getState(node, blockState) : null;
    out.push({ slot: entry.slot, entry, nodeKey: node.getKey(), ...kind, title: block ? plainTitle(block) : node.getTextContent() });
  }
  return out;
}

/** Why `next` breaks a locked block that `prev` held intact, or null. A
 * locked block must stay present, keep the template's kind, and keep a
 * title the template fixes. Copies are fine (they lose the slot). Checked
 * against the template, not `prev`, so undoing a bad edit always passes. */
export function skeletonViolation(spec: TemplateSpec, prev: LockedBlock[], next: LockedBlock[]): string | null {
  const intact = (b: LockedBlock) => {
    const kind = skeletonPaletteEntry(spec, b.entry);
    return (
      (!kind || (b.type === kind.base && b.variant === kind.variant)) && (b.entry.title === undefined || b.title === b.entry.title)
    );
  };
  for (const before of prev) {
    if (!intact(before)) continue;
    const name = before.entry.title ?? skeletonPaletteEntry(spec, before.entry)?.label ?? before.slot;
    const candidates = next.filter((b) => b.slot === before.slot);
    if (candidates.length === 0) return `“${name}” is required by the template and can't be removed.`;
    if (candidates.some(intact)) continue;
    if (before.entry.title !== undefined && candidates.some((b) => b.type === before.type && b.variant === before.variant))
      return `The template sets the title “${name}”.`;
    return `“${name}” must stay as it is; the template defines it.`;
  }
  return null;
}
