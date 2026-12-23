import type { Block, BlockId, Inline, Mark, TextRun } from "@block-editor/doc-model";
import {
  BLOCK_DECORATORS,
  FORMAT,
  INLINE_DECORATORS,
  type SerializedEditorState,
  type SerializedElement,
  type SerializedNode,
  type SerializedText,
  STATE,
} from "./serialized";

/** What an element node remembers about the block it stands for. `rest`
 * keeps children the editor doesn't show in place (e.g. a figure inside a
 * list item), so nothing is lost on save. */
export interface ElementMeta {
  id: BlockId;
  attrs: Record<string, unknown>;
  /** List items and quotes: the id of the paragraph shown as the node's text. */
  paragraphId?: BlockId;
  rest?: Block[];
}

const HEADINGS = ["h1", "h2", "h3", "h4", "h5", "h6"] as const;
const MAX_HEADING = HEADINGS.length;

/** Canonical mark order, so a round trip compares equal. */
const MARK_ORDER: Mark["t"][] = ["bold", "italic", "underline", "strike", "code", "sup", "sub", "link", "lang"];
const FORMAT_MARKS = ["bold", "italic", "underline", "strike", "code", "sup", "sub"] as const;

// ---------------------------------------------------------------------------
// Content → Lexical
// ---------------------------------------------------------------------------

function element(type: string, children: SerializedNode[], extra: Record<string, unknown> = {}, meta?: ElementMeta): SerializedElement {
  return {
    type,
    version: 1,
    children,
    direction: null,
    format: "",
    indent: 0,
    ...extra,
    ...(meta ? { $: { [STATE.meta]: meta } } : {}),
  };
}

function paragraphNode(children: SerializedNode[], meta?: ElementMeta): SerializedElement {
  return element("paragraph", children, { textFormat: 0, textStyle: "" }, meta);
}

function textNode(run: TextRun): SerializedText {
  let format = 0;
  let lang: string | undefined;
  for (const mark of run.marks ?? []) {
    if (mark.t === "lang") lang = mark.tag;
    else if (mark.t !== "link") format |= FORMAT[mark.t];
  }
  return {
    type: "text",
    version: 1,
    text: run.text,
    format,
    detail: 0,
    mode: "normal",
    style: "",
    ...(lang ? { $: { [STATE.lang]: lang } } : {}),
  };
}

function hrefOf(inline: Inline): string | undefined {
  if (!("text" in inline)) return undefined;
  const link = inline.marks?.find((m) => m.t === "link");
  return link && link.t === "link" ? link.href : undefined;
}

/** Inline content as Lexical nodes: text with format bits, links as link
 * elements around their runs, atoms as inline decorators. */
export function inlinesToNodes(inlines: Inline[]): SerializedNode[] {
  const out: SerializedNode[] = [];
  for (let i = 0; i < inlines.length; i++) {
    const inline = inlines[i];
    const href = hrefOf(inline);
    if (href !== undefined) {
      const runs: TextRun[] = [];
      while (i < inlines.length && hrefOf(inlines[i]) === href) runs.push(inlines[i++] as TextRun);
      i--;
      out.push(element("link", runs.map(textNode), { url: href, rel: null, target: null, title: null }));
    } else if ("text" in inline) {
      if (inline.text !== "") out.push(textNode(inline));
    } else if (inline.type === "break") {
      out.push({ type: "linebreak", version: 1 });
    } else {
      out.push({ type: INLINE_DECORATORS[inline.type], version: 1, $: { [STATE.inline]: inline } });
    }
  }
  return out;
}

function attrsWithout(block: Block, ...keys: string[]): Record<string, unknown> {
  const attrs = { ...((block as { attrs?: Record<string, unknown> }).attrs ?? {}) };
  for (const k of keys) delete attrs[k];
  return attrs;
}

function listItemNodes(item: Block, index: number): SerializedNode[] {
  const children = (item as { children?: Block[] }).children ?? [];
  const [first, ...others] = children;
  const shown = first?.type === "paragraph" ? first : undefined;
  const nested = (shown ? others : children).filter((b) => b.type === "list");
  const rest = (shown ? others : children).filter((b) => b.type !== "list");
  const meta: ElementMeta = {
    id: item.id,
    attrs: {},
    ...(shown ? { paragraphId: shown.id } : {}),
    ...(rest.length ? { rest } : {}),
  };
  const text = shown && shown.type === "paragraph" ? inlinesToNodes(shown.text) : [];
  return [
    element("listitem", text, { value: index + 1, checked: undefined }, meta),
    // Lexical nests a list in an item of its own, right after its parent item.
    ...nested.map((list, j) => element("listitem", [listNode(list)], { value: index + 2 + j, checked: undefined })),
  ];
}

function listNode(block: Block): SerializedElement {
  const ordered = (block as { attrs: { ordered?: boolean } }).attrs.ordered === true;
  const items = ((block as { children?: Block[] }).children ?? []).flatMap(listItemNodes);
  return element(
    "list",
    items,
    { listType: ordered ? "number" : "bullet", start: 1, tag: ordered ? "ol" : "ul" },
    { id: block.id, attrs: attrsWithout(block, "ordered") }
  );
}

/** One block (and, for a section, everything under it) as top-level nodes.
 * Sections become flat headings at their depth; their contents follow. */
export function blockToNodes(block: Block, depth = 1): SerializedNode[] {
  switch (block.type) {
    case "section": {
      const tag = HEADINGS[Math.min(depth, MAX_HEADING) - 1];
      const heading = element("heading", inlinesToNodes(block.attrs.title ?? []), { tag }, {
        id: block.id,
        attrs: attrsWithout(block, "title"),
      });
      return [heading, ...block.children.flatMap((child) => blockToNodes(child, depth + 1))];
    }
    case "paragraph":
      return [paragraphNode(inlinesToNodes(block.text), { id: block.id, attrs: { ...block.attrs } })];
    case "list":
      return [listNode(block)];
    case "quote": {
      const paragraphs = block.children.filter((b) => b.type === "paragraph");
      const rest = block.children.filter((b) => b.type !== "paragraph");
      const attrs = { ...block.attrs };
      if (paragraphs.length === 0) return [element("quote", [], {}, { id: block.id, attrs, ...(rest.length ? { rest } : {}) })];
      return paragraphs.map((p, i) =>
        element("quote", p.type === "paragraph" ? inlinesToNodes(p.text) : [], {}, {
          id: block.id,
          attrs,
          paragraphId: p.id,
          ...(i === paragraphs.length - 1 && rest.length ? { rest } : {}),
        })
      );
    }
    case "figure":
    case "table":
    case "equation":
    case "code":
    case "field":
    case "generated":
      return [{ type: BLOCK_DECORATORS[block.type], version: 1, $: { [STATE.block]: block } }];
    default:
      // listItem/tableRow/tableCell never sit at a region's top level.
      return [];
  }
}

/** A region's blocks as a Lexical editor state. Lexical's root is never
 * empty, so an empty region gets one empty paragraph (unsaved: it's
 * dropped again unless the author types into it). */
export function contentToLexical(blocks: Block[]): SerializedEditorState {
  const nodes = blocks.flatMap((b) => blockToNodes(b));
  return { root: element("root", nodes.length ? nodes : [paragraphNode([])]) };
}

// ---------------------------------------------------------------------------
// Lexical → Content
// ---------------------------------------------------------------------------

export type NewId = () => BlockId;

function stateOf<T>(node: SerializedNode, key: string): T | undefined {
  return node.$?.[key] as T | undefined;
}

function sortMarks(marks: Mark[]): Mark[] {
  return [...marks].sort((a, b) => MARK_ORDER.indexOf(a.t) - MARK_ORDER.indexOf(b.t));
}

function sameMarks(a: Mark[] | undefined, b: Mark[] | undefined): boolean {
  return JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
}

/** Merge adjacent runs with the same marks, drop empty runs, and put marks
 * in canonical order: the normal form both directions agree on. */
export function canonicalInlines(inlines: Inline[]): Inline[] {
  const out: Inline[] = [];
  for (const inline of inlines) {
    if ("text" in inline) {
      if (inline.text === "") continue;
      const marks = inline.marks?.length ? sortMarks(inline.marks) : undefined;
      const prev = out[out.length - 1];
      if (prev && "text" in prev && sameMarks(prev.marks, marks)) {
        out[out.length - 1] = { ...prev, text: prev.text + inline.text };
      } else {
        out.push(marks ? { text: inline.text, marks } : { text: inline.text });
      }
    } else if (inline.type === "footnote") {
      out.push({ ...inline, content: canonicalInlines(inline.content) });
    } else {
      out.push(inline);
    }
  }
  return out;
}

function nodesToInlines(nodes: SerializedNode[], href?: string): Inline[] {
  const out: Inline[] = [];
  for (const node of nodes) {
    if (node.type === "text") {
      const t = node as SerializedText;
      const marks: Mark[] = FORMAT_MARKS.filter((m) => (t.format & FORMAT[m]) !== 0).map((m) => ({ t: m }) as Mark);
      if (href !== undefined) marks.push({ t: "link", href });
      const lang = stateOf<string>(node, STATE.lang);
      if (lang) marks.push({ t: "lang", tag: lang });
      out.push(marks.length ? { text: t.text, marks } : { text: t.text });
    } else if (node.type === "linebreak") {
      out.push({ type: "break" });
    } else if (node.type === "link" || node.type === "autolink") {
      out.push(...nodesToInlines((node as SerializedElement).children, String(node.url ?? "")));
    } else if (Object.values(INLINE_DECORATORS).includes(node.type as never)) {
      const atom = stateOf<Inline>(node, STATE.inline);
      if (atom) out.push(atom);
    } else if (Array.isArray(node.children)) {
      out.push(...nodesToInlines(node.children as SerializedNode[], href));
    }
  }
  return canonicalInlines(out);
}

/** Hands out block ids: a node's remembered id the first time it is seen,
 * a fresh one for new nodes and for copies (paste duplicates NodeState). */
class Ids {
  private seen = new Set<string>();
  constructor(private readonly newId: NewId) {}

  take(id: unknown): BlockId {
    if (typeof id === "string" && id.startsWith("blk_") && !this.seen.has(id)) {
      this.seen.add(id);
      return id as BlockId;
    }
    let fresh = this.newId();
    while (this.seen.has(fresh)) fresh = this.newId();
    this.seen.add(fresh);
    return fresh;
  }

  /** A stored block subtree, its ids kept where they are still unique. */
  subtree(block: Block): Block {
    const children = (block as { children?: Block[] }).children;
    return {
      ...block,
      id: this.take(block.id),
      ...(children ? { children: children.map((c) => this.subtree(c)) } : {}),
    } as Block;
  }
}

function paragraph(id: BlockId, text: Inline[], attrs: Record<string, unknown> = {}): Block {
  return { id, type: "paragraph", attrs, text } as Block;
}

function listFromNode(node: SerializedElement, ids: Ids): Block {
  const meta = stateOf<ElementMeta>(node, STATE.meta);
  // Assembled at the end: a nested list arrives in the Lexical item after
  // its parent's, but belongs before the parent's `rest`.
  const items: { id: BlockId; text: Block; nested: Block[]; rest: Block[] }[] = [];
  for (const child of node.children as SerializedElement[]) {
    const kids = child.children ?? [];
    const lists = kids.filter((k) => k.type === "list").map((k) => listFromNode(k as SerializedElement, ids));
    if (kids.length > 0 && lists.length === kids.length) {
      const parent = items[items.length - 1];
      if (parent) parent.nested.push(...lists);
      else items.push({ id: ids.take(undefined), text: paragraph(ids.take(undefined), []), nested: lists, rest: [] });
      continue;
    }
    const itemMeta = stateOf<ElementMeta>(child, STATE.meta);
    items.push({
      id: ids.take(itemMeta?.id),
      text: paragraph(ids.take(itemMeta?.paragraphId), nodesToInlines(kids.filter((k) => k.type !== "list"))),
      nested: lists,
      rest: (itemMeta?.rest ?? []).map((b) => ids.subtree(b)),
    });
  }
  return {
    id: ids.take(meta?.id),
    type: "list",
    attrs: { ...(meta?.attrs ?? {}), ordered: node.listType === "number" },
    children: items.map((i) => ({ id: i.id, type: "listItem", attrs: {}, children: [i.text, ...i.nested, ...i.rest] })),
  } as Block;
}

function headingDepth(node: SerializedNode): number {
  const n = Number(String(node.tag ?? "h1").slice(1));
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/**
 * A region's editor state back to content blocks. Headings re-nest into
 * sections: everything after a heading, up to the next heading at the same
 * or a shallower level, is its content. Ids are kept where they are still
 * unique; new nodes and copies get `newId()`. A generated page closes all
 * open sections (it can only sit at a region's top level). Empty
 * paragraphs that were never saved (no remembered id) are dropped.
 */
export function lexicalToContent(state: SerializedEditorState, newId: NewId): Block[] {
  const ids = new Ids(newId);
  const top: Block[] = [];
  const open: { level: number; block: { children: Block[] } }[] = [];
  const append = (block: Block) => (open.length ? open[open.length - 1].block.children : top).push(block);
  let lastQuote: { sourceId: string; block: { children: Block[] } } | undefined;

  for (const node of state.root.children) {
    const meta = stateOf<ElementMeta>(node, STATE.meta);
    if (node.type !== "quote") lastQuote = undefined;

    switch (node.type) {
      case "heading": {
        const level = headingDepth(node);
        while (open.length && open[open.length - 1].level >= level) open.pop();
        // A section's variant comes from its level (the template's
        // `levels`), so none is stored.
        const { variant: _variant, ...attrs } = meta?.attrs ?? {};
        const section = {
          id: ids.take(meta?.id),
          type: "section",
          attrs: { numbered: true, ...attrs, title: nodesToInlines((node as SerializedElement).children) },
          children: [] as Block[],
        };
        append(section as unknown as Block);
        open.push({ level, block: section });
        break;
      }
      case "paragraph": {
        const text = nodesToInlines((node as SerializedElement).children);
        if (!meta && text.length === 0) break;
        append(paragraph(ids.take(meta?.id), text, { ...(meta?.attrs ?? {}) }));
        break;
      }
      case "quote": {
        const text = nodesToInlines((node as SerializedElement).children);
        const p = paragraph(ids.take(meta?.paragraphId), text);
        const rest = (meta?.rest ?? []).map((b) => ids.subtree(b));
        if (meta && lastQuote && lastQuote.sourceId === meta.id) {
          lastQuote.block.children.push(p, ...rest);
          break;
        }
        const quote = { id: ids.take(meta?.id), type: "quote", attrs: { ...(meta?.attrs ?? {}) }, children: [p, ...rest] };
        append(quote as unknown as Block);
        lastQuote = meta ? { sourceId: meta.id, block: quote } : undefined;
        break;
      }
      case "list":
        append(listFromNode(node as SerializedElement, ids));
        break;
      default: {
        const block = stateOf<Block>(node, STATE.block);
        if (block && Object.values(BLOCK_DECORATORS).includes(node.type as never)) {
          // A generated page can't sit in a section: it closes them.
          if (block.type === "generated") open.length = 0;
          append(ids.subtree(block));
        } else if (Array.isArray(node.children)) {
          // A node type this editor doesn't model: keep its text.
          const text = nodesToInlines(node.children as SerializedNode[]);
          if (text.length) append(paragraph(ids.take(undefined), text));
        }
      }
    }
  }
  return top;
}
