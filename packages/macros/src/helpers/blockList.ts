import { z } from "zod";
import type { Block, BlockId } from "@block-editor/doc-model";
import { defineMacro, type MacroDef } from "../defineMacro";
import { inScope, scopeOptions } from "./scope";

export const BlockListOptionsSchema = z
  .object({
    /** Only list blocks with `attrs.numbered === true`. */
    numberedOnly: z.boolean().default(true),
    ...scopeOptions(), // default: the whole document
  })
  .strict();

export type BlockListOptions = z.infer<typeof BlockListOptionsSchema>;

/** Builds a flat "list of X" macro: every block of the given types, in
 * document order, one depth-1 entry each, showing the block's page. */
export function blockList(config: {
  name: string;
  label: string;
  types: string[];
}): MacroDef<BlockListOptions> {
  return defineMacro({
    name: config.name,
    label: config.label,
    options: BlockListOptionsSchema,
    entryFields: ["title", "labelKey"],
    maxDepth: 1,
    reads: { blockTypes: config.types },
    collect(ctx, options) {
      const entries = [];
      for (const walked of ctx.blocks()) {
        if (!config.types.includes(walked.block.type)) continue;
        if (!inScope(walked, options)) continue;
        const attrs = attrsOf(walked.block);
        if (options.numberedOnly && attrs.numbered !== true) continue;
        entries.push({
          depth: 1,
          targetId: walked.block.id as BlockId,
          fields: {
            title: Array.isArray(attrs.title) ? attrs.title : [],
            ...(typeof attrs.labelKey === "string" ? { labelKey: attrs.labelKey } : {}),
          },
          counters: walked.counters,
          pageTargets: [walked.block.id as BlockId],
        });
      }
      return entries;
    },
  });
}

function attrsOf(block: Block): Record<string, unknown> {
  return ((block as { attrs?: Record<string, unknown> }).attrs ?? {}) as Record<string, unknown>;
}
