import {
  type Block,
  type ContentDoc,
  depthOf,
  type Inline,
  matchesPredicate,
  type RegionRole,
} from "@block-editor/doc-model";
import type {
  AtomTypes,
  BlockRuleView,
  MacroContext,
  MacroDiagnostic,
  WalkedAtom,
  WalkedBlock,
} from "./defineMacro";

export interface MacroContextInput {
  /** All blocks in document order (depth-first), with counter snapshots. */
  blocks: readonly WalkedBlock[];
  blockRule?: (block: WalkedBlock) => BlockRuleView | undefined;
  report?: (diagnostic: MacroDiagnostic) => void;
}

/** Inline runs a block carries: paragraph text and section/figure/table titles. */
function inlineSources(block: Block): Inline[][] {
  const sources: Inline[][] = [];
  const text = (block as { text?: unknown }).text;
  if (Array.isArray(text)) sources.push(text as Inline[]);
  const title = ((block as { attrs?: Record<string, unknown> }).attrs ?? {}).title;
  if (Array.isArray(title)) sources.push(title as Inline[]);
  return sources;
}

function* atomsIn(inlines: Inline[], type: string): Generator<Inline> {
  for (const inline of inlines) {
    if ("type" in inline && inline.type === type) yield inline;
    if ("type" in inline && inline.type === "footnote") yield* atomsIn(inline.content, type);
  }
}

export function createMacroContext(input: MacroContextInput): MacroContext {
  return {
    blocks: () => input.blocks,
    *atoms<T extends keyof AtomTypes>(type: T): Iterable<WalkedAtom<T>> {
      for (const host of input.blocks) {
        for (const source of inlineSources(host.block)) {
          for (const atom of atomsIn(source, type)) {
            yield { atom: atom as AtomTypes[T], host };
          }
        }
      }
    },
    matches: (walked, predicate) => matchesPredicate(walked.block, walked, predicate),
    blockRule: (walked) => input.blockRule?.(walked),
    report: (diagnostic) => input.report?.(diagnostic),
  };
}

export interface RegionLayout {
  /** Region ids in document order. Default: the content's own key order. */
  order?: string[];
  roles?: Record<string, RegionRole | undefined>;
}

/** Walk a ContentDoc into `WalkedBlock`s without counters. The resolver
 * produces its own walk with counter snapshots; this is for tests and for
 * callers that only need positions. */
export function walkContent(content: ContentDoc, layout: RegionLayout = {}): WalkedBlock[] {
  const out: WalkedBlock[] = [];
  const visit = (block: Block, region: string, role: RegionRole | undefined, enclosingDepth: number) => {
    const depth = depthOf(block, enclosingDepth);
    out.push({ block, region, ...(role ? { role } : {}), depth, counters: {} });
    const children = (block as { children?: Block[] }).children;
    if (children) for (const child of children) visit(child, region, role, depth);
  };
  for (const region of layout.order ?? Object.keys(content.regions)) {
    const role = layout.roles?.[region];
    for (const block of content.regions[region]?.blocks ?? []) visit(block, region, role, 0);
  }
  return out;
}
