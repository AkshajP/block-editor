import {
  ALLOWED_CHILDREN,
  type Block,
  type BlockId,
  BlockSchema,
  type ContentDoc,
  type Inline,
  type RegionContent,
} from "@block-editor/doc-model";
import { createBlock, paletteOf } from "./authoring";
import { sectionItemAt, sectionVariantAt } from "./levels";
import { INSERTABLE_TYPES, type InsertableType, type PaletteEntry, type SkeletonEntry, type TemplateSpec } from "./types";

/** Base types whose blocks have a title a skeleton entry can fix. */
const TITLED: readonly string[] = ["section", "figure", "table"];

type SkeletonSpec = Pick<TemplateSpec, "authoring" | "skeleton" | "regions">;

/** The palette entry a skeleton entry builds from. Without an authoring
 * palette, `palette` names an insertable base type. */
export function skeletonPaletteEntry(spec: Pick<TemplateSpec, "authoring">, entry: SkeletonEntry): PaletteEntry | undefined {
  const palette = paletteOf(spec);
  if (palette) return palette.find((p) => p.key === entry.palette)?.entry;
  return (INSERTABLE_TYPES as readonly string[]).includes(entry.palette)
    ? { label: entry.palette, base: entry.palette as InsertableType }
    : undefined;
}

function attrsOf(block: Block): Record<string, unknown> {
  return (block as { attrs: Record<string, unknown> }).attrs;
}

/** A block title's text, atoms ignored. */
export function plainTitle(block: Block): string {
  const title = attrsOf(block).title;
  if (!Array.isArray(title)) return "";
  return (title as Inline[]).map((i) => ("text" in i ? i.text : "")).join("");
}

/** A new block for a skeleton entry: built from its palette entry, carrying
 * the slot and the fixed title. */
export function skeletonBlock(spec: Pick<TemplateSpec, "authoring">, entry: SkeletonEntry, newId: () => BlockId): Block {
  const paletteEntry = skeletonPaletteEntry(spec, entry);
  if (!paletteEntry) throw new Error(`Skeleton slot "${entry.slot}" names unknown palette entry "${entry.palette}"`);
  const block = paletteOf(spec)
    ? createBlock(spec, entry.palette, newId)
    : createBlock({ authoring: { palette: { [entry.palette]: paletteEntry } } }, entry.palette, newId);
  const attrs = { ...attrsOf(block), slot: entry.slot, ...(entry.title !== undefined ? { title: [{ text: entry.title }] } : {}) };
  return { ...block, attrs } as Block;
}

/** Every block in the content carrying a slot, by slot (any depth, any
 * region), with where it sits. */
function slotted(content: ContentDoc): Map<string, Placed[]> {
  const out = new Map<string, Placed[]>();
  const visit = (blocks: Block[], region: string, depth: number) => {
    for (const b of blocks) {
      const own = b.type === "section" ? depth + 1 : depth;
      const slot = attrsOf(b).slot;
      if (typeof slot === "string") out.set(slot, [...(out.get(slot) ?? []), { block: b, region, depth: own }]);
      const children = (b as { children?: Block[] }).children;
      if (children) visit(children, region, own);
    }
  };
  for (const [id, region] of Object.entries(content.regions)) visit(region.blocks, id, 0);
  return out;
}

interface Placed {
  block: Block;
  region: string;
  /** Section depth (1 for a top-level section). */
  depth: number;
}

/** Whether a block is the palette entry's kind. A section's variant comes
 * from where it sits (its region's `levels`), not from the block. */
function matchesKind(spec: KindSpec, placed: Placed, paletteEntry: PaletteEntry): boolean {
  const { block } = placed;
  if (block.type !== paletteEntry.base) return false;
  const variant = block.type === "section" ? sectionVariantAt(spec, placed.region, placed.depth) : attrsOf(block).variant;
  return variant === paletteEntry.variant;
}

type KindSpec = Pick<TemplateSpec, "authoring" | "regions">;

export interface ProvisionResult {
  content: ContentDoc;
  /** Slots that got a new block. */
  added: string[];
  /** Slots stamped onto an existing block with the same kind and title. */
  adopted: string[];
}

/**
 * Add the template's locked skeleton to a document's content: every slot
 * not already present gets a block in its region. An existing unslotted
 * top-level block of the same kind and title (case-insensitive) is adopted
 * instead of duplicated, e.g. an "Acknowledgements" section written under
 * another template. New blocks go after the slot before them in the same
 * region, so skeleton order holds. Pure; the input isn't modified.
 */
export function provisionSkeleton(content: ContentDoc, spec: SkeletonSpec, newId: () => BlockId): ProvisionResult {
  const entries = spec.skeleton ?? [];
  const present = slotted(content);
  const regions: Record<string, RegionContent> = { ...content.regions };
  const added: string[] = [];
  const adopted: string[] = [];

  const byRegion = new Map<string, SkeletonEntry[]>();
  for (const entry of entries) byRegion.set(entry.region, [...(byRegion.get(entry.region) ?? []), entry]);

  for (const [regionId, list] of byRegion) {
    const regionSpec = spec.regions.find((r) => r.id === regionId);
    const existing = regions[regionId];
    const blocks = [...(existing?.blocks ?? [])];
    let cursor = 0;
    let changed = false;

    for (const entry of list) {
      const at = blocks.findIndex((b) => attrsOf(b).slot === entry.slot);
      if (at >= 0) {
        cursor = at + 1;
        continue;
      }
      if (present.has(entry.slot)) continue; // elsewhere in the document
      const paletteEntry = skeletonPaletteEntry(spec, entry);
      if (!paletteEntry) continue;

      const wanted = entry.title?.trim().toLowerCase();
      const match =
        wanted === undefined
          ? -1
          : blocks.findIndex(
              (b) =>
                attrsOf(b).slot === undefined &&
                matchesKind(spec, { block: b, region: regionId, depth: 1 }, paletteEntry) &&
                plainTitle(b).trim().toLowerCase() === wanted
            );
      if (match >= 0) {
        blocks[match] = { ...blocks[match], attrs: { ...attrsOf(blocks[match]), slot: entry.slot, title: [{ text: entry.title! }] } } as Block;
        adopted.push(entry.slot);
        cursor = match + 1;
      } else {
        blocks.splice(cursor, 0, skeletonBlock(spec, entry, newId));
        added.push(entry.slot);
        cursor += 1;
      }
      changed = true;
    }

    if (changed) {
      regions[regionId] = {
        ...(existing ?? {}),
        ...(regionSpec?.role && !existing?.role ? { role: regionSpec.role } : {}),
        blocks,
      };
    }
  }

  return { content: added.length || adopted.length ? { ...content, regions } : content, added, adopted };
}

export interface SkeletonProblem {
  slot: string;
  problem: "missing" | "duplicate" | "type" | "title";
  message: string;
}

/** Ways the content breaks the template's locked skeleton. Slots the
 * template doesn't declare are ignored. */
export function skeletonProblems(content: ContentDoc, spec: Pick<TemplateSpec, "authoring" | "skeleton" | "regions">): SkeletonProblem[] {
  const present = slotted(content);
  const problems: SkeletonProblem[] = [];
  for (const entry of spec.skeleton ?? []) {
    const paletteEntry = skeletonPaletteEntry(spec, entry);
    const name = `"${entry.title ?? paletteEntry?.label ?? entry.slot}"`;
    const blocks = present.get(entry.slot) ?? [];
    if (blocks.length === 0) {
      problems.push({ slot: entry.slot, problem: "missing", message: `${name} is required by the template and can't be removed` });
      continue;
    }
    if (blocks.length > 1) {
      problems.push({ slot: entry.slot, problem: "duplicate", message: `${name} appears ${blocks.length} times; it's provisioned once` });
    }
    const placed = blocks[0];
    if (paletteEntry && !matchesKind(spec, placed, paletteEntry)) {
      problems.push({ slot: entry.slot, problem: "type", message: `${name} must stay a ${paletteEntry.label} block` });
    }
    if (entry.title !== undefined && plainTitle(placed.block) !== entry.title) {
      problems.push({ slot: entry.slot, problem: "title", message: `${name} is titled by the template` });
    }
  }
  return problems;
}

/** Publish-time checks for `skeleton` (flattened spec). */
export function validateSkeleton(spec: TemplateSpec): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  let n = 0;
  const newId = () => `blk_skel${n++}` as BlockId;

  (spec.skeleton ?? []).forEach((entry, i) => {
    const where = `skeleton[${i}] ("${entry.slot}")`;
    if (seen.has(entry.slot)) errors.push(`${where}: slot names must be unique`);
    seen.add(entry.slot);

    const region = spec.regions.find((r) => r.id === entry.region);
    if (!region) errors.push(`${where} is in undeclared region "${entry.region}"`);
    else if (region.kind !== "content") errors.push(`${where} is in "${entry.region}", which is a template region`);

    const paletteEntry = skeletonPaletteEntry(spec, entry);
    if (!paletteEntry) {
      errors.push(`${where} names unknown palette entry "${entry.palette}"`);
      return;
    }
    if (entry.title !== undefined && !TITLED.includes(paletteEntry.base)) {
      errors.push(`${where} sets a title, but ${paletteEntry.base} blocks have none`);
    }
    if (region && !(ALLOWED_CHILDREN.region ?? []).includes(paletteEntry.base)) {
      errors.push(`${where}: ${paletteEntry.base} can't sit at a region's top level`);
    }
    if (region?.topLevel && !region.topLevel.includes(paletteEntry.base)) {
      errors.push(`${where}: "${region.id}" allows only ${region.topLevel.join(", ")} at its top level`);
    }
    if (region && paletteEntry.base === "section" && paletteOf(spec)) {
      const top = sectionItemAt(spec, region.id, 1);
      if (top?.key !== entry.palette) {
        errors.push(`${where}: a top-level section in "${region.id}" is ${top ? `"${top.key}"` : "no palette entry"}, not "${entry.palette}"`);
      }
    }
    try {
      const parsed = BlockSchema.safeParse(skeletonBlock(spec, entry, newId));
      if (!parsed.success) {
        errors.push(`${where} creates an invalid block: ${parsed.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ")}`);
      }
    } catch (e) {
      errors.push(`${where}: ${(e as Error).message}`);
    }
  });
  return errors;
}
