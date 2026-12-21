import { z } from "zod";
import type { BlockId } from "@block-editor/doc-model";
import { defineMacro, type MacroEntry } from "../defineMacro";

export const AbbreviationsOptionsSchema = z
  .object({
    sort: z.enum(["alpha", "firstUse"]).default("alpha"),
    /** Which uses' pages to list: none, the first use, or every use. */
    showPage: z.enum(["none", "first", "all"]).default("none"),
  })
  .strict();

interface Group {
  short: string;
  expansion?: string;
  firstUse: number;
  hosts: BlockId[];
}

/** Deterministic, locale-independent ordering (no ambient locale). */
function compareShort(a: string, b: string): number {
  const la = a.toLowerCase();
  const lb = b.toLowerCase();
  if (la !== lb) return la < lb ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * List of abbreviations: every distinct `abbr` atom by `short`, with the
 * expansion taken from the first use that has one. Reports abbreviations
 * that are never expanded and ones expanded inconsistently.
 */
export const abbreviations = defineMacro({
  name: "abbreviations",
  label: "List of abbreviations",
  options: AbbreviationsOptionsSchema,
  entryFields: ["short", "expansion"],
  maxDepth: 1,
  reads: { inlineAtoms: ["abbr"] },
  collect(ctx, options) {
    const groups = new Map<string, Group>();
    let order = 0;

    for (const { atom, host } of ctx.atoms("abbr")) {
      const hostId = host.block.id as BlockId;
      let group = groups.get(atom.short);
      if (!group) {
        group = { short: atom.short, firstUse: order++, hosts: [] };
        groups.set(atom.short, group);
      }
      if (!group.hosts.includes(hostId)) group.hosts.push(hostId);

      if (atom.expansion === undefined) continue;
      if (group.expansion === undefined) {
        group.expansion = atom.expansion;
      } else if (group.expansion !== atom.expansion) {
        ctx.report({
          severity: "warning",
          code: "ABBR_CONFLICT",
          blockId: hostId,
          message: `"${atom.short}" is expanded as "${atom.expansion}" here but "${group.expansion}" earlier`,
        });
      }
    }

    const sorted = [...groups.values()].sort((a, b) =>
      options.sort === "alpha" ? compareShort(a.short, b.short) : a.firstUse - b.firstUse
    );

    return sorted.map((group): MacroEntry => {
      if (group.expansion === undefined) {
        ctx.report({
          severity: "warning",
          code: "ABBR_NO_EXPANSION",
          blockId: group.hosts[0],
          message: `"${group.short}" is used but never expanded`,
        });
      }
      return {
        depth: 1,
        targetId: group.hosts[0],
        fields: { short: group.short, expansion: group.expansion ?? "" },
        counters: {},
        pageTargets:
          options.showPage === "all"
            ? group.hosts
            : options.showPage === "first"
              ? [group.hosts[0]]
              : [],
      };
    });
  },
});
