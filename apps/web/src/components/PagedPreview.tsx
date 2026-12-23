"use client";

import { createIframeLayout, paginate } from "@block-editor/render-dom/paged";
import type { Diagnostic, ResolveResult } from "@block-editor/resolver";
import { type RefObject, useEffect, useImperativeHandle, useRef } from "react";

import { assetUrl } from "@/lib/assetClient";

const ASSETS = {
  polyfillSrc: "/vendor/paged.polyfill.js",
  fontUrl: (file: string) => `/vendor/fonts/${file}`,
  assetUrl,
};

function applyZoom(iframe: HTMLIFrameElement | null, zoom: number) {
  const root = iframe?.contentDocument?.documentElement;
  if (root) root.style.zoom = String(zoom);
}

export interface PreviewStatus {
  ready: boolean;
  pages: number;
  /** Pass-2 warnings (PAGE_MAP_UNSTABLE) from the last pagination. */
  warnings: Diagnostic[];
}

export interface PagedPreviewHandle {
  /** Scroll the preview to a block's first page position. */
  scrollToBlock(id: string): void;
}

/** What can be picked in the preview: template lines, running bands, blocks. */
const PICKABLE = "[data-region-line], [data-band], [data-block-id]";
const PICK_CSS =
  "[data-pick-hover]{outline:2px dashed #60a5fa;outline-offset:2px;cursor:pointer}" +
  "[data-picked]{outline:2px solid #2563eb;outline-offset:2px}";

/** Mark the elements matching `selector` as picked (all fragments of a
 * block split across pages). */
function markPicked(doc: Document | null | undefined, selector: string | null | undefined) {
  if (!doc) return;
  doc.querySelectorAll("[data-picked]").forEach((el) => el.removeAttribute("data-picked"));
  if (selector) doc.querySelectorAll(selector).forEach((el) => el.setAttribute("data-picked", ""));
}

/** Hover outlines and click-to-pick on a paginated document. */
function enablePicking(doc: Document, pick: (el: Element) => void) {
  const style = doc.createElement("style");
  style.textContent = PICK_CSS;
  doc.head.appendChild(style);
  let hovered: Element | null = null;
  doc.addEventListener("mouseover", (e) => {
    const el = (e.target as Element | null)?.closest?.(PICKABLE) ?? null;
    if (el === hovered) return;
    hovered?.removeAttribute("data-pick-hover");
    hovered = el;
    hovered?.setAttribute("data-pick-hover", "");
  });
  doc.addEventListener("mouseleave", () => {
    hovered?.removeAttribute("data-pick-hover");
    hovered = null;
  });
  doc.addEventListener("click", (e) => {
    const el = (e.target as Element | null)?.closest?.(PICKABLE);
    if (!el) return;
    e.preventDefault();
    pick(el);
  });
}

/**
 * The live, paginated preview: the same paged HTML the PDF is printed from,
 * paginated by Paged.js in an iframe, with pass 2 (page numbers) run here.
 * The iframe is hidden between passes so intermediate layouts don't flash.
 */
export function PagedPreview({
  doc,
  zoom = 1,
  onStatus,
  handle,
  onPick,
  picked,
}: {
  doc: ResolveResult;
  zoom?: number;
  onStatus?: (status: PreviewStatus) => void;
  handle?: RefObject<PagedPreviewHandle | null>;
  /** Makes the preview pickable: hover outlines, and clicks report the
   * template line, running band or block under the pointer. */
  onPick?: (el: Element) => void;
  /** A selector for what to outline as picked (kept across re-layouts). */
  picked?: string | null;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const zoomRef = useRef(zoom);
  const statusRef = useRef(onStatus);
  const pickRef = useRef(onPick);
  const pickedRef = useRef(picked);
  useEffect(() => {
    statusRef.current = onStatus;
    pickRef.current = onPick;
  }, [onStatus, onPick]);
  useEffect(() => {
    pickedRef.current = picked;
    markPicked(iframeRef.current?.contentDocument, picked);
  }, [picked]);

  useImperativeHandle(handle, () => ({
    scrollToBlock(id: string) {
      const el = iframeRef.current?.contentDocument?.querySelector(`[data-block-id="${CSS.escape(id)}"]`);
      el?.scrollIntoView({ block: "start", behavior: "smooth" });
    },
  }));

  useEffect(() => {
    zoomRef.current = zoom;
    applyZoom(iframeRef.current, zoom);
  }, [zoom]);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    let cancelled = false;
    const host = createIframeLayout(iframe, ASSETS);
    const scroll = iframe.contentWindow?.scrollY ?? 0;

    iframe.style.opacity = "0";
    statusRef.current?.({ ready: false, pages: 0, warnings: [] });
    paginate(doc, host.layout).then(({ result, map }) => {
      if (cancelled) return;
      host.applyPageLabels(map.pages);
      const pageDoc = iframe.contentDocument;
      if (pageDoc && pickRef.current) {
        enablePicking(pageDoc, (el) => pickRef.current?.(el));
        markPicked(pageDoc, pickedRef.current);
      }
      applyZoom(iframe, zoomRef.current);
      iframe.contentWindow?.scrollTo(0, scroll);
      iframe.style.opacity = "1";
      statusRef.current?.({
        ready: true,
        pages: map.pages.length,
        warnings: result.diagnostics.filter((d) => d.code === "PAGE_MAP_UNSTABLE"),
      });
    });

    return () => {
      cancelled = true;
      host.dispose();
    };
  }, [doc]);

  return <iframe ref={iframeRef} title="Document preview" className="h-full w-full border-0 transition-opacity" />;
}
