import { facesFor, fontFaceCss } from "@block-editor/fonts";
import type { PageBorderSpec, PageSetup } from "@block-editor/template";
import type { ResolveResult } from "@block-editor/resolver";

/** Paper sizes in points (CSS `size` keywords). */
const PAPER: Record<PageSetup["size"], [number, number]> = {
  A4: [595.28, 841.89],
  Letter: [612, 792],
};

export function paperSize(size: PageSetup["size"]): { width: number; height: number } {
  const [width, height] = PAPER[size];
  return { width, height };
}

/**
 * Neutralise browser defaults so nothing but the template reaches the page:
 * block elements carry no margins, padding, font sizes or weights, list
 * markers (list items take the list's), or table spacing of their own. Author marks (strong, em, u, s,
 * code, sup, sub) keep their meaning; links keep only what the template
 * gives the surrounding text.
 */
export const RESET_CSS = `
html, body { margin: 0; padding: 0; }
[data-document-view] :where(div, section, nav, p, h1, h2, h3, h4, h5, h6, figure, figcaption, blockquote, pre, ul, ol, li, table, caption, thead, tbody, tr, th, td) {
  margin: 0; padding: 0; border: 0; font: inherit; color: inherit; text-align: inherit;
}
[data-document-view] :where(ul, ol) { list-style: none; }
[data-document-view] :where(table) { border-collapse: collapse; border-spacing: 0; }
[data-document-view] :where(th, td) { vertical-align: top; }
[data-document-view] :where(a) { color: inherit; text-decoration: none; }
[data-document-view] :where(abbr) { text-decoration: none; }
[data-document-view] :where(img) { display: block; max-width: 100%; }
[data-document-view] :where(pre) { white-space: pre-wrap; }
`;

/**
 * Layout mechanics that keep the template's intent across pages and in
 * generated text. Template literals ("1  Introduction") keep their spaces;
 * a paragraph continued on the next page doesn't indent its first line
 * again, and a justified paragraph cut at a page end stays justified.
 */
export const MECHANICS_CSS = `
[data-block-label], [data-generated-entry] > a, [data-band] [data-slot], [data-region-line] { white-space: pre-wrap; }
[data-document-view] [data-split-from] { text-indent: 0 !important; }
[data-document-view] [data-split-to][style*="text-align:justify"] { text-align-last: justify; }
[data-document-view] [data-asset-missing] { height: 96pt; border: 0.5pt dashed #9ca3af; }
[data-document-view] [data-line-image] { display: inline-block; vertical-align: top; }
`;

function pt(n: number): string {
  return `${Math.round(n * 100) / 100}pt`;
}

function borderCss(border: PageBorderSpec): string {
  const inset = pt(border.inset ?? 0);
  return `position: absolute; top: ${inset}; right: ${inset}; bottom: ${inset}; left: ${inset}; content: ""; pointer-events: none; border: ${pt(border.width)} ${border.style ?? "solid"} ${border.color ?? "currentColor"};`;
}

/** Font families the resolved document's styles name (`font` inside any
 * `style`, `frameStyle`, `labelStyle`, … object). */
export function usedFonts(result: ResolveResult): string[] {
  const found = new Set<string>();
  const walk = (value: unknown, inStyle: boolean) => {
    if (Array.isArray(value)) value.forEach((v) => walk(v, false));
    else if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) {
        if (inStyle && k === "font" && typeof v === "string") found.add(v);
        else walk(v, /style$/i.test(k));
      }
    }
  };
  walk(result, false);
  return [...found].sort();
}

/** `@font-face` rules for the bundled fonts the document uses; `url` maps a
 * face file to where the browser gets it. */
export function fontsCss(result: ResolveResult, url: (file: string) => string): string {
  return fontFaceCss(facesFor(usedFonts(result)), url);
}

/**
 * The paged stylesheet for a resolved document: page size and margins from
 * the template (mirrored inner/outer margins on facing pages), each
 * region's page border, and the layout mechanics of running headers and
 * footers. Bands are injected per page by the runtime (`runtime.ts`), which
 * also tags each page with `data-page-region`.
 */
export function pagedCss(result: ResolveResult): string {
  const { size, margins, facing } = result.page;
  const { width, height } = paperSize(size);
  const out: string[] = [RESET_CSS, MECHANICS_CSS];

  out.push(`@page { size: ${pt(width)} ${pt(height)}; margin: ${pt(margins.top)} ${pt(margins.outer)} ${pt(margins.bottom)} ${pt(margins.inner)}; }`);
  if (facing) {
    out.push(`@page :left { margin-left: ${pt(margins.outer)}; margin-right: ${pt(margins.inner)}; }`);
    out.push(`@page :right { margin-left: ${pt(margins.inner)}; margin-right: ${pt(margins.outer)}; }`);
  }

  for (const region of result.regions) {
    if (!region.border && !region.watermark) continue;
    const page = `.pagedjs_page[data-page-region="${region.id}"]:not(.pagedjs_blank_page)`;
    // A stacking context per sheet, so a watermark "behind" sits above the
    // paper but under the text.
    out.push(`${page} .pagedjs_sheet { position: relative; z-index: 0; }`);
    if (region.border) out.push(`${page} .pagedjs_sheet::after { ${borderCss(region.border)} }`);
  }

  // Watermarks, stamped per page by the runtime: items placed on the text
  // area (mirrored on facing left-hand pages), in paint order.
  out.push(`
[data-watermark] { position: absolute; top: ${pt(margins.top)}; right: ${pt(margins.outer)}; bottom: ${pt(margins.bottom)}; left: ${pt(margins.inner)}; pointer-events: none; }
[data-watermark="behind"] { z-index: -1; }
[data-watermark="front"] { z-index: 10; }
[data-watermark-item] { position: absolute; white-space: pre; text-align: center; }
[data-watermark-item] img { display: block; max-width: none; }
`);
  if (facing) out.push(`.pagedjs_left_page [data-watermark] { left: ${pt(margins.outer)}; right: ${pt(margins.inner)}; }`);

  // Running bands: three slots across the text width, the header resting on
  // the text block's top edge and the footer hanging from its bottom edge.
  out.push(`
.pagedjs_margin-top, .pagedjs_margin-bottom { position: relative; }
[data-band] { position: absolute; left: 0; right: 0; display: flex; }
[data-band="header"] { bottom: 0; align-items: flex-end; }
[data-band="footer"] { top: 0; align-items: flex-start; }
[data-band] > [data-slot] { flex: 1 1 0; }
[data-slot="left"] { text-align: left; }
[data-slot="center"] { text-align: center; }
[data-slot="right"] { text-align: right; }
`);

  return out.join("\n");
}

/** Screen-only chrome for the live preview: pages as sheets on a grey desk.
 * Never printed; not part of the document's presentation. */
export const PREVIEW_CSS = `
@media screen {
  html { background: #e5e7eb; }
  .pagedjs_pages { display: flex; flex-direction: column; align-items: center; gap: 16px; padding: 16px 0; }
  .pagedjs_page { background: #ffffff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2); }
}
`;
