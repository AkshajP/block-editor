import type { Block, ContentDoc } from "./types";

type BlockType = Block["type"];

/** Every block type in the content model. */
export const BLOCK_TYPES = [
  "section",
  "paragraph",
  "list",
  "listItem",
  "figure",
  "table",
  "tableRow",
  "tableCell",
  "equation",
  "quote",
  "code",
  "field",
  "generated",
] as const satisfies readonly BlockType[];

// Compile-time check that BLOCK_TYPES lists every member of the Block union.
type _MissingBlockTypes = Exclude<BlockType, (typeof BLOCK_TYPES)[number]>;
const _blockTypesExhaustive: _MissingBlockTypes extends never ? true : never = true;
void _blockTypesExhaustive;

/** Content model rules (SCHEMA.md §2.4): which block types each parent —
 * a matter or a container block — may hold. */
export const ALLOWED_CHILDREN: Readonly<Record<string, readonly BlockType[]>> = {
  // Top level of any region. A template may narrow it per region (e.g. a
  // body region that holds only sections).
  region: ["section", "paragraph", "generated", "field", "figure", "table"],
  section: [
    "section",
    "paragraph",
    "list",
    "listItem",
    "figure",
    "table",
    "tableRow",
    "tableCell",
    "equation",
    "quote",
    "code",
    "field",
    // "generated" intentionally excluded: "any block except generated"
  ],
  list: ["listItem"],
  listItem: ["paragraph", "list"],
  table: ["tableRow"],
  tableRow: ["tableCell"],
  tableCell: ["paragraph", "list", "figure"],
};

export function validateContentTree(doc: ContentDoc): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const seenIds = new Map<string, number>();
  const seenLabelKeys = new Map<string, number>();

  function recordId(id: string) {
    seenIds.set(id, (seenIds.get(id) ?? 0) + 1);
  }

  function recordLabelKey(labelKey: string | undefined) {
    if (labelKey) {
      seenLabelKeys.set(labelKey, (seenLabelKeys.get(labelKey) ?? 0) + 1);
    }
  }

  function checkParentChild(parentKey: string, children: Block[], parentId: string) {
    const allowed = ALLOWED_CHILDREN[parentKey];
    if (!allowed) return;
    for (const child of children) {
      if (!allowed.includes(child.type)) {
        errors.push(
          `Invalid child type "${child.type}" (id=${child.id}) under parent "${parentKey}" (id=${parentId}). Allowed: ${allowed.join(", ")}`
        );
      }
    }
  }

  function walk(block: Block) {
    recordId(block.id);
    recordLabelKey((block.attrs as any)?.labelKey);

    const children = (block as any).children as Block[] | undefined;
    if (Array.isArray(children)) {
      checkParentChild(block.type, children, block.id);
      for (const child of children) {
        walk(child);
      }
    }
  }

  for (const [regionId, region] of Object.entries(doc.regions)) {
    checkParentChild("region", region.blocks, `<region ${regionId}>`);
    for (const block of region.blocks) walk(block);
  }

  for (const [id, count] of seenIds) {
    if (count > 1) {
      errors.push(`Duplicate block id: "${id}" appears ${count} times`);
    }
  }

  for (const [labelKey, count] of seenLabelKeys) {
    if (count > 1) {
      errors.push(`Duplicate labelKey: "${labelKey}" appears ${count} times`);
    }
  }

  return { valid: errors.length === 0, errors };
}
