import type { PageLayout, PageMap, ResolveResult } from "@block-editor/resolver";
import { facesFor } from "@block-editor/fonts";
import { fontDataUrl, FONTS_VERSION } from "@block-editor/fonts/node";
import { paginate, renderPagedHtml, usedAssets, usedFonts } from "@block-editor/render-dom/paged";
import { PAGEDJS_VERSION, pagedPolyfillSource } from "./polyfill";

export interface RenderToPdfResult {
  bytes: Uint8Array;
  /** Paginator, fonts and browser that produced `bytes`, for reproducibility. */
  engineVersion: string;
  /** The result as printed: page numbers filled in, plus any
   * `PAGE_MAP_UNSTABLE` warning. */
  result: ResolveResult;
  map: PageMap;
}

export interface RenderToPdfOptions {
  /** The bytes of an uploaded image, embedded as a data URL so the HTML is
   * self-contained. Undefined: not available (a placeholder prints). */
  loadAsset?: (assetId: string) => Promise<{ mime: string; bytes: Uint8Array } | undefined>;
}

const LAYOUT_TIMEOUT_MS = 60_000;

/**
 * Print a resolved document to PDF in headless Chromium: the same paged
 * HTML the live preview shows, paginated by Paged.js, with pass 2 (page
 * numbers) run to a fixed point before printing.
 *
 * Puppeteer finds Chromium as usual; set `PUPPETEER_EXECUTABLE_PATH` to use
 * an installed browser. Page scripts are evaluated as strings so bundler
 * helpers never leak into the page.
 */
export async function renderToPdf(pass1: ResolveResult, options: RenderToPdfOptions = {}): Promise<RenderToPdfResult> {
  const { default: puppeteer } = await import("puppeteer");
  const polyfill = { inline: await pagedPolyfillSource() };
  // Embed the fonts the document uses, so the HTML is self-contained and the
  // PDF never depends on the machine's fonts.
  const faces = facesFor(usedFonts(pass1));
  const dataUrls = new Map(await Promise.all(faces.map(async (f) => [f.file, await fontDataUrl(f.file)] as const)));
  const fontUrl = (file: string) => dataUrls.get(file) ?? "";
  const assets = new Map<string, string>();
  if (options.loadAsset)
    for (const id of usedAssets(pass1)) {
      const asset = await options.loadAsset(id);
      if (asset) assets.set(id, `data:${asset.mime};base64,${Buffer.from(asset.bytes).toString("base64")}`);
    }
  const assetUrl = (id: string) => assets.get(id);

  const browser = await puppeteer.launch({ headless: true });
  try {
    // A fresh page per pass: setContent rewrites the document but keeps the
    // window, so a previous pass's layout would still be there to read.
    let page = await browser.newPage();
    const { result, map } = await paginate(pass1, async (current) => {
      await page.close();
      page = await browser.newPage();
      await page.setContent(renderPagedHtml(current, { polyfill, fontUrl, assetUrl }), { waitUntil: "load" });
      await page.waitForFunction("!!window.__pagedLayout", { timeout: LAYOUT_TIMEOUT_MS });
      return (await page.evaluate("window.__pagedLayout")) as PageLayout;
    });
    await page.evaluate(`window.__applyPageLabels(${JSON.stringify(map.pages)})`);
    // Watermark images are stamped onto pages after layout; let them decode.
    await page.waitForFunction("Array.prototype.every.call(document.images, function (i) { return i.complete; })", { timeout: LAYOUT_TIMEOUT_MS });
    const bytes = await page.pdf({ printBackground: true, preferCSSPageSize: true });
    return { bytes, engineVersion: `pagedjs/${PAGEDJS_VERSION} fonts/${FONTS_VERSION} ${await browser.version()}`, result, map };
  } finally {
    await browser.close();
  }
}
