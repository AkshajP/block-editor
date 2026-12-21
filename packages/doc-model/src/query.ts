import { z } from "zod";
import type { Block } from "./types";

/** Semantic role of a region, shared across templates so documents stay
 * portable: a "body" region in one template maps to the "body" region of
 * another. */
export type RegionRole = "front" | "body" | "back";
export const RegionRoleSchema = z.enum(["front", "body", "back"]);

/** A query over blocks, used by template counters and macros (SCHEMA.md §3.2). */
export interface BlockPredicate {
  types?: string[];
  /** Section nesting depth, 1-based (see `matchesPredicate`). */
  depth?: number;
  /** A specific template region id. */
  region?: string;
  /** Any region with this role. */
  role?: RegionRole;
  /** Exact-match on attrs, e.g. `{ numbered: true }`. */
  where?: Record<string, unknown>;
}

export const BlockPredicateSchema: z.ZodType<BlockPredicate> = z
  .object({
    types: z.array(z.string()).optional(),
    depth: z.number().optional(),
    region: z.string().optional(),
    role: RegionRoleSchema.optional(),
    where: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

/** Where a block sits in the document. `depth` is its section nesting depth:
 * 1 for a top-level section, 2 for its subsections; non-section blocks carry
 * the depth of their enclosing section (0 when there is none). */
export interface BlockPosition {
  region: string;
  role?: RegionRole;
  depth: number;
}

export function matchesPredicate(
  block: Block,
  position: BlockPosition,
  predicate: BlockPredicate
): boolean {
  if (predicate.types && !predicate.types.includes(block.type)) return false;
  if (predicate.region && predicate.region !== position.region) return false;
  if (predicate.role && predicate.role !== position.role) return false;
  if (predicate.depth !== undefined && predicate.depth !== position.depth) return false;
  if (predicate.where) {
    const attrs = ((block as { attrs?: Record<string, unknown> }).attrs ?? {}) as Record<string, unknown>;
    for (const [k, v] of Object.entries(predicate.where)) {
      if (attrs[k] !== v) return false;
    }
  }
  return true;
}

/** Depth of a block given the depth of its enclosing section. */
export function depthOf(block: Block, enclosingDepth: number): number {
  return block.type === "section" ? enclosingDepth + 1 : enclosingDepth;
}
