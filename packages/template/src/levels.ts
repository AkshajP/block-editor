import type { Block, ContentDoc, RegionContent } from "@block-editor/doc-model";

import { type PaletteItem, paletteOf } from "./authoring";
import type { AuthoringSpec, RegionSpec } from "./types";

/** The deepest heading level (h1–h6); `levels` can't go past it. */
export const MAX_SECTION_LEVEL = 6;

type LevelSpec = { authoring?: AuthoringSpec; regions: Pick<RegionSpec, "id" | "levels">[] };

/** The palette entry for plain sections: base "section", no variant. */
export function plainSectionItem(palette: PaletteItem[]): PaletteItem | undefined {
  return palette.find((p) => p.entry.base === "section" && p.entry.variant === undefined);
}

/**
 * The palette entry a section is, from where it sits: the region's `levels`
 * at its depth (1-based), else the plain section entry. `undefined` when the
 * template has no palette, or no entry fits (e.g. the plain one is removed).
 */
export function sectionItemAt(spec: LevelSpec, regionId: string, depth: number): PaletteItem | undefined {
  const palette = paletteOf(spec);
  if (!palette) return undefined;
  const key = spec.regions.find((r) => r.id === regionId)?.levels?.[depth - 1];
  return key !== undefined ? palette.find((p) => p.key === key) : plainSectionItem(palette);
}

/** The variant a section at `depth` in `regionId` gets (none for plain levels). */
export function sectionVariantAt(spec: LevelSpec, regionId: string, depth: number): string | undefined {
  return sectionItemAt(spec, regionId, depth)?.entry.variant;
}

function typeBlock(block: Block, spec: LevelSpec, regionId: string, depth: number): Block {
  if (block.type !== "section") return block;
  const variant = sectionVariantAt(spec, regionId, depth);
  const { variant: stored, ...rest } = block.attrs as typeof block.attrs & { variant?: string };
  const children = block.children.map((c) => typeBlock(c, spec, regionId, depth + 1));
  const same = stored === variant && children.every((c, i) => c === block.children[i]);
  if (same) return block;
  return { ...block, attrs: variant ? { ...rest, variant } : rest, children } as Block;
}

/**
 * Sections typed by position: each section's `attrs.variant` set from its
 * region's `levels` (and removed at plain levels), so rules, counters and
 * palette matching see `section#chapter` as they would a stored variant.
 * Region ids are template region ids (after layout). Pure; unchanged
 * regions keep their identity.
 */
export function typeSections(content: ContentDoc, spec: LevelSpec): ContentDoc {
  let changed = false;
  const regions: Record<string, RegionContent> = {};
  for (const [id, region] of Object.entries(content.regions)) {
    const blocks = region.blocks.map((b) => typeBlock(b, spec, id, 1));
    const same = blocks.every((b, i) => b === region.blocks[i]);
    regions[id] = same ? region : { ...region, blocks };
    changed ||= !same;
  }
  return changed ? { ...content, regions } : content;
}

/** What a template change does to sections' types: how many sections
 * that are one entry (by label) under the old template are another under
 * the new one, e.g. `{ from: "Chapter", to: "Heading", count: 3 }` when a
 * new template puts Part at level 1. `after` is the content as the new
 * template holds it (after rehoming); sections are matched by id. */
export function sectionTypeChanges(
  before: ContentDoc,
  beforeSpec: LevelSpec,
  after: ContentDoc,
  afterSpec: LevelSpec
): { from: string; to: string; count: number }[] {
  const labels = (content: ContentDoc, spec: LevelSpec) => {
    const out = new Map<string, string>();
    const visit = (blocks: Block[], region: string, depth: number) => {
      for (const b of blocks) {
        if (b.type !== "section") continue;
        out.set(b.id, sectionItemAt(spec, region, depth)?.entry.label ?? "Section");
        visit(b.children, region, depth + 1);
      }
    };
    for (const [id, region] of Object.entries(content.regions)) visit(region.blocks, id, 1);
    return out;
  };
  const was = labels(before, beforeSpec);
  const counts = new Map<string, { from: string; to: string; count: number }>();
  for (const [id, to] of labels(after, afterSpec)) {
    const from = was.get(id);
    if (from === undefined || from === to) continue;
    const key = `${from}\u0000${to}`;
    const entry = counts.get(key) ?? { from, to, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
  }
  return [...counts.values()];
}

/** Publish-time checks for regions' `levels` (flattened spec). */
export function validateLevels(spec: LevelSpec & { regions: Pick<RegionSpec, "id" | "kind" | "levels">[] }): string[] {
  const errors: string[] = [];
  const palette = paletteOf(spec);
  const placed = new Set<string>();
  for (const region of spec.regions) {
    if (!region.levels) continue;
    const where = `regions.${region.id}.levels`;
    if (region.kind === "template") {
      errors.push(`${where}: template regions hold no author blocks`);
      continue;
    }
    if (!palette) {
      errors.push(`${where} names palette entries, but the template has no authoring palette`);
      continue;
    }
    if (region.levels.length > MAX_SECTION_LEVEL) errors.push(`${where} goes past level ${MAX_SECTION_LEVEL}`);
    const seen = new Set<string>();
    region.levels.forEach((key, i) => {
      const item = palette.find((p) => p.key === key);
      if (!item) errors.push(`${where}[${i}] references unknown palette entry "${key}"`);
      else if (item.entry.base !== "section") errors.push(`${where}[${i}]: "${key}" is a ${item.entry.base}, not a section`);
      if (seen.has(key)) errors.push(`${where}: "${key}" is at more than one level`);
      seen.add(key);
      placed.add(key);
    });
  }
  // A section variant only exists where a region's levels put it.
  for (const { key, entry } of palette ?? []) {
    if (entry.base === "section" && entry.variant !== undefined && !placed.has(key)) {
      errors.push(`authoring.palette.${key} is a section variant, but no region's levels place it`);
    }
  }
  return errors;
}
