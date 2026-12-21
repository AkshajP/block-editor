import type { ContentDoc, RegionContent } from "@block-editor/doc-model";
import type { RegionSpec, RunningSlotsSpec, TemplateSpec } from "@block-editor/template";
import { parseNumeral } from "./numerals";
import type { DiagnosticCode, ResolvedPageNumbering } from "./types";

type Report = (severity: "error" | "warning", code: DiagnosticCode, message: string, blockId?: string) => void;

/**
 * Map the content's regions onto the template's. A content region the
 * template doesn't declare — the document moved to a template with other
 * region ids, e.g. "prelims"/"main"/"end" → "front"/"body"/"back" — goes to
 * the first content region with its recorded role (or the role its id
 * names), else to the last content region. Content is never dropped.
 * Template regions hold no author blocks.
 */
export function layoutContent(
  content: ContentDoc,
  spec: TemplateSpec,
  report: Report
): Map<string, RegionContent> {
  const declared = new Map(spec.regions.map((r) => [r.id, r]));
  const contentRegions = spec.regions.filter((r) => r.kind === "content");
  const out = new Map<string, RegionContent>(spec.regions.map((r) => [r.id, { blocks: [] }]));

  for (const [id, region] of Object.entries(content.regions)) {
    const own = declared.get(id);
    if (own) {
      const target = out.get(id)!;
      if (region.pageStart !== undefined) target.pageStart = region.pageStart;
      if (own.kind === "template" && region.blocks.length > 0) {
        report(
          "warning",
          "TEMPLATE_REGION_CONTENT",
          `"${own.label}" is fixed by the template; its ${region.blocks.length} block(s) are not shown`
        );
        continue;
      }
      target.blocks.push(...region.blocks);
      continue;
    }

    if (region.blocks.length === 0) continue;
    const role = region.role ?? id;
    const byRole = contentRegions.find((r) => r.role === role);
    const fallback = byRole ?? contentRegions[contentRegions.length - 1];
    if (!fallback) continue; // validation guarantees a content region
    report(
      "warning",
      "REGION_REMAPPED",
      `This template has no "${id}" region; its blocks are shown in "${fallback.label}"`
    );
    out.get(fallback.id)!.blocks.push(...region.blocks);
  }
  return out;
}

export interface RehomeResult {
  content: ContentDoc;
  /** Regions whose blocks moved, and where. */
  moved: { from: string; to: string; blocks: number }[];
}

/**
 * Rewrite content into a template's regions, for a template switch: what
 * `layoutContent` does at resolve time, made permanent. Blocks of a region
 * the template doesn't declare, or declares as a template region, move to
 * the first content region with the region's role (recorded, else
 * declared, else the role its id names), else to the last content region,
 * after that region's own blocks. Every content region carries its role.
 * Blocks are never dropped. Pure.
 */
export function rehomeContent(content: ContentDoc, spec: TemplateSpec): RehomeResult {
  const declared = new Map(spec.regions.map((r) => [r.id, r]));
  const contentRegions = spec.regions.filter((r) => r.kind === "content");
  const regions = new Map<string, RegionContent>();
  const moved: RehomeResult["moved"] = [];

  for (const r of contentRegions) {
    const own = content.regions[r.id];
    regions.set(r.id, { ...(own ?? {}), blocks: [...(own?.blocks ?? [])], ...(r.role ? { role: r.role } : {}) });
  }

  for (const [id, region] of Object.entries(content.regions)) {
    const own = declared.get(id);
    if (own?.kind === "content") continue;
    if (own && region.pageStart !== undefined) regions.set(id, { blocks: [], pageStart: region.pageStart, ...(own.role ? { role: own.role } : {}) });
    if (region.blocks.length === 0) continue;
    const role = region.role ?? own?.role ?? id;
    const target = contentRegions.find((r) => r.role === role) ?? contentRegions[contentRegions.length - 1];
    if (!target) continue; // validation guarantees a content region
    regions.get(target.id)!.blocks.push(...region.blocks);
    moved.push({ from: id, to: target.id, blocks: region.blocks.length });
  }

  // Template order (Postgres jsonb doesn't keep key order; JSON exports do).
  const ordered = spec.regions.filter((r) => regions.has(r.id)).map((r) => [r.id, regions.get(r.id)!] as const);
  return { content: { ...content, regions: Object.fromEntries(ordered) }, moved };
}

/** A region's numbering with the author's override (if allowed) parsed in the
 * region's numeral style. */
export function pageNumberingFor(
  region: RegionSpec,
  pageStart: string | undefined,
  report: Report
): ResolvedPageNumbering | null {
  const numbering = region.pageNumbering;
  if (!numbering) {
    if (pageStart !== undefined) {
      report("warning", "PAGE_START_UNNUMBERED", `"${region.label}" pages aren't numbered; the start number "${pageStart}" is ignored`);
    }
    return null;
  }
  const fromTemplate: ResolvedPageNumbering = { numeral: numbering.numeral, start: numbering.start, startFrom: "template" };
  if (pageStart === undefined) return fromTemplate;
  if (numbering.authorOverride === false) {
    report("warning", "PAGE_START_LOCKED", `The template fixes where "${region.label}" numbering starts; "${pageStart}" is ignored`);
    return fromTemplate;
  }
  const value = parseNumeral(pageStart, numbering.numeral);
  if (value === null) {
    report("warning", "INVALID_PAGE_START", `"${pageStart}" isn't a page number; "${region.label}" uses the template's start`);
    return fromTemplate;
  }
  return { numeral: numbering.numeral, start: value, startFrom: "author" };
}

export function hasSlots(slots: RunningSlotsSpec | null | undefined): slots is RunningSlotsSpec {
  return !!slots && (!!slots.left?.length || !!slots.center?.length || !!slots.right?.length);
}
