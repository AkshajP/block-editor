import type { Block } from "./types";

function isSection(b: Block): boolean {
  return b.type === "section";
}

/**
 * normalize(flatBlocks): builds a canonical tree from a flat array of
 * top-level blocks. Behavior: if a block already has a non-empty `children`
 * array (or is a block type without children, e.g. paragraph/code/etc.), it
 * is left untouched and recursively normalized. For a flat top-level array,
 * any block appearing after a `section` block and before the next sibling
 * `section` block (at the same top level) is nested under that section's
 * `children` (appended after whatever children it already had), recursively.
 * Blocks appearing before the first section remain at the top level.
 */
export function normalize(flatBlocks: Block[]): Block[] {
  const result: Block[] = [];
  let currentSection: Block | null = null;

  for (const block of flatBlocks) {
    const normalizedBlock = normalizeBlock(block);

    if (isSection(normalizedBlock)) {
      result.push(normalizedBlock);
      currentSection = normalizedBlock;
    } else if (currentSection) {
      (currentSection as any).children = [
        ...((currentSection as any).children ?? []),
        normalizedBlock,
      ];
    } else {
      result.push(normalizedBlock);
    }
  }

  return result;
}

function normalizeBlock(block: Block): Block {
  const anyBlock = block as any;
  if (Array.isArray(anyBlock.children)) {
    return {
      ...anyBlock,
      children: normalize(anyBlock.children),
    };
  }
  return block;
}
