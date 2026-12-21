import {
  applyPageMap,
  computePageMap,
  samePageMap,
  type PageLayout,
  type PageMap,
  type ResolveResult,
} from "@block-editor/resolver";

/** Renders one pass: lays out `result` and reports where everything landed. */
export type LayoutPass = (result: ResolveResult) => Promise<PageLayout>;

export interface PaginateResult {
  /** The result with page numbers filled in, as last rendered. */
  result: ResolveResult;
  map: PageMap;
  passes: number;
}

export const MAX_PASSES = 3;

/**
 * Pass 2: render, read each block's page, fill page numbers in, and render
 * again until the page map stops changing (filling numbers in can move
 * text), at most `MAX_PASSES` times; then a `PAGE_MAP_UNSTABLE` warning.
 * A document with nothing waiting on pages needs one pass. The last pass
 * rendered is always the returned `result`, so the caller only has to write
 * `map.pages` into the running bands.
 */
export async function paginate(pass1: ResolveResult, layout: LayoutPass): Promise<PaginateResult> {
  let current = pass1;
  let map = computePageMap(pass1.regions, await layout(current));
  let passes = 1;

  while (pass1.pageRefsPending.length > 0) {
    const next = applyPageMap(pass1, map);
    if (passes >= MAX_PASSES) {
      // `next` hasn't been laid out; report against what was.
      current = {
        ...current,
        diagnostics: [
          ...current.diagnostics,
          {
            severity: "warning",
            code: "PAGE_MAP_UNSTABLE",
            message: `Page numbers were still moving after ${MAX_PASSES} layout passes; some may be off by a page`,
          },
        ],
      };
      break;
    }
    current = next;
    const nextMap = computePageMap(pass1.regions, await layout(current));
    passes++;
    const stable = samePageMap(map, nextMap);
    map = nextMap;
    if (stable) break;
  }

  return { result: current, map, passes };
}
