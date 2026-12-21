"use client";

import { type BlockId, emptyContentDoc } from "@block-editor/doc-model";
import { type Diagnostic, resolve, type ResolveResult } from "@block-editor/resolver";
import { provisionSkeleton, type TemplateSpec, TemplateSpecSchema } from "@block-editor/template";
import { ArrowUpRight, Maximize2, MousePointerClick, X, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { PagedPreview, type PreviewStatus } from "@/components/PagedPreview";
import { DEV_CONTENT, DEV_FIELDS } from "@/editor/devFixture";

import { Select } from "./controls";
import { sampleFieldValues } from "./model";
import { describePick, type Pick, type PickSource,pickSourceOf } from "./pick";

const SAMPLES = {
  report: { label: "Sample: built-in (report)", content: DEV_CONTENT },
  empty: { label: "Sample: new document", content: emptyContentDoc() },
} as const;
type SampleId = keyof typeof SAMPLES;

function safeDescribe(source: PickSource, spec: TemplateSpec, doc: ResolveResult | null): Pick | null {
  try {
    return describePick(source, spec, doc);
  } catch {
    return null;
  }
}

/**
 * The effective spec applied to a sample document, through the same paged
 * pipeline as the editor's preview and the PDF. A spec that doesn't parse
 * keeps the last good preview. Clicking a line, header, footer or block
 * shows which parts of the spec make it, and jumps to them.
 */
export function StudioPreview({
  flat,
  onDiagnostics,
  onJump,
  highlight,
}: {
  flat: TemplateSpec;
  onDiagnostics?: (d: Diagnostic[]) => void;
  /** Go to a JSON Pointer in the spec. */
  onJump?: (pointer: string) => void;
  /** Outline this (e.g. the line under the JSON cursor) when nothing is picked. */
  highlight?: string | null;
}) {
  const [sample, setSample] = useState<SampleId>("report");
  const [settled, setSettled] = useState(flat);
  useEffect(() => {
    const t = setTimeout(() => setSettled(flat), 500);
    return () => clearTimeout(t);
  }, [flat]);

  const attempt = useMemo((): { doc: ResolveResult | null; error: string | null } => {
    if (!TemplateSpecSchema.safeParse(settled).success) return { doc: null, error: "The spec has schema errors; showing the last valid preview." };
    try {
      let n = 0;
      const { content } = provisionSkeleton(SAMPLES[sample].content, settled, () => `blk_sample${n++}` as BlockId);
      return { doc: resolve(content, sampleFieldValues(settled.fields, DEV_FIELDS), settled), error: null };
    } catch (e) {
      return { doc: null, error: `The preview failed: ${(e as Error).message}` };
    }
  }, [settled, sample]);
  const [lastGood, setLastGood] = useState<ResolveResult | null>(null);
  if (attempt.doc && attempt.doc !== lastGood) setLastGood(attempt.doc);
  const doc = attempt.doc ?? lastGood;
  const error = attempt.error;

  const report = useRef(onDiagnostics);
  useEffect(() => {
    report.current = onDiagnostics;
  }, [onDiagnostics]);
  useEffect(() => {
    if (attempt.doc) report.current?.(attempt.doc.diagnostics);
  }, [attempt]);

  // What's picked is kept as its source, so the description follows edits.
  const [source, setSource] = useState<PickSource | null>(null);
  const pick: Pick | null = useMemo(() => (source ? safeDescribe(source, flat, doc) : null), [source, flat, doc]);

  const [zoom, setZoom] = useState(0.6);
  const [status, setStatus] = useState<PreviewStatus>({ ready: false, pages: 0, warnings: [] });
  const pane = useRef<HTMLDivElement>(null);

  return (
    <section ref={pane} className="flex min-h-0 flex-1 flex-col bg-neutral-100" aria-label="Preview" data-studio-preview="">
      <div className="flex items-center gap-2 border-b bg-white px-3 py-2">
        <h2 className="text-sm font-semibold">Preview</h2>
        <Select className="ml-auto h-7 w-52 text-xs" value={sample} options={Object.entries(SAMPLES).map(([value, s]) => ({ value: value as SampleId, label: s.label }))} onChange={(s) => s && setSample(s)} aria-label="Sample document" />
        <button type="button" className="rounded p-1 text-neutral-500 hover:bg-neutral-100" aria-label="Fullscreen" onClick={() => pane.current?.requestFullscreen()}>
          <Maximize2 className="size-4" />
        </button>
      </div>
      {pick ? (
        <div className="flex flex-col gap-1.5 border-b bg-blue-50/60 px-3 py-2" data-pick-panel="">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium" data-pick-title="">
                {pick.title}
              </div>
              {pick.subtitle && <div className="truncate text-xs text-neutral-500">{pick.subtitle}</div>}
            </div>
            <button type="button" className="rounded p-0.5 text-neutral-400 hover:bg-white hover:text-neutral-700" aria-label="Clear selection" onClick={() => setSource(null)}>
              <X className="size-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1">
            {pick.targets.map((t) => (
              <button
                key={t.pointer}
                type="button"
                data-pick-target={t.pointer}
                title={t.detail ? `${t.pointer} — ${t.detail}` : t.pointer}
                className="inline-flex items-center gap-1 rounded border border-blue-200 bg-white px-1.5 py-0.5 text-xs text-blue-800 hover:bg-blue-100"
                onClick={() => onJump?.(t.pointer)}
              >
                {t.label}
                <ArrowUpRight className="size-3" />
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 border-b bg-white px-3 py-1.5 text-xs text-neutral-500">
          <MousePointerClick className="size-3.5" /> Click anything in the preview to find what makes it.
        </div>
      )}
      {error && <div className="border-b bg-amber-50 px-3 py-1.5 text-xs text-amber-900">{error}</div>}
      <div className="min-h-0 flex-1">
        {doc ? (
          <PagedPreview
            doc={doc}
            zoom={zoom}
            onStatus={setStatus}
            onPick={(el) => {
              const src = pickSourceOf(el);
              setSource(src);
              // Jump straight to the thing itself; the panel offers the rest.
              const first = src && safeDescribe(src, flat, doc)?.targets[0];
              if (first) onJump?.(first.pointer);
            }}
            picked={pick?.selector ?? highlight ?? null}
          />
        ) : (
          <div className="p-6 text-sm text-neutral-500">Fix the spec’s schema errors to see a preview.</div>
        )}
      </div>
      <div className="flex items-center gap-2 border-t bg-white px-3 py-1.5 text-xs text-neutral-600">
        <span data-preview-pages={status.pages}>{status.ready ? `${status.pages} ${status.pages === 1 ? "page" : "pages"}` : "Paginating…"}</span>
        <span className="ml-auto flex items-center gap-1">
          <button type="button" className="rounded p-1 hover:bg-neutral-100" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.3, +(z - 0.1).toFixed(1)))}>
            <ZoomOut className="size-4" />
          </button>
          <span className="w-10 text-center">{Math.round(zoom * 100)}%</span>
          <button type="button" className="rounded p-1 hover:bg-neutral-100" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(1)))}>
            <ZoomIn className="size-4" />
          </button>
        </span>
      </div>
    </section>
  );
}
