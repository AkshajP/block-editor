"use client";

import type { Block, ContentDoc } from "@block-editor/doc-model";
import { type Diagnostic, layoutContent, resolve, type ResolvedBlock, type ResolveResult } from "@block-editor/resolver";
import { type TemplateSpec, validateFieldValues } from "@block-editor/template";
import type { LexicalEditor } from "lexical";
import { Eye, EyeOff, FileDown, Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { PagedPreview, type PagedPreviewHandle, type PreviewStatus } from "@/components/PagedPreview";

import { ChangeTemplateDialog } from "./ChangeTemplate";
import { EditorEnvContext } from "./context";
import { Details } from "./Details";
import { DocumentTitle } from "./DocumentTitle";
import { flattenOutline, Outline, outlineSections } from "./Outline";
import { plainText } from "./plain";
import { RegionEditor } from "./RegionEditor";
import { Toolbar } from "./Toolbar";

export interface DocumentEditorProps {
  title: string;
  spec: TemplateSpec;
  content: ContentDoc;
  fieldValues: Record<string, unknown>;
  readOnly: boolean;
  /** Where to save; omitted in the dev harness (nothing is persisted). */
  persist?: { documentId: string; contentVersion: string };
  /** The template the document is bound to, shown in the header. */
  template?: { templateId: string; version: number; name: string };
  /** Whether the author may switch the document to another template. */
  canChangeTemplate?: boolean;
  /** Whether the author may rename the document. */
  canRename?: boolean;
}

type SaveState = "saved" | "dirty" | "saving" | "conflict" | "invalid" | "error";

const REF_NAMES: Record<string, string> = { section: "Section", figure: "Figure", table: "Table", equation: "Equation" };
const PREVIEW_KEY = "block-editor:preview";

/** labelKey → how a reference to it reads, from the resolved document. */
function labelsOf(result: ResolveResult | null): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (blocks: ResolvedBlock[]) => {
    for (const b of blocks) {
      const key = b.attrs.labelKey;
      if (typeof key === "string" && key) {
        const title = plainText(b.text as never);
        out.set(key, b.number ? `${REF_NAMES[b.type] ?? b.type} ${b.number}` : title || key);
      }
      if (b.children) walk(b.children);
    }
  };
  for (const r of result?.regions ?? []) walk(r.blocks);
  return out;
}

function useDebounced<T>(value: T, ms: number, enabled = true): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    if (!enabled) return;
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms, enabled]);
  return debounced;
}

/**
 * The editor screen: the sidebar (Outline and Details tabs), the region editors
 * with the toolbar, and the paged preview. The content model is the source of
 * truth; each region editor is a view that reports blocks back, and the
 * document re-resolves in the browser for the preview, the outline, and
 * inline diagnostics.
 */
export function DocumentEditor({
  title: initialTitle,
  spec,
  content: initial,
  fieldValues: initialFields,
  readOnly,
  persist,
  template,
  canChangeTemplate = false,
  canRename = false,
}: DocumentEditorProps) {
  const [title, setTitle] = useState(initialTitle);
  // Content regions as the template lays them out (content from other
  // templates' regions lands by role, as in resolve).
  const initialLayout = useMemo(() => layoutContent(initial, spec, () => {}), [initial, spec]);
  const contentRegions = spec.regions.filter((r) => r.kind === "content");
  const [blocks, setBlocks] = useState<Record<string, Block[]>>(() =>
    Object.fromEntries(contentRegions.map((r) => [r.id, initialLayout.get(r.id)?.blocks ?? []]))
  );
  const [pageStarts, setPageStarts] = useState<Record<string, string | undefined>>(() =>
    Object.fromEntries(spec.regions.map((r) => [r.id, initialLayout.get(r.id)?.pageStart]))
  );
  const [fields, setFields] = useState<Record<string, unknown>>(initialFields);

  const content: ContentDoc = useMemo(
    () => ({
      schemaVersion: 1,
      regions: Object.fromEntries(
        spec.regions
          .filter((r) => r.kind === "content" || pageStarts[r.id] !== undefined)
          .map((r) => [
            r.id,
            {
              blocks: r.kind === "content" ? (blocks[r.id] ?? []) : [],
              ...(r.role ? { role: r.role } : {}),
              ...(pageStarts[r.id] ? { pageStart: pageStarts[r.id] } : {}),
            },
          ])
      ),
    }),
    [spec, blocks, pageStarts]
  );

  // Resolve in the browser, a beat after typing stops.
  const settledContent = useDebounced(content, 250);
  const settledFields = useDebounced(fields, 250);
  const result = useMemo(() => resolve(settledContent, settledFields, spec), [settledContent, settledFields, spec]);
  const diagnostics = useMemo(() => {
    const map = new Map<string, Diagnostic[]>();
    for (const d of result.diagnostics) if (d.blockId) map.set(d.blockId, [...(map.get(d.blockId) ?? []), d]);
    return map;
  }, [result]);
  const labels = useMemo(() => labelsOf(result), [result]);
  const missingFields = useMemo(
    () =>
      new Set(
        result.diagnostics
          .filter((d) => d.code === "MISSING_REQUIRED_FIELD")
          .map((d) => /"([^"]+)"/.exec(d.message)?.[1])
          .filter((k): k is string => !!k)
      ),
    [result]
  );

  // Field values that don't fit their types aren't saved (the server would
  // refuse them too); the Details tab shows why.
  const [serverFieldErrors, setServerFieldErrors] = useState<Record<string, string>>({});
  useEffect(() => setServerFieldErrors({}), [fields]);
  const fieldErrors = useMemo(() => {
    const local = Object.fromEntries(validateFieldValues(spec.fields, fields).map((p) => [p.key, p.message]));
    return { ...serverFieldErrors, ...local };
  }, [spec, fields, serverFieldErrors]);
  const fieldsValid = Object.keys(fieldErrors).length === 0;

  // ---- saving ---------------------------------------------------------
  const [save, setSave] = useState<SaveState>("saved");
  const [saveDetail, setSaveDetail] = useState<string | null>(null);
  const conflicted = useRef(false);
  const version = useRef(persist?.contentVersion);
  const savedContent = useRef(JSON.stringify(content));
  const savedFields = useRef(JSON.stringify(fields));
  const inFlight = useRef<Promise<void> | null>(null);

  const saveNow = useCallback(async () => {
    if (!persist || save === "conflict" || conflicted.current) return;
    while (inFlight.current) await inFlight.current;
    const body = JSON.stringify(content);
    const fieldBody = JSON.stringify(fields);
    if (body === savedContent.current && fieldBody === savedFields.current) return setSave("saved");
    setSave("saving");
    inFlight.current = (async () => {
      try {
        if (body !== savedContent.current) {
          const res = await fetch(`/api/documents/${persist.documentId}/content`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contentJson: content, expectedContentVersion: version.current }),
          });
          if (res.status === 409) {
            conflicted.current = true;
            return setSave("conflict");
          }
          if (!res.ok) {
            const detail = await res.json().catch(() => null);
            setSaveDetail(detail?.details?.join("\n") ?? detail?.error ?? null);
            return setSave("error");
          }
          version.current = (await res.json()).contentVersion;
          savedContent.current = body;
        }
        if (fieldBody !== savedFields.current && !fieldsValid) {
          setSaveDetail(Object.values(fieldErrors).join("\n"));
          return setSave("invalid");
        }
        if (fieldBody !== savedFields.current) {
          const res = await fetch(`/api/documents/${persist.documentId}/fields`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fieldValues: fields }),
          });
          if (!res.ok) {
            const detail = await res.json().catch(() => null);
            setServerFieldErrors(detail?.fields ?? {});
            setSaveDetail(detail?.details?.join("\n") ?? detail?.error ?? null);
            return setSave(detail?.fields ? "invalid" : "error");
          }
          savedFields.current = fieldBody;
        }
        setSaveDetail(null);
        setSave("saved");
      } catch {
        setSave("error");
      } finally {
        inFlight.current = null;
      }
    })();
    await inFlight.current;
  }, [persist, save, content, fields, fieldsValid, fieldErrors]);

  useEffect(() => {
    if (!persist || readOnly || save === "conflict") return;
    if (JSON.stringify(content) === savedContent.current && JSON.stringify(fields) === savedFields.current) {
      // Edited back to what's saved before autosave ran.
      setSave((s) => (s === "dirty" || s === "invalid" ? "saved" : s));
      return;
    }
    setSave((s) => (s === "saving" ? s : "dirty"));
    const t = setTimeout(() => void saveNow(), 1000);
    return () => clearTimeout(t);
    // saveNow changes with content; the timer restarts on every edit.
  }, [content, fields, persist, readOnly, saveNow, save]);

  // ---- locked skeleton ----------------------------------------------------
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);
  const onBlocked = useCallback((message: string) => setNotice(message), []);

  // ---- template ---------------------------------------------------------
  const [changingTemplate, setChangingTemplate] = useState(false);
  const prepareSwitch = useCallback(async () => {
    await saveNow();
    return conflicted.current ? null : (version.current ?? null);
  }, [saveNow]);

  // ---- editors ----------------------------------------------------------
  const editors = useRef(new Map<string, LexicalEditor>());
  const indexes = useRef(new Map<string, Map<string, string>>());
  const indexFor = (id: string) => {
    if (!indexes.current.has(id)) indexes.current.set(id, new Map());
    return indexes.current.get(id)!;
  };
  const [activeRegion, setActiveRegion] = useState<string>(contentRegions[0]?.id ?? "");
  const [, setEditorsVersion] = useState(0);
  const onEditor = useCallback((regionId: string, editor: LexicalEditor | null) => {
    if (editor) editors.current.set(regionId, editor);
    else editors.current.delete(regionId);
    setEditorsVersion((v) => v + 1);
  }, []);
  const onChange = useCallback((regionId: string, next: Block[]) => {
    setBlocks((prev) => (JSON.stringify(prev[regionId]) === JSON.stringify(next) ? prev : { ...prev, [regionId]: next }));
  }, []);

  // ---- preview ----------------------------------------------------------
  const [showPreview, setShowPreview] = useState(true);
  useEffect(() => {
    if (window.localStorage.getItem(PREVIEW_KEY) === "hidden") setShowPreview(false);
  }, []);
  const togglePreview = () => {
    const next = !showPreview;
    setShowPreview(next);
    window.localStorage.setItem(PREVIEW_KEY, next ? "shown" : "hidden");
  };
  const [live, setLive] = useState(true);
  const [frozen, setFrozen] = useState<ResolveResult>(result);
  const livePreview = useDebounced(result, 400, live);
  const previewDoc = live ? livePreview : frozen;
  const [zoom, setZoom] = useState(1);
  const [status, setStatus] = useState<PreviewStatus>({ ready: false, pages: 0, warnings: [] });
  const preview = useRef<PagedPreviewHandle>(null);
  const previewPane = useRef<HTMLDivElement>(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const allDiagnostics = [...result.diagnostics, ...status.warnings];
  const errors = allDiagnostics.filter((d) => d.severity === "error").length;

  // ---- sidebar: outline (synced with the editor's scroll) and details ----
  const [sidebarTab, setSidebarTab] = useState<"outline" | "details">("outline");
  const toFill = new Set([...missingFields, ...Object.keys(fieldErrors)]).size;
  const scroller = useRef<HTMLDivElement>(null);
  const outline = useMemo(() => outlineSections(result), [result]);
  const outlineRegions = spec.regions.map((r) => ({ id: r.id, label: r.label, editable: r.kind === "content" }));
  const [active, setActive] = useState<{ region: string | null; section: string | null }>({ region: contentRegions[0]?.id ?? null, section: null });
  // While a click scrolls the editor, the clicked entry stays current.
  const navigating = useRef<ReturnType<typeof setTimeout> | null>(null);

  const blockElement = (blockId: string) => {
    for (const [regionId, index] of indexes.current) {
      const key = index.get(blockId);
      const el = key && editors.current.get(regionId)?.getElementByKey(key);
      if (el) return el;
    }
    return null;
  };
  const regionElement = (regionId: string) => scroller.current?.querySelector<HTMLElement>(`[data-region-section="${CSS.escape(regionId)}"]`) ?? null;

  const spy = useCallback(() => {
    const box = scroller.current;
    if (!box || navigating.current) return;
    const bounds = box.getBoundingClientRect();
    const atEnd = box.scrollTop > 0 && box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
    const line = atEnd ? bounds.bottom - 96 : bounds.top + 48;
    const regions = spec.regions.filter((r) => r.kind === "content");
    let next: { region: string | null; section: string | null } = { region: regions[0]?.id ?? null, section: null };
    for (const region of regions) {
      const top = regionElement(region.id)?.getBoundingClientRect().top;
      if (top === undefined || top > line) break;
      next = { region: region.id, section: null };
      for (const id of flattenOutline(outline.get(region.id) ?? [])) {
        const el = blockElement(id);
        if (!el || el.getBoundingClientRect().top > line) break;
        next = { region: region.id, section: id };
      }
    }
    setActive((prev) => (prev.region === next.region && prev.section === next.section ? prev : next));
  }, [outline, spec]);
  useEffect(() => spy(), [spy]);

  const onEditorScroll = () => {
    if (navigating.current) {
      clearTimeout(navigating.current);
      navigating.current = setTimeout(() => (navigating.current = null), 150);
      return;
    }
    requestAnimationFrame(spy);
  };

  const navigate = (el: HTMLElement | null, next: { region: string; section: string | null }) => {
    const box = scroller.current;
    if (!box || !el) return;
    setActive(next);
    if (navigating.current) clearTimeout(navigating.current);
    navigating.current = setTimeout(() => (navigating.current = null), 150);
    box.scrollTo({ top: el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 16, behavior: "smooth" });
  };
  const selectSection = (blockId: string) => {
    const region = [...outline].find(([, items]) => flattenOutline(items).includes(blockId))?.[0];
    navigate(blockElement(blockId), { region: region ?? active.region ?? "", section: blockId });
    preview.current?.scrollToBlock(blockId);
  };
  const selectRegion = (regionId: string) => {
    navigate(regionElement(regionId), { region: regionId, section: null });
    const first = blocks[regionId]?.[0]?.id;
    if (first) preview.current?.scrollToBlock(first);
  };

  const scrollTo = (blockId: string) => {
    blockElement(blockId)?.scrollIntoView({ block: "center", behavior: "smooth" });
    preview.current?.scrollToBlock(blockId);
  };

  const [exporting, setExporting] = useState(false);
  const download = async () => {
    if (!persist || exporting) return;
    setExporting(true);
    try {
      await saveNow();
      const res = await fetch(`/api/documents/${persist.documentId}/pdf`, { method: "POST" });
      if (!res.ok) {
        const detail = (await res.json().catch(() => null))?.error;
        return window.alert(detail ?? "The PDF couldn't be generated.");
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${title || "document"}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };
  const exportButton = (className: string) => (
    <button
      type="button"
      className={`flex items-center justify-center rounded border p-1 text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 ${className}`}
      aria-label="Export PDF"
      title={!persist ? "Export PDF (open a saved document)" : exporting ? "Exporting PDF…" : "Export PDF"}
      data-export-pdf=""
      disabled={!persist || exporting}
      onClick={download}
    >
      {exporting ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />}
    </button>
  );

  const documentId = persist?.documentId;
  const env = useMemo(
    () => ({ spec, diagnostics, result, labels, readOnly, assetOwner: documentId ? { documentId } : null }),
    [spec, diagnostics, result, labels, readOnly, documentId]
  );
  const saveText: Record<SaveState, string> = {
    saved: persist ? "Saved" : "Not saved (dev)",
    dirty: "Unsaved changes",
    saving: "Saving…",
    conflict: "Changed elsewhere",
    invalid: "Fix the highlighted fields",
    error: "Couldn't save",
  };

  return (
    <EditorEnvContext.Provider value={env}>
      <div className="flex h-screen flex-col bg-white text-neutral-900">
        <header className="flex items-center gap-4 border-b px-4 py-2">
          <Link href="/" className="text-sm text-neutral-500 hover:underline">
            ← Documents
          </Link>
          <DocumentTitle title={title} documentId={canRename && !readOnly ? persist?.documentId : undefined} onRenamed={setTitle} />
          <span className={`text-xs ${save === "error" || save === "invalid" ? "text-red-600" : "text-neutral-500"}`} data-save-state={save} title={saveDetail ?? undefined}>
            {readOnly ? "Read only" : saveText[save]}
          </span>
          {template && (
            <span className="ml-auto flex items-center gap-2 text-xs text-neutral-500" data-template={`${template.name}@${template.version}`}>
              Template: <span className="text-neutral-800">{template.name}</span> v{template.version}
              {canChangeTemplate && persist && !readOnly && (
                <button type="button" className="rounded border px-2 py-0.5 text-neutral-700 hover:bg-neutral-50" onClick={() => setChangingTemplate(true)}>
                  Change…
                </button>
              )}
            </span>
          )}
          {!showPreview && exportButton(template ? "" : "ml-auto")}
          <button
            type="button"
            className={`flex items-center justify-center rounded border p-1 text-neutral-700 hover:bg-neutral-50 aria-pressed:bg-neutral-100 ${template || !showPreview ? "" : "ml-auto"}`}
            aria-label={showPreview ? "Hide preview" : "Show preview"}
            title={showPreview ? "Hide preview" : "Show preview"}
            aria-pressed={showPreview}
            data-preview-toggle={showPreview ? "shown" : "hidden"}
            onClick={togglePreview}
          >
            {showPreview ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
          </button>
        </header>
        {template && persist && (
          <ChangeTemplateDialog
            open={changingTemplate}
            onOpenChange={setChangingTemplate}
            documentId={persist.documentId}
            current={{ templateId: template.templateId, version: template.version }}
            prepare={prepareSwitch}
          />
        )}
        {notice && (
          <div className="border-b bg-sky-50 px-4 py-2 text-sm text-sky-900" role="status" data-skeleton-notice="">
            🔒 {notice}
          </div>
        )}
        {save === "error" && saveDetail && (
          <div className="border-b bg-red-50 px-4 py-2 text-sm text-red-800" role="alert" data-save-error="">
            {saveDetail}
          </div>
        )}
        {save === "conflict" && (
          <div className="flex items-center gap-3 border-b bg-amber-50 px-4 py-2 text-sm text-amber-900" role="alert">
            This document was changed somewhere else, so your latest edits weren’t saved.
            <button type="button" className="rounded border border-amber-300 bg-white px-2 py-0.5" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        )}

        <div className={`grid min-h-0 flex-1 ${showPreview ? "grid-cols-[16rem_minmax(0,1fr)_minmax(0,1fr)]" : "grid-cols-[16rem_minmax(0,1fr)]"}`}>
          <aside className="flex min-h-0 flex-col border-r bg-neutral-50">
            <div className="flex gap-4 border-b px-4 text-sm" role="tablist" aria-label="Sidebar">
              {(["outline", "details"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={sidebarTab === tab}
                  data-sidebar-tab={tab}
                  className={`-mb-px flex items-center gap-1.5 border-b-2 py-2 ${
                    sidebarTab === tab ? "border-neutral-900 text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-800"
                  }`}
                  onClick={() => setSidebarTab(tab)}
                >
                  {tab === "outline" ? "Outline" : "Details"}
                  {tab === "details" && toFill > 0 && (
                    <span className="rounded-full bg-red-100 px-1.5 text-[11px] leading-4 text-red-700" title={`${toFill} to fill in`} data-details-badge={toFill}>
                      {toFill}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4" role="tabpanel">
              {sidebarTab === "outline" ? (
                <Outline regions={outlineRegions} sections={outline} active={active} onSelectRegion={selectRegion} onSelectSection={selectSection} />
              ) : (
                <Details
                  spec={spec}
                  values={fields}
                  computed={result.fields}
                  missing={missingFields}
                  errors={fieldErrors}
                  pageStarts={pageStarts}
                  readOnly={readOnly}
                  onFieldChange={(key, value) =>
                    setFields((f) => {
                      const next = { ...f };
                      if (value === undefined) delete next[key];
                      else next[key] = value;
                      return next;
                    })
                  }
                  onPageStartChange={(regionId, value) => setPageStarts((s) => ({ ...s, [regionId]: value }))}
                />
              )}
            </div>
          </aside>

          <main className={`flex min-h-0 flex-col ${showPreview ? "border-r" : ""}`}>
            <Toolbar editor={editors.current.get(activeRegion) ?? null} spec={spec} region={activeRegion} readOnly={readOnly} />
            <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto pb-24" onScroll={onEditorScroll}>
              {contentRegions.map((region) => (
                <section key={region.id} className="pt-6 first:pt-3" data-region-section={region.id}>
                  <div className="flex items-center gap-3 pr-8 pb-2 pl-12" role="separator" aria-label={region.label}>
                    <span className="flex-1 border-t border-dashed border-neutral-200" />
                    <span className="text-[11px] text-neutral-400">{region.label}</span>
                    <span className="flex-1 border-t border-dashed border-neutral-200" />
                  </div>
                  <RegionEditor
                    regionId={region.id}
                    initialBlocks={blocks[region.id] ?? []}
                    spec={spec}
                    readOnly={readOnly}
                    diagnostics={diagnostics}
                    index={indexFor(region.id)}
                    onChange={onChange}
                    onEditor={onEditor}
                    onFocus={setActiveRegion}
                    onBlocked={onBlocked}
                  />
                </section>
              ))}
            </div>
          </main>

          {showPreview && (
            <section ref={previewPane} className="flex min-h-0 flex-col bg-neutral-100" aria-label="Preview">
              <div className="flex items-center gap-2 border-b bg-white px-3 py-1.5 text-sm" data-preview-toolbar="">
                <button
                  type="button"
                  className="rounded border px-2 py-0.5"
                  data-live={live}
                  onClick={() => {
                    if (live) setFrozen(result);
                    setLive(!live);
                  }}
                >
                  {live ? "● Live" : "❚❚ Paused"}
                </button>
                <span className="text-xs text-neutral-500">{status.ready ? `${status.pages} pages` : "Paginating…"}</span>
                <span className="ml-auto flex items-center gap-1">
                  <button type="button" className="rounded border px-2 py-0.5" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(1)))}>
                    −
                  </button>
                  <span className="w-12 text-center text-xs" data-zoom="">{Math.round(zoom * 100)}%</span>
                  <button type="button" className="rounded border px-2 py-0.5" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(1)))}>
                    +
                  </button>
                </span>
                {allDiagnostics.length > 0 && (
                  <button
                    type="button"
                    className={`rounded border px-2 py-0.5 ${errors ? "border-red-300 text-red-700" : ""}`}
                    onClick={() => setShowDiagnostics(!showDiagnostics)}
                    data-diagnostic-count={allDiagnostics.length}
                  >
                    {allDiagnostics.length} {allDiagnostics.length === 1 ? "issue" : "issues"}
                  </button>
                )}
                <button type="button" className="rounded border px-2 py-0.5" aria-label="Fullscreen" onClick={() => previewPane.current?.requestFullscreen()}>
                  ⛶
                </button>
                {exportButton("")}
              </div>
              {showDiagnostics && allDiagnostics.length > 0 && (
                <ul className="max-h-48 overflow-y-auto border-b bg-white px-3 py-2 text-xs" data-diagnostics-list="">
                  {allDiagnostics.map((d, i) => (
                    <li key={i} className={`py-0.5 ${d.severity === "error" ? "text-red-700" : "text-amber-700"}`}>
                      {d.blockId ? (
                        <button type="button" className="text-left hover:underline" onClick={() => scrollTo(d.blockId!)}>
                          {d.message}
                        </button>
                      ) : (
                        d.message
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <div className="min-h-0 flex-1">
                <PagedPreview doc={previewDoc} zoom={zoom} onStatus={setStatus} handle={preview} />
              </div>
            </section>
          )}
        </div>
      </div>
    </EditorEnvContext.Provider>
  );
}
