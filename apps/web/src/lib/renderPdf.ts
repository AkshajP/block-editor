import type * as RenderPdf from "@block-editor/render-pdf";

/**
 * Load render-pdf at runtime from its bundled Node entry
 * (`@block-editor/render-pdf/node`, built by the package's `build`/`dev`
 * scripts).
 *
 * It renders with react-dom/server and drives Chromium, so it must stay out
 * of the route's RSC module graph. `serverExternalPackages` can't exempt a
 * pnpm workspace package (its realpath is outside node_modules), so the
 * ignore comments make this a plain Node `import()`. The bundled entry is
 * needed because Node can't load the package's TS/TSX sources directly.
 */
export function loadRenderPdf(): Promise<typeof RenderPdf> {
  return import(
    /* webpackIgnore: true */
    /* turbopackIgnore: true */
    "@block-editor/render-pdf/node"
  );
}

/** A PDF failure as a response: says plainly when Chromium isn't set up
 * (Puppeteer's own Chrome isn't installed in dev; set
 * PUPPETEER_EXECUTABLE_PATH), instead of an empty 500. */
export function pdfErrorResponse(error: unknown): Response {
  const message = error instanceof Error ? error.message : String(error);
  const noBrowser = /Could not find Chrome|Browser was not found|executablePath/i.test(message);
  console.error("[pdf]", message);
  return Response.json(
    noBrowser
      ? { error: "PDF rendering needs Chromium: set PUPPETEER_EXECUTABLE_PATH (e.g. to Google Chrome) and restart the server" }
      : { error: "PDF rendering failed" },
    { status: noBrowser ? 503 : 500 }
  );
}
