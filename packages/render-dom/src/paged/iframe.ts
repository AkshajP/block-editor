import type { PageLayout, ResolveResult } from "@block-editor/resolver";
import { renderPagedHtml } from "./html";
import type { LayoutPass } from "./paginate";

type PagedWindow = Window & { __applyPageLabels?: (labels: (string | null)[]) => void };

export interface IframeLayout {
  /** One pagination pass in the iframe, for `paginate`. */
  layout: LayoutPass;
  /** Write the final page numbers into the running headers/footers. */
  applyPageLabels(labels: (string | null)[]): void;
  /** Stop waiting for a pass in flight (e.g. the document changed). */
  dispose(): void;
}

/**
 * Paginate in a same-origin iframe — the live preview's half of the one
 * paged pipeline (the PDF's is Puppeteer). Each pass loads the paged HTML as
 * the iframe's `srcdoc`, a fresh document, and resolves with the layout its
 * runtime posts back; a pass token keeps a late message from an earlier
 * pass from being taken for the current one.
 */
export function createIframeLayout(
  iframe: HTMLIFrameElement,
  assets: { polyfillSrc: string; fontUrl: (file: string) => string; assetUrl?: (assetId: string) => string | undefined }
): IframeLayout {
  let pass = 0;
  let stop = () => {};

  const layout = (result: ResolveResult) =>
    new Promise<PageLayout>((resolve) => {
      stop();
      const token = `pass-${++pass}`;
      const onMessage = (event: MessageEvent) => {
        if (event.source !== iframe.contentWindow) return;
        if (event.data?.type !== "paged:layout" || event.data.token !== token) return;
        stop();
        resolve(event.data.layout as PageLayout);
      };
      window.addEventListener("message", onMessage);
      stop = () => window.removeEventListener("message", onMessage);
      iframe.srcdoc = renderPagedHtml(result, {
        polyfill: { src: assets.polyfillSrc },
        // Paged.js resolves stylesheet url()s against the document's URL,
        // which for srcdoc is about:srcdoc; make font URLs absolute.
        fontUrl: (file) => new URL(assets.fontUrl(file), window.location.href).href,
        assetUrl: (id) => {
          const url = assets.assetUrl?.(id);
          return url ? new URL(url, window.location.href).href : undefined;
        },
        preview: true,
        token,
      });
    });

  return {
    layout,
    applyPageLabels: (labels) => (iframe.contentWindow as PagedWindow | null)?.__applyPageLabels?.(labels),
    dispose: () => stop(),
  };
}
