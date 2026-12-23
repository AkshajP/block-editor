"use client";

import type { Block } from "@block-editor/doc-model";
import { blockToNodes,type ElementMeta } from "@block-editor/lexical-adapter";
import {
  allowedMarks,
  createBlock,
  INSERTABLE_TYPES,
  MAX_SECTION_LEVEL,
  type PaletteEntry,
  paletteEntryFor,
  type PaletteItem,
  paletteOf,
  plainTitle,
  sectionItemAt,
  type SkeletonEntry,
  skeletonPaletteEntry,
  type TemplateSpec,
} from "@block-editor/template";
import { $isListItemNode, $isListNode, type ListItemNode } from "@lexical/list";
import { $createHeadingNode, $isHeadingNode, $isQuoteNode, type HeadingNode, type HeadingTagType } from "@lexical/rich-text";
import {
  $createParagraphNode,
  $getNodeByKey,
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
import { resizeTable } from "./table/ops";

/** Where an editor sits: its template and template region. The region's
 * `levels` decide what each heading is (an H1 in a thesis body is a
 * Chapter). */
export interface EditorPlace {
  spec: TemplateSpec;
  region: string;
}

/** The palette, or every insertable type when the template has none. */
export function editorPalette(spec: TemplateSpec): PaletteItem[] {
  return (
    paletteOf(spec) ??
    INSERTABLE_TYPES.filter((t) => t !== "field").map((base) => ({ key: base, entry: { label: base[0].toUpperCase() + base.slice(1), base } }))
  );
}

/** The palette entry a section at `depth` is in this place (templates
 * without a palette: the one section entry). */
function sectionItemFor(place: EditorPlace, depth: number): PaletteItem | undefined {
  if (!paletteOf(place.spec)) return editorPalette(place.spec).find((p) => p.entry.base === "section");
  return sectionItemAt(place.spec, place.region, depth);
}

function headingLevel(node: HeadingNode): number {
  return Number(node.getTag().slice(1));
}

/** Heading levels of the sections open at `upTo`, outermost first, the way
 * the adapter re-nests flat headings: after it when `inclusive` (it counts
 * if it's a heading), else before it. `null` means the end of the region. */
function $openLevels(upTo: LexicalNode | null, inclusive: boolean): number[] {
  const open: number[] = [];
  for (const node of $getRoot().getChildren()) {
    if (!inclusive && upTo && node.is(upTo)) break;
    if ($isHeadingNode(node)) {
      const level = headingLevel(node);
      while (open.length && open[open.length - 1] >= level) open.pop();
      open.push(level);
    }
    if (inclusive && upTo && node.is(upTo)) break;
  }
  return open;
}

/** A heading's section depth (1 = top level), as it will nest. */
function $headingDepth(node: HeadingNode): number {
  return $openLevels(node, true).length;
}

/** The palette entry a heading is, from where it sits. */
export function $sectionItem(place: EditorPlace, node: HeadingNode): PaletteItem | undefined {
  return sectionItemFor(place, $headingDepth(node));
}

/** The block a top-level editor node stands for: its base type and variant
 * (a heading's from its level, see `$sectionItem`). */
export function $blockKind(place: EditorPlace, node: LexicalNode): { type: string; variant?: string } | null {
  const variantOf = (meta: ElementMeta | null) =>
    typeof meta?.attrs?.variant === "string" ? { variant: meta.attrs.variant as string } : {};
  if ($isHeadingNode(node)) {
    const variant = $sectionItem(place, node)?.entry.variant;
    return { type: "section", ...(variant ? { variant } : {}) };
  }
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
export function $entryForNode(place: EditorPlace, top: LexicalNode | null): PaletteItem | undefined {
  if (top && $isHeadingNode(top)) return $sectionItem(place, top);
  const kind = top && $blockKind(place, top);
  if (!kind) return undefined;
  return paletteEntryFor(editorPalette(place.spec), { type: kind.type, attrs: kind.variant ? { variant: kind.variant } : {} } as Block);
}

/** The palette entry the selection's block was made from. */
export function $selectedEntry(place: EditorPlace): PaletteEntry | undefined {
  return $entryForNode(place, $selectedTopNode())?.entry;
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

/**
 * The heading level that puts a section of palette entry `key` at a depth
 * where the region's `levels` make it that entry, within reach of the
 * sections `open` there: depth `base` first (a sibling of the current
 * section), then one deeper (a child), then shallower ones. `null` when no
 * depth in reach is that entry, e.g. a Heading before any Chapter.
 */
function sectionLevelFor(place: EditorPlace, key: string, open: number[], base: number): number | null {
  const reach = open.length + 1;
  const shallower = Array.from({ length: Math.max(0, base - 1) }, (_, i) => base - 1 - i);
  for (const depth of [base, base + 1, ...shallower]) {
    if (depth < 1 || depth > reach) continue;
    const level = depth <= open.length ? open[depth - 1] : (open[open.length - 1] ?? 0) + 1;
    if (level > MAX_SECTION_LEVEL) continue;
    if (sectionItemFor(place, depth)?.key === key) return level;
  }
  return null;
}

/** The level a new section of `key` gets after the selection's block. */
function $insertionLevel(place: EditorPlace, key: string): number | null {
  const open = $openLevels($selectedTopNode(), true);
  return sectionLevelFor(place, key, open, open.length);
}

/** The level `node` (a paragraph or heading) takes to become a section of `key`. */
function $retypeLevel(place: EditorPlace, node: LexicalNode, key: string): number | null {
  const open = $openLevels(node, false);
  const base = $isHeadingNode(node) ? $headingDepth(node) : open.length;
  return sectionLevelFor(place, key, open, base);
}

/** Whether a palette entry can be inserted at the selection: a section
 * only where some level in reach is that entry. */
export function $canInsert(place: EditorPlace, key: string): boolean {
  const item = editorPalette(place.spec).find((p) => p.key === key);
  if (!item) return false;
  return item.entry.base !== "section" || $insertionLevel(place, key) !== null;
}

/** The palette entries a text block (paragraph or heading) can turn into. */
export function textPalette(palette: PaletteItem[]): PaletteItem[] {
  return palette.filter((p) => p.entry.base === "paragraph" || p.entry.base === "section");
}

/** Whether `node` (a paragraph or heading) can become palette entry `key`. */
export function $canRetype(place: EditorPlace, node: LexicalNode, key: string): boolean {
  const item = editorPalette(place.spec).find((p) => p.key === key);
  if (!item || !($isParagraphNode(node) || $isHeadingNode(node))) return false;
  if (item.entry.base === "paragraph") return true;
  return item.entry.base === "section" && $retypeLevel(place, node, key) !== null;
}

/** The heading levels (1–4) a heading can move to and stay the same entry. */
export function $levelsKeepingType(place: EditorPlace, node: HeadingNode): number[] {
  const key = $sectionItem(place, node)?.key;
  const open = $openLevels(node, false);
  return [1, 2, 3, 4].filter((n) => sectionItemFor(place, open.filter((l) => l < n).length + 1)?.key === key);
}

function $replaceText(node: ElementNode, next: ElementNode, attrs: Record<string, unknown>) {
  const meta = $getState(node, metaState);
  if (meta) $setState(next, metaState, { id: meta.id, attrs });
  node.replace(next, true);
  next.selectEnd();
}

/**
 * Turn a paragraph or heading into a paragraph or a section of palette
 * entry `key`, keeping its id. A section goes to the level where the
 * region's `levels` make it that entry (see `sectionLevelFor`); headings
 * keep their attrs (numbering, label, slot), and no section stores a variant.
 */
export function $convertNode(place: EditorPlace, node: LexicalNode, key: string): void {
  const item = editorPalette(place.spec).find((p) => p.key === key);
  if (!item || !$isElementNode(node) || !($isParagraphNode(node) || $isHeadingNode(node))) return;
  const meta = $getState(node, metaState);
  if (item.entry.base === "section") {
    const level = $retypeLevel(place, node, key);
    if (level === null) return;
    const attrs: Record<string, unknown> = { numbered: true, ...($isHeadingNode(node) ? (meta?.attrs ?? {}) : {}) };
    delete attrs.variant;
    $replaceText(node, $createHeadingNode(`h${level}` as HeadingTagType), attrs);
  } else if (item.entry.base === "paragraph") {
    $replaceText(node, $createParagraphNode(), item.entry.variant ? { variant: item.entry.variant } : {});
  }
}

/** Move a heading to another level (h1–h6), keeping its id and attrs. */
export function $setHeadingLevel(node: LexicalNode, level: number): void {
  if (!$isHeadingNode(node)) return;
  const attrs = { ...($getState(node, metaState)?.attrs ?? {}) };
  delete attrs.variant;
  $replaceText(node, $createHeadingNode(`h${Math.min(level, MAX_SECTION_LEVEL)}` as HeadingTagType), attrs);
}

/** Swap a top-level block with its neighbour above or below. */
export function $moveBlock(key: string, direction: "up" | "down"): void {
  const node = $getNodeByKey(key);
  if (!node) return;
  if (direction === "up") node.getPreviousSibling()?.insertBefore(node);
  else node.getNextSibling()?.insertAfter(node);
}

/** Remove a top-level block, leaving an empty paragraph if it was the last. */
export function $deleteBlock(key: string): void {
  const node = $getNodeByKey(key);
  if (!node) return;
  node.remove();
  const root = $getRoot();
  if (root.getChildrenSize() === 0) root.append($createParagraphNode());
}

/** Insert a block built from a palette entry after the selection's block
 * (replacing it if it's an empty paragraph), and put the caret where the
 * entry says. A section goes to the level its entry takes there; one that
 * fits nowhere (see `$canInsert`) isn't inserted. A table can be given its
 * size (rows × columns, the header row included). */
export function $insertPaletteBlock(place: EditorPlace, key: string, size?: { rows: number; cols: number }): void {
  const { spec } = place;
  const item = editorPalette(spec).find((p) => p.key === key);
  if (!item) return;
  const level = item.entry.base === "section" ? $insertionLevel(place, key) : 1;
  if (level === null) return;
  let block = paletteOf(spec)
    ? createBlock(spec, key, newBlockId)
    : createBlock({ authoring: { palette: { [key]: item.entry } } }, key, newBlockId);
  if (size && block.type === "table") block = resizeTable(block, size.rows, size.cols, newBlockId);
  const nodes = blockToNodes(block, level).map((json) => $parseSerializedNode(json as never));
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
export function $lockedBlocks(place: EditorPlace): LockedBlock[] {
  const { spec } = place;
  if (!spec.skeleton?.length) return [];
  const out: LockedBlock[] = [];
  for (const node of $getRoot().getChildren()) {
    const entry = $slotOf(node, spec);
    const kind = entry && $blockKind(place, node);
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
