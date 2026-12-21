import { z } from "zod";
import type { BlockId } from "@block-editor/doc-model";
import { defineMacro, type MacroEntry } from "../defineMacro";
import { inScope, scopeOptions } from "../helpers/scope";

const TOC_MAX_DEPTH = 6;

export const TocOptionsSchema = z
  .object({
    maxDepth: z.number().int().min(1).max(TOC_MAX_DEPTH).default(3),
    /** Skip sections with `numbered: false` (e.g. "Acknowledgements"). */
    numberedOnly: z.boolean().default(false),
    ...scopeOptions(["body", "back"]),
  })
  .strict();

/**
 * Table of contents: sections in document order, one entry per section at
 * its nesting depth.
 *
 * A section is excluded when its template rule has `tocDepth: null`, or when
 * it is deeper than its limit: the section's own `tocDepthOverride` if set,
 * else `options.maxDepth`.
 */
export const toc = defineMacro({
  name: "toc",
  label: "Table of contents",
  options: TocOptionsSchema,
  entryFields: ["title", "labelKey"],
  maxDepth: TOC_MAX_DEPTH,
  reads: { blockTypes: ["section"] },
  collect(ctx, options) {
    const entries: MacroEntry[] = [];
    for (const walked of ctx.blocks()) {
      if (walked.block.type !== "section") continue;
      if (!inScope(walked, options)) continue;
      const { attrs } = walked.block;
      if (options.numberedOnly && !attrs.numbered) continue;
      if (ctx.blockRule(walked)?.tocDepth === null) continue;
      const limit = attrs.tocDepthOverride ?? options.maxDepth;
      if (walked.depth > limit) continue;
      entries.push({
        depth: walked.depth,
        targetId: walked.block.id as BlockId,
        fields: {
          title: attrs.title,
          ...(attrs.labelKey ? { labelKey: attrs.labelKey } : {}),
        },
        counters: walked.counters,
        pageTargets: [walked.block.id as BlockId],
      });
    }
    return entries;
  },
});
