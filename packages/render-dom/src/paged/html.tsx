import { renderToStaticMarkup } from "react-dom/server";
import type { ResolvedRegion, ResolvedSlots, ResolvedWatermark, ResolveResult } from "@block-editor/resolver";
import type { AssetUrl } from "../AssetContext";
import { DocumentView } from "../DocumentView";
import { RunsRenderer } from "../RunsRenderer";
import { styleToCss } from "../styleToCss";
import { watermarkItemCss } from "../watermark";
import { fontsCss, pagedCss, paperSize, PREVIEW_CSS } from "./css";
import { PAGED_RUNTIME } from "./runtime";

/** A region's running header or footer, as the band the runtime clones into
 * every page's margin. Only `pageNumber` runs differ from page to page. */
function Band({ kind, region, slots }: { kind: "header" | "footer"; region: string; slots: ResolvedSlots }) {
  return (
    <template data-band={kind} data-region={region}>
      <div data-band={kind} style={styleToCss(slots.style)}>
        {(["left", "center", "right"] as const).map((side) => (
          <div key={side} data-slot={side}>
            <RunsRenderer runs={slots[side]} />
          </div>
        ))}
      </div>
    </template>
  );
}

function Bands({ regions }: { regions: ResolvedRegion[] }) {
  return (
    <>
      {regions.flatMap((r) => [
        r.header ? <Band key={`${r.id}-h`} kind="header" region={r.id} slots={r.header} /> : null,
        r.footer ? <Band key={`${r.id}-f`} kind="footer" region={r.id} slots={r.footer} /> : null,
      ])}
    </>
  );
}

/** A region's watermark, which the runtime stamps on each of its pages: its
 * items in paint order, behind the text or in front of it. */
function Watermark({ region, mark, pageWidth, assetUrl }: { region: string; mark: ResolvedWatermark; pageWidth: number; assetUrl?: AssetUrl }) {
  const layer = (which: "behind" | "front") => {
    const items = mark.items.filter((i) => i.layer === which);
    if (!items.length) return null;
    return (
      <div data-watermark={which}>
        {items.map((item, i) => {
          const src = item.image ? assetUrl?.(item.image.assetId) : undefined;
          if (item.image && !src) return null;
          return (
            <div key={i} data-watermark-item="" style={watermarkItemCss(item)}>
              {src ? <img src={src} alt="" style={{ width: `${Math.round(pageWidth * item.image!.width) / 100}pt` }} /> : <div style={styleToCss(item.style)}>{item.text}</div>}
            </div>
          );
        })}
      </div>
    );
  };
  return (
    <template data-watermark-for={region}>
      {layer("behind")}
      {layer("front")}
    </template>
  );
}

function Watermarks({ result, assetUrl }: { result: ResolveResult; assetUrl?: AssetUrl }) {
  const { width } = paperSize(result.page.size);
  return <>{result.regions.map((r) => (r.watermark ? <Watermark key={r.id} region={r.id} mark={r.watermark} pageWidth={width} assetUrl={assetUrl} /> : null))}</>;
}

export interface PagedHtmlOptions {
  /** The Paged.js polyfill: a script URL (preview) or its source (PDF). */
  polyfill: { src: string } | { inline: string };
  /** Where the browser gets a bundled font file (@block-editor/fonts): a
   * served path (preview) or a data URL (PDF, self-contained). */
  fontUrl: (file: string) => string;
  /** Where the browser gets an uploaded image (figures, watermarks): a
   * served URL (preview) or a data URL (PDF). */
  assetUrl?: AssetUrl;
  /** Add the screen-only preview chrome (sheets on a grey background). */
  preview?: boolean;
  /** Echoed in the runtime's `paged:layout` message, so a host rendering
   * pass after pass can tell which pass a layout belongs to. */
  token?: string;
}

function inlineScript(source: string): string {
  // A literal "</script" would end the element early.
  return `<script>${source.replace(/<\/script/gi, "<\\/script")}</script>`;
}

/**
 * The one paged HTML document behind both the PDF and the live preview: the
 * rendered content, the template's fonts and page CSS, the running bands,
 * and the runtime that reports the page layout. Paged.js loads every
 * declared font before it lays anything out. Pagination happens in the browser
 * (Paged.js), so the preview and the PDF can't drift apart.
 */
export function renderPagedHtml(result: ResolveResult, options: PagedHtmlOptions): string {
  const body = renderToStaticMarkup(<DocumentView doc={result} assetUrl={options.assetUrl} />);
  const bands = renderToStaticMarkup(
    <>
      <Bands regions={result.regions} />
      <Watermarks result={result} assetUrl={options.assetUrl} />
    </>
  );
  // Paged.js drops screen rules from the sheets it processes, so the
  // preview chrome is a sheet it leaves alone.
  const chrome = options.preview ? `<style data-pagedjs-ignore>${PREVIEW_CSS}</style>` : "";
  const polyfill =
    "src" in options.polyfill
      ? `<script src="${options.polyfill.src.replace(/"/g, "&quot;")}"></script>`
      : inlineScript(options.polyfill.inline);
  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8" />` +
    `<style>${fontsCss(result, options.fontUrl)}\n${pagedCss(result)}</style>${chrome}${bands}` +
    inlineScript(`window.__pagedToken = ${JSON.stringify(options.token ?? null)};`) +
    `${inlineScript(PAGED_RUNTIME)}${polyfill}` +
    `</head><body>${body}</body></html>`
  );
}
