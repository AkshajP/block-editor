import type { Block, ContentDoc, Inline } from "@block-editor/doc-model";
import { createMacroContext, walkContent } from "../context";
import type { BlockRuleView, MacroDiagnostic, WalkedBlock } from "../defineMacro";

export function section(id: string, title: string, children: Block[] = [], extra: Record<string, unknown> = {}): Block {
  return { id, type: "section", attrs: { title: [{ text: title }], numbered: true, ...extra }, children } as Block;
}

export function figure(id: string, title: string, extra: Record<string, unknown> = {}): Block {
  return { id, type: "figure", attrs: { assetId: "ast_x", title: [{ text: title }], alt: "", numbered: true, ...extra } } as Block;
}

export function table(id: string, title: string, extra: Record<string, unknown> = {}): Block {
  return {
    id,
    type: "table",
    attrs: { title: [{ text: title }], numbered: true, header: "none", columns: 1, ...extra },
    children: [],
  } as Block;
}

export function para(id: string, text: Inline[]): Block {
  return { id, type: "paragraph", attrs: {}, text } as Block;
}

/** A three-region document; regions are named after (and carry) their roles. */
export function doc(front: Block[], body: Block[], back: Block[] = []): ContentDoc {
  return { schemaVersion: 1, regions: { front: { blocks: front }, body: { blocks: body }, back: { blocks: back } } };
}

const ROLES = { front: "front", body: "body", back: "back" } as const;

/** Build a context over a doc; returns collected diagnostics alongside. */
export function ctxFor(
  content: ContentDoc,
  blockRule?: (b: WalkedBlock) => BlockRuleView | undefined
) {
  const diagnostics: MacroDiagnostic[] = [];
  const ctx = createMacroContext({
    blocks: walkContent(content, { order: ["front", "body", "back"], roles: ROLES }),
    blockRule,
    report: (d) => diagnostics.push(d),
  });
  return { ctx, diagnostics };
}
