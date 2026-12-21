import { formatNumeral } from "./numerals";
import type {
  PageLayout,
  PageMap,
  ResolvedBlock,
  ResolvedInline,
  ResolvedRegion,
  ResolveResult,
} from "./types";

const UNRESOLVED = "??";

/**
 * Number the pages pagination produced (pass 2). Each region's numbering
 * starts on its first page: at the region's `start` (template default or the
 * author's override, already parsed in pass 1), or for `"continue"` one past
 * the last number shown before it (1 if none). Unnumbered regions show no
 * number and don't advance the count. A blank page (inserted to start a
 * region on a right-hand page) counts in its region but shows no number.
 *
 * Pure: the same layout always yields the same map, in browser and server.
 */
export function computePageMap(regions: ResolvedRegion[], layout: PageLayout): PageMap {
  const byId = new Map(regions.map((r) => [r.id, r]));
  const pages: (string | null)[] = [];
  let last = 0; // last value assigned on a numbered page
  let current: string | undefined;
  let next = 0;

  for (const page of layout.pages) {
    const numbering = byId.get(page.region)?.pageNumbering ?? null;
    if (page.region !== current) {
      current = page.region;
      if (numbering) next = numbering.start === "continue" ? last + 1 : numbering.start;
    }
    if (!numbering) {
      pages.push(null);
      continue;
    }
    last = next++;
    pages.push(page.blank ? null : formatNumeral(last, numbering.numeral));
  }

  const blocks: Record<string, string> = {};
  for (const [id, index] of Object.entries(layout.blocks)) {
    if (index >= 0 && index < pages.length) blocks[id] = pages[index] ?? "";
  }
  return { pages, blocks };
}

/** Whether two page maps would render identically (pass-2 convergence). */
export function samePageMap(a: PageMap, b: PageMap): boolean {
  if (a.pages.length !== b.pages.length || a.pages.some((p, i) => p !== b.pages[i])) return false;
  const keys = Object.keys(a.blocks);
  return keys.length === Object.keys(b.blocks).length && keys.every((k) => a.blocks[k] === b.blocks[k]);
}

function fillInlines(inlines: ResolvedInline[] | undefined, map: PageMap) {
  for (const inline of inlines ?? []) {
    if (inline.type === "ref" && inline.targetId && inline.runs?.some((r) => r.pageNumber)) {
      const page = map.blocks[inline.targetId] ?? UNRESOLVED;
      for (const run of inline.runs) if (run.pageNumber) run.text = page;
      inline.resolvedLabel = inline.runs.map((r) => r.text).join("");
    }
    if (inline.type === "footnote") fillInlines(inline.content, map);
  }
}

function fillBlocks(blocks: ResolvedBlock[], map: PageMap) {
  for (const block of blocks) {
    fillInlines(block.text, map);
    if (block.children) fillBlocks(block.children, map);
  }
}

/**
 * Fill a pass-1 result's page numbers from a page map: generated entries'
 * `pages` and `display: "page"` refs. Running header/footer placeholders stay
 * empty — they differ per page, so renderers fill them from `map.pages`.
 * Returns a new result; applying it again to the pass-1 result with another
 * map is always safe. Targets missing from the map show "??".
 */
export function applyPageMap(result: ResolveResult, map: PageMap): ResolveResult {
  const out = structuredClone(result);
  for (const page of out.generated) {
    for (const entry of page.entries) {
      if (entry.showPage) entry.pages = entry.pageKeys.map((k) => map.blocks[k] ?? UNRESOLVED);
    }
  }
  for (const region of out.regions) fillBlocks(region.blocks, map);
  out.diagnostics = out.diagnostics.filter((d) => d.code !== "PAGE_REF_PENDING");
  return out;
}
