import { familyOfFile } from "@block-editor/fonts";

import { loadRenderPdf } from "@/lib/renderPdf";

/** Bundled font files for the live preview iframe — the same files the PDF
 * embeds. Only registered face files are served. */
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!familyOfFile(file)) return new Response("not found", { status: 404 });
  const { readFontFile } = await loadRenderPdf();
  return new Response(new Uint8Array(await readFontFile(file)), {
    headers: { "Content-Type": "font/woff2", "Cache-Control": "public, max-age=31536000, immutable" },
  });
}
