import { loadRenderPdf } from "@/lib/renderPdf";

/** The Paged.js polyfill for the live preview iframe: the same copy the PDF
 * renderer inlines, so the preview and the PDF paginate identically. */
export async function GET() {
  const { pagedPolyfillSource, PAGEDJS_VERSION } = await loadRenderPdf();
  return new Response(await pagedPolyfillSource(), {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      "X-Pagedjs-Version": PAGEDJS_VERSION,
    },
  });
}
