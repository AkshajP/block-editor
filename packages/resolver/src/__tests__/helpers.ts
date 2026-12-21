import type { ResolvedBlock, ResolveResult } from "../types";

/** Top-level resolved blocks of one region. */
export function blocks(result: ResolveResult, regionId: string): ResolvedBlock[] {
  const region = result.regions.find((r) => r.id === regionId);
  if (!region) throw new Error(`no region ${regionId}`);
  return region.blocks;
}

/** Every top-level block across regions, in document order. */
export function allBlocks(result: ResolveResult): ResolvedBlock[] {
  return result.regions.flatMap((r) => r.blocks);
}
