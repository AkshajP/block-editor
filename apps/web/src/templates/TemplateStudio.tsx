"use client";

import { listMacros } from "@block-editor/macros";
import type { Diagnostic } from "@block-editor/resolver";
import { templateJsonSchema, type TemplateSpec, TemplateSpecSchema } from "@block-editor/template";
import {
  AlertTriangle,
  BookOpen,
  Braces,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Copy,
  FileStack,
  FileText,
  GitBranch,
  Hash,
  History,
  LayoutGrid,
  ListTree,
  Lock,
  type LucideIcon,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  Puzzle,
  Redo2,
  Ruler,
  Save,
  Send,
  Settings2,
  Type,
  Undo2,
  Variable,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Component, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import { namesOf, StudioContext, type StudioEnv, type StudioFocus, useStudio } from "./context";
import { Field, Select, TextInput } from "./controls";
import { effectiveSpec, type Issue, issueCounts, issuePointer, recordOf, type RecordSection, type SectionId, SECTIONS, setRecordItem, specIssues } from "./model";
import { formLocationOf, pointerSegments } from "./pick";
import { BlocksSection, CountersSection, FieldsSection, PaletteSection, RefsSection, StylesSection } from "./records";
import { breadcrumb, SpecEditor, type SpecEditorHandle } from "./SpecEditor";
import { GeneratedSection, PageSection, RegionsSection, SkeletonSection } from "./structure";
import { StudioPreview } from "./StudioPreview";

export type VersionStatus = "DRAFT" | "PUBLISHED" | "DEPRECATED";

export interface StudioTemplate {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  /** null for system templates. */
  workspaceName: string | null;
  createdBy: string;
}

export interface StudioVersion {
  version: number;
  status: VersionStatus;
  documents: number;
  createdAt: string;
  publishedAt: string | null;
}

export interface ParentOption {
  templateId: string;
  slug: string;
  name: string;
  versions: number[];
  system: boolean;
  /** Flattened specs by version, when known up front (the dev harness). */
  flats?: Record<number, TemplateSpec>;
}

export interface TemplateStudioProps {
  template: StudioTemplate;
  versions: StudioVersion[];
  version: number;
  status: VersionStatus;
  /** The version's own spec. */
  spec: TemplateSpec;
  parentFlat: TemplateSpec | null;
  canEdit: boolean;
  parents: ParentOption[];
  /** False in the dev harness: nothing is saved. */
  persist: boolean;
}

const SECTION_ICONS: Record<SectionId, LucideIcon> = {
  page: Ruler,
  regions: LayoutGrid,
  fields: Variable,
  styles: Type,
  counters: Hash,
  blocks: Puzzle,
  refs: BookOpen,
  generated: ListTree,
  palette: Palette,
  skeleton: Lock,
  settings: Settings2,
};

type Tab = "overview" | "editor" | "versions" | "validation";
type EditMode = "json" | "form";

const MACROS = listMacros().map((m) => m.name);

/** The keyed table and entry a pointer names, when it names one. */
function recordAt(p: string): { section: RecordSection; key: string } | null {
  const [head, a, b] = pointerSegments(p);
  if ((head === "fields" || head === "styles" || head === "counters" || head === "blocks" || head === "refs") && a) return { section: head, key: a };
  if (head === "authoring" && a === "palette" && b) return { section: "palette", key: b };
  return null;
}

const STATUS_BADGE: Record<VersionStatus, string> = {
  DRAFT: "border-violet-200 bg-violet-50 text-violet-700",
  PUBLISHED: "border-emerald-200 bg-emerald-50 text-emerald-700",
  DEPRECATED: "border-red-200 bg-red-50 text-red-700",
};

function useHistory(initial: TemplateSpec) {
  const [state, setState] = useState({ past: [] as TemplateSpec[], present: initial, future: [] as TemplateSpec[] });
  const lastPush = useRef(0);
  const set = useCallback((update: (s: TemplateSpec) => TemplateSpec) => {
    setState((h) => {
      const next = update(h.present);
      if (next === h.present) return h;
      // Keystrokes within a moment are one undo step.
      const now = Date.now();
      const merge = now - lastPush.current < 600 && h.past.length > 0;
      lastPush.current = now;
      return { past: merge ? h.past : [...h.past.slice(-99), h.present], present: next, future: [] };
    });
  }, []);
  const undo = useCallback(() => setState((h) => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h)), []);
  const redo = useCallback(() => setState((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h)), []);
  const reset = useCallback((s: TemplateSpec) => setState({ past: [], present: s, future: [] }), []);
  return { own: state.present, set, undo, redo, reset, canUndo: state.past.length > 0, canRedo: state.future.length > 0 };
}

/**
 * The template studio: a version's spec as sections (regions, styles,
 * counters, block rules, …), each a list and a detail form, with the
 * effective (flattened) spec previewed on a sample document and validated
 * as it would be at publish. Only drafts are editable; published versions
 * are immutable, so changing one starts a new version.
 */
export function TemplateStudio(props: TemplateStudioProps) {
  const { template, versions, version, status, persist, parents } = props;
  const router = useRouter();
  const readOnly = !props.canEdit || status !== "DRAFT";
  const history = useHistory(props.spec);
  const { own } = history;
  const [parentFlat, setParentFlat] = useState(props.parentFlat);
  const rawFlat = useMemo(() => effectiveSpec(own, parentFlat), [own, parentFlat]);
  const issues = useMemo(() => specIssues(rawFlat), [rawFlat]);
  // JSON edits can leave the spec any shape. Everything that walks it (the
  // forms, the preview, counts) uses the last spec that matched the schema,
  // and the forms are read-only until the JSON is fixed.
  const shapeOk = useMemo(() => TemplateSpecSchema.safeParse(rawFlat).success, [rawFlat]);
  const [lastGood, setLastGood] = useState(rawFlat);
  if (shapeOk && lastGood !== rawFlat) setLastGood(rawFlat);
  const flat = shapeOk ? rawFlat : lastGood;
  const [sampleDiagnostics, setSampleDiagnostics] = useState<Diagnostic[]>([]);
  const parentOption = own.extends ? parents.find((p) => p.slug === own.extends!.id && p.versions.includes(own.extends!.version)) : undefined;
  const parentName = own.extends ? `${parentOption?.name ?? own.extends.id} v${own.extends.version}` : undefined;

  const [tab, setTab] = useState<Tab>("editor");
  const [section, setSection] = useState<SectionId>("regions");
  const [showPreview, setShowPreview] = useState(true);
  const [showIssues, setShowIssues] = useState(false);
  const [mode, setMode] = useState<EditMode>("json");
  const [jsonView, setJsonView] = useState<"own" | "flat">("own");
  const [focus, setFocus] = useState<StudioFocus | null>(null);
  const [cursor, setCursor] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [jumpNote, setJumpNote] = useState<{ text: string; override?: { section: RecordSection; key: string; pointer: string } } | null>(null);
  const ownEditor = useRef<SpecEditorHandle>(null);
  const flatEditor = useRef<SpecEditorHandle>(null);

  // ---- saving ------------------------------------------------------------
  const [saved, setSaved] = useState(() => JSON.stringify(props.spec));
  const dirty = JSON.stringify(own) !== saved;
  const [busy, setBusy] = useState<null | "saving" | "publishing" | "versioning" | "discarding">(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  useEffect(() => {
    if (!message || message.tone === "error") return;
    const t = setTimeout(() => setMessage(null), 3000);
    return () => clearTimeout(t);
  }, [message]);

  const save = useCallback(async () => {
    if (!persist || readOnly) return true;
    const body = JSON.stringify(own);
    if (body === saved) return true;
    setBusy("saving");
    try {
      const res = await fetch(`/api/templates/${template.id}/versions/${version}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spec: own }) });
      if (!res.ok) {
        setMessage({ tone: "error", text: (await res.json().catch(() => null))?.error ?? "The draft couldn't be saved." });
        return false;
      }
      setSaved(body);
      setMessage({ tone: "ok", text: "Draft saved" });
      return true;
    } finally {
      setBusy(null);
    }
  }, [persist, readOnly, own, saved, template.id, version]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        void save();
      }
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (dirty && persist) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [save, dirty, persist]);

  const [publishing, setPublishing] = useState(false);
  const publish = async () => {
    if (!(await save())) return;
    setBusy("publishing");
    try {
      const res = await fetch(`/api/templates/${template.id}/versions/${version}/publish`, { method: "POST" });
      const body = await res.json().catch(() => null);
      if (!res.ok) return setMessage({ tone: "error", text: [body?.error, ...(body?.details ?? [])].filter(Boolean).join(" — ") || "Publishing failed." });
      setPublishing(false);
      router.refresh();
    } finally {
      setBusy(null);
    }
  };

  const draft = versions.find((v) => v.status === "DRAFT");
  const newVersion = async (from = version) => {
    if (draft) return router.push(`/templates/${template.id}?v=${draft.version}`);
    setBusy("versioning");
    try {
      const res = await fetch(`/api/templates/${template.id}/versions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) return setMessage({ tone: "error", text: body?.error ?? "Couldn't start a new version." });
      router.push(`/templates/${template.id}?v=${body.version}`);
    } finally {
      setBusy(null);
    }
  };

  const discard = async () => {
    if (!window.confirm(`Discard draft v${version}? This can't be undone.`)) return;
    setBusy("discarding");
    try {
      const res = await fetch(`/api/templates/${template.id}/versions/${version}`, { method: "DELETE" });
      const body = await res.json().catch(() => null);
      if (!res.ok) return setMessage({ tone: "error", text: body?.error ?? "Couldn't discard the draft." });
      setSaved(JSON.stringify(own));
      router.push(body.templateDeleted ? "/templates" : `/templates/${template.id}`);
    } finally {
      setBusy(null);
    }
  };

  // ---- parent ------------------------------------------------------------
  const changeParent = async (next: { slug: string; version: number; templateId: string } | null) => {
    if (!next) {
      // Detach: this version takes over everything it inherited.
      history.set(() => ({ ...flat, extends: null }));
      setParentFlat(null);
      return;
    }
    const option = parents.find((p) => p.templateId === next.templateId);
    let nextFlat = option?.flats?.[next.version];
    if (!nextFlat) {
      const res = await fetch(`/api/templates/${next.templateId}/versions/${next.version}`);
      if (!res.ok) return setMessage({ tone: "error", text: "Couldn't load that template version." });
      nextFlat = (await res.json()).flatSpec as TemplateSpec;
    }
    history.set((o) => ({ ...o, extends: { id: next.slug, version: next.version } }));
    setParentFlat(nextFlat);
  };

  const env: StudioEnv = useMemo(
    () => ({ own, flat, parentFlat, parentName, readOnly: readOnly || !shapeOk, setOwn: history.set, issues, names: namesOf(flat), focus }),
    [own, flat, parentFlat, parentName, readOnly, shapeOk, history.set, issues, focus]
  );
  // The JSON Schema offers the names the spec declares; rebuilt when they change.
  const namesKey = JSON.stringify(env.names);
  const schema = useMemo(() => templateJsonSchema({ ...JSON.parse(namesKey), macros: MACROS }), [namesKey]);
  const refNames = useMemo(() => {
    const n = JSON.parse(namesKey) as StudioEnv["names"];
    return { style: n.styles, counter: n.counters, field: n.fields, region: n.regions, macro: MACROS, palette: n.palette };
  }, [namesKey]);

  /** Show a place in the spec: in the JSON (selected) or in the forms. */
  const jumpTo = (p: string) => {
    setTab("editor");
    setJumpNote(null);
    if (mode === "form") {
      const loc = formLocationOf(p, flat);
      if (loc) {
        setSection(loc.section);
        setFocus({ ...loc, nonce: Date.now() });
      }
      return;
    }
    // After the editor tab has rendered.
    requestAnimationFrame(() => {
      if (jsonView === "flat") return void flatEditor.current?.reveal(p);
      const found = ownEditor.current?.reveal(p);
      if (found === "exact" || !parentFlat) return;
      const record = recordAt(p);
      const inherited = record && recordOf(flat, record.section)[record.key] !== undefined && recordOf(own, record.section)[record.key] === undefined;
      setJumpNote(
        inherited
          ? {
              text: `${record.key} is inherited from ${parentName ?? "the parent"}; it isn’t in this version’s spec.`,
              override: readOnly ? undefined : { ...record, pointer: p },
            }
          : { text: "That isn’t in this version’s spec; showing the closest part." }
      );
    });
  };
  const overrideHere = (o: { section: RecordSection; key: string; pointer: string }) => {
    history.set((s) => setRecordItem(s, o.section, o.key, recordOf(flat, o.section)[o.key]));
    setJumpNote(null);
    requestAnimationFrame(() => requestAnimationFrame(() => ownEditor.current?.reveal(o.pointer)));
  };
  const onIssue = (issue: Issue) => {
    const p = issuePointer(issue, flat);
    if (mode === "json" && p !== null) return jumpTo(p);
    goto(issue.section);
  };
  // The template line under the JSON cursor, outlined in the preview.
  const cursorLine = /^\/regions\/(\d+)\/lines\/(\d+)/.exec(cursor);
  const cursorRegion = cursorLine ? flat.regions[Number(cursorLine[1])]?.id : undefined;
  const highlight = cursorLine && cursorRegion ? `[data-region="${cursorRegion}"] [data-region-line="${cursorLine[2]}"]` : null;
  const counts = issueCounts(issues);
  const sizes: Partial<Record<SectionId, number>> = {
    regions: flat.regions.length,
    fields: Object.keys(flat.fields).length,
    styles: Object.keys(flat.styles).length,
    counters: Object.keys(flat.counters).length,
    blocks: Object.keys(flat.blocks).length,
    refs: Object.keys(flat.refs).length,
    generated: flat.generated.length,
    palette: Object.values(flat.authoring?.palette ?? {}).filter(Boolean).length,
    skeleton: flat.skeleton?.length ?? 0,
  };
  const goto = (s?: SectionId) => {
    if (!s) return;
    setTab("editor");
    setSection(s);
  };

  return (
    <StudioContext.Provider value={env}>
      <div className="flex h-screen bg-neutral-50 text-neutral-900" data-template-studio="" data-read-only={readOnly}>
        <AppSidebar
          onJson={() => {
            setTab("editor");
            setMode("json");
          }}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          {/* breadcrumbs */}
          <div className="flex items-center gap-1.5 border-b bg-white px-6 py-2.5 text-sm text-neutral-500">
            <Link href="/templates" className="hover:text-neutral-800">
              Templates
            </Link>
            <ChevronRight className="size-3.5" />
            <span>{template.workspaceName ?? "System"}</span>
            <ChevronRight className="size-3.5" />
            <span className="font-medium text-neutral-900">{template.name}</span>
            {!persist && <Badge className="ml-3 border-amber-200 bg-amber-50 font-normal text-amber-800">Dev harness — nothing is saved</Badge>}
          </div>

          {/* title */}
          <header className="border-b bg-white px-6 pt-4">
            <div className="flex items-start gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2.5">
                  <h1 className="truncate text-2xl font-bold">{template.name}</h1>
                  <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700">
                    {status === "PUBLISHED" && <Check className="size-3" />}v{version}
                  </Badge>
                  <Badge variant="outline" className={STATUS_BADGE[status]} data-status={status}>
                    {status}
                  </Badge>
                  {dirty && !readOnly && <span className="text-xs text-amber-700">Unsaved changes</span>}
                  {message && (
                    <span className={cn("text-xs", message.tone === "error" ? "text-red-700" : "text-emerald-700")} role="status" data-studio-message={message.tone}>
                      {message.text}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-2 text-sm text-neutral-500">
                  <span className="font-mono text-xs">{template.slug}</span>·<span>{template.workspaceName ? "Workspace template" : "System template"}</span>·<span>Created by {template.createdBy}</span>
                  {parentName && (
                    <>
                      ·
                      <span className="flex items-center gap-1">
                        <GitBranch className="size-3.5" /> extends {parentName}
                      </span>
                    </>
                  )}
                </div>
                {template.description && <p className="mt-1.5 text-sm text-neutral-600">{template.description}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <ToolButton icon={Undo2} label="Undo" hideLabel disabled={readOnly || !history.canUndo} onClick={history.undo} />
                <ToolButton icon={Redo2} label="Redo" hideLabel disabled={readOnly || !history.canRedo} onClick={history.redo} />
                <ToolButton icon={PanelRightOpen} label={showPreview ? "Hide preview" : "Preview"} onClick={() => { setTab("editor"); setShowPreview(!showPreview); }} />
                <ToolButton
                  icon={issues.length ? CircleAlert : CheckCircle2}
                  label={issues.length ? `${issues.length} issue${issues.length === 1 ? "" : "s"}` : "Valid"}
                  tone={issues.length ? "error" : "ok"}
                  onClick={() => (tab === "editor" ? setShowIssues(!showIssues) : setTab("validation"))}
                  data-validate=""
                />
                {status === "DRAFT" && props.canEdit && (
                  <>
                    <ToolButton icon={Save} label={busy === "saving" ? "Saving…" : "Save Draft"} disabled={!persist || !dirty || !!busy} onClick={() => void save()} data-save-draft="" />
                    <button
                      type="button"
                      className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-600 px-3.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                      disabled={!persist || !!busy}
                      onClick={() => setPublishing(true)}
                      data-publish=""
                    >
                      <Send className="size-4" />
                      Publish…
                    </button>
                  </>
                )}
                {status !== "DRAFT" && props.canEdit && (
                  <button
                    type="button"
                    className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-600 px-3.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                    disabled={!persist || !!busy}
                    onClick={() => void newVersion()}
                    data-new-version=""
                  >
                    <Copy className="size-4" />
                    {draft ? `Open draft v${draft.version}` : "New version"}
                  </button>
                )}
              </div>
            </div>
            {readOnly && (
              <div className="mt-3 flex items-center gap-2 rounded-md border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs text-neutral-600" data-read-only-banner="">
                <Lock className="size-3.5" />
                {!props.canEdit
                  ? template.workspaceName
                    ? "You can view this template but not edit it."
                    : "System templates are read-only. Create a workspace template that extends or copies this one to change it."
                  : "Published versions are immutable: documents pin them. Start a new version to make changes."}
              </div>
            )}
            <nav className="mt-3 flex gap-1" role="tablist">
              <TabButton id="overview" tab={tab} setTab={setTab} icon={LayoutGrid} label="Overview" />
              <TabButton id="editor" tab={tab} setTab={setTab} icon={FileText} label="Editor" />
              <TabButton id="versions" tab={tab} setTab={setTab} icon={History} label="Versions" count={versions.length} />
              <TabButton id="validation" tab={tab} setTab={setTab} icon={CircleAlert} label="Validation" count={issues.length} tone={issues.length ? "error" : undefined} />
            </nav>
          </header>

          <div className="min-h-0 flex-1">
            {tab === "editor" && (
              <div
                className={cn(
                  "grid h-full min-h-0",
                  mode === "form"
                    ? showPreview
                      ? "grid-cols-[14rem_minmax(0,1fr)_minmax(22rem,30rem)]"
                      : "grid-cols-[14rem_minmax(0,1fr)]"
                    : showPreview
                      ? "grid-cols-[minmax(0,1fr)_minmax(24rem,34rem)]"
                      : "grid-cols-[minmax(0,1fr)]"
                )}
              >
                {mode === "form" && (
                  <nav className="overflow-y-auto border-r bg-white py-3" aria-label="Template sections">
                    <div className="px-4 pb-2 text-xs font-semibold text-neutral-500 uppercase">Template Sections</div>
                    {SECTIONS.map((s) => {
                      const Icon = SECTION_ICONS[s.id];
                      return (
                        <button
                          key={s.id}
                          type="button"
                          data-section={s.id}
                          className={cn("flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm", section === s.id ? "bg-blue-50 font-medium text-blue-700" : "text-neutral-700 hover:bg-neutral-50")}
                          onClick={() => setSection(s.id)}
                        >
                          <Icon className="size-4 shrink-0" />
                          <span className="flex-1 truncate">{s.label}</span>
                          {counts[s.id] ? <span className="rounded-full bg-red-100 px-1.5 text-[10px] font-semibold text-red-700">{counts[s.id]}</span> : null}
                          {sizes[s.id] !== undefined && <span className="rounded bg-neutral-100 px-1.5 text-[11px] text-neutral-600">{sizes[s.id]}</span>}
                        </button>
                      );
                    })}
                  </nav>
                )}
                <main className="flex min-h-0 min-w-0 flex-col bg-white">
                  <div className="flex items-center gap-2 border-b px-3 py-1.5 text-xs" data-editor-toolbar="">
                    <Segmented
                      value={mode}
                      onChange={setMode}
                      options={[
                        { value: "json", label: "JSON", icon: Braces },
                        { value: "form", label: "Form", icon: LayoutGrid },
                      ]}
                      name="mode"
                    />
                    {mode === "json" && (
                      <>
                        <Segmented
                          value={jsonView}
                          onChange={setJsonView}
                          options={[
                            { value: "own", label: "This version", title: "This version's own spec: what you edit and save" },
                            { value: "flat", label: "Effective", title: "What documents get: the parent merged with this version (read-only)" },
                          ]}
                          name="json-view"
                        />
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-neutral-500" data-breadcrumb="">
                          {cursor ? breadcrumb(cursor, flat) : ""}
                        </span>
                        {parseError && jsonView === "own" && (
                          <span className="truncate text-red-700" title={parseError} data-parse-error="">
                            Not applied: {parseError}
                          </span>
                        )}
                        {jsonView === "own" && !readOnly && (
                          <button type="button" className="rounded border px-2 py-0.5 hover:bg-neutral-50" onClick={() => ownEditor.current?.format()}>
                            Format
                          </button>
                        )}
                      </>
                    )}
                  </div>
                  {mode === "json" && jumpNote && (
                    <div className="flex items-center gap-2 border-b bg-amber-50 px-3 py-1.5 text-xs text-amber-900" data-jump-note="">
                      {jumpNote.text}
                      {jumpNote.override && (
                        <button type="button" className="rounded border border-amber-300 bg-white px-2 py-0.5" onClick={() => overrideHere(jumpNote.override!)} data-override-here="">
                          Override here
                        </button>
                      )}
                      <button type="button" className="rounded border border-amber-300 bg-white px-2 py-0.5" onClick={() => setJsonView("flat")}>
                        Show effective spec
                      </button>
                      <button type="button" className="ml-auto text-amber-700" aria-label="Dismiss" onClick={() => setJumpNote(null)}>
                        ✕
                      </button>
                    </div>
                  )}
                  {mode === "form" && !shapeOk && (
                    <div className="border-b bg-amber-50 px-3 py-1.5 text-xs text-amber-900" data-shape-note="">
                      The spec doesn’t match the schema, so the forms show the last valid version, read-only. Fix it in JSON (see the issues).
                    </div>
                  )}
                  <div className="min-h-0 flex-1">
                    {mode === "json" ? (
                      jsonView === "own" ? (
                        <SpecEditor
                          key="own"
                          value={own}
                          flat={flat}
                          schema={schema}
                          issues={issues}
                          names={refNames}
                          readOnly={readOnly}
                          onChange={(next) => history.set(() => next)}
                          onCursor={setCursor}
                          onParseError={setParseError}
                          handle={ownEditor}
                        />
                      ) : (
                        <SpecEditor key="flat" value={rawFlat} flat={flat} schema={schema} issues={[]} readOnly onChange={() => {}} onCursor={setCursor} handle={flatEditor} />
                      )
                    ) : (
                      <SectionBoundary key={section}>
                        {section === "page" && <PageSection />}
                        {section === "regions" && <RegionsSection />}
                        {section === "fields" && <FieldsSection />}
                        {section === "styles" && <StylesSection />}
                        {section === "counters" && <CountersSection />}
                        {section === "blocks" && <BlocksSection />}
                        {section === "refs" && <RefsSection />}
                        {section === "generated" && <GeneratedSection />}
                        {section === "palette" && <PaletteSection />}
                        {section === "skeleton" && <SkeletonSection />}
                        {section === "settings" && <SettingsSection parents={parents} parentName={parentName} onChangeParent={changeParent} />}
                      </SectionBoundary>
                    )}
                  </div>
                  {showIssues && (
                    <div className="max-h-56 overflow-y-auto border-t bg-white" data-issues-drawer="">
                      <IssueList issues={issues} sample={sampleDiagnostics} onIssue={onIssue} compact />
                    </div>
                  )}
                </main>
                {showPreview && (
                  <div className="flex min-h-0 flex-col border-l">
                    <StudioPreview flat={flat} onDiagnostics={setSampleDiagnostics} onJump={jumpTo} highlight={mode === "json" ? highlight : null} />
                    <button type="button" className="flex items-center justify-center gap-1 border-t bg-white py-1 text-xs text-neutral-500 hover:bg-neutral-50" onClick={() => setShowPreview(false)}>
                      <PanelRightClose className="size-3.5" /> Hide preview
                    </button>
                  </div>
                )}
              </div>
            )}
            {tab === "overview" && (
              <Overview
                template={template}
                versions={versions}
                current={version}
                canEdit={props.canEdit && persist}
                parentName={parentName}
                parentFlat={parentFlat}
                own={own}
                issues={issues}
                onGoto={goto}
                onValidation={() => setTab("validation")}
                onNewVersion={newVersion}
              />
            )}
            {tab === "versions" && (
              <div className="h-full overflow-y-auto p-6">
                <VersionsCard template={template} versions={versions} current={version} canEdit={props.canEdit && persist} onNewVersion={newVersion} hasDraft={!!draft} big />
              </div>
            )}
            {tab === "validation" && (
              <div className="h-full overflow-y-auto p-6">
                <div className="mx-auto max-w-4xl rounded-lg border bg-white">
                  <IssueList issues={issues} sample={sampleDiagnostics} onIssue={onIssue} />
                </div>
              </div>
            )}
          </div>
          {status === "DRAFT" && props.canEdit && persist && (
            <div className="flex items-center justify-end gap-2 border-t bg-white px-6 py-1.5 text-xs text-neutral-500">
              Drafts are private to template editors until published.
              <button type="button" className="text-red-700 hover:underline disabled:opacity-50" disabled={!!busy} onClick={() => void discard()} data-discard="">
                Discard draft
              </button>
            </div>
          )}
        </div>
      </div>

      <Dialog open={publishing} onOpenChange={setPublishing}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Publish {template.name} v{version}?
            </DialogTitle>
            <DialogDescription>Published versions are immutable. Documents can then be created with or switched to v{version}; changes after this need a new version.</DialogDescription>
          </DialogHeader>
          {issues.length > 0 ? (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              Fix {issues.length} issue{issues.length === 1 ? "" : "s"} first.
              <ul className="mt-1 list-disc pl-5 text-xs">
                {issues.slice(0, 5).map((i, n) => (
                  <li key={n}>{i.message}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
              <CheckCircle2 className="size-4" /> The template passes publish validation.
            </div>
          )}
          {message?.tone === "error" && <p className="text-sm text-red-700">{message.text}</p>}
          <DialogFooter>
            <button type="button" className="h-9 rounded-md border px-3 text-sm" onClick={() => setPublishing(false)}>
              Cancel
            </button>
            <button type="button" className="h-9 rounded-md bg-blue-600 px-3 text-sm font-medium text-white disabled:opacity-50" disabled={issues.length > 0 || !!busy} onClick={() => void publish()} data-confirm-publish="">
              {busy === "publishing" ? "Publishing…" : `Publish v${version}`}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </StudioContext.Provider>
  );
}

function AppSidebar({ onJson }: { onJson: () => void }) {
  return (
    <aside className="flex w-56 shrink-0 flex-col bg-[#0f1f3d] text-slate-200">
      <div className="flex items-center gap-2.5 px-5 py-4 text-base font-semibold text-white">
        <FileStack className="size-5" />
        Template Studio
      </div>
      <nav className="flex flex-col gap-0.5 px-3 text-sm">
        <Link href="/templates" className="flex items-center gap-2.5 rounded-md bg-white/10 px-3 py-2 text-white">
          <LayoutGrid className="size-4" /> Templates
        </Link>
        <Link href="/" className="flex items-center gap-2.5 rounded-md px-3 py-2 hover:bg-white/5">
          <FileText className="size-4" /> Documents
        </Link>
      </nav>
      <div className="mt-auto flex flex-col gap-0.5 px-3 pb-4 text-sm">
        <button type="button" className="flex items-center gap-2.5 rounded-md px-3 py-2 text-left hover:bg-white/5" onClick={onJson}>
          <Braces className="size-4" /> JSON (Raw Spec)
        </button>
      </div>
    </aside>
  );
}

function ToolButton({
  icon: Icon,
  label,
  hideLabel,
  tone,
  ...rest
}: { icon: LucideIcon; label: string; hideLabel?: boolean; tone?: "ok" | "error" } & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-md border bg-white px-3 text-sm font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-40",
        tone === "error" && "border-red-200 text-red-700",
        tone === "ok" && "border-emerald-200 text-emerald-700",
        hideLabel && "px-2.5"
      )}
      {...rest}
    >
      <Icon className="size-4" />
      {!hideLabel && label}
    </button>
  );
}

function TabButton({ id, tab, setTab, icon: Icon, label, count, tone }: { id: Tab; tab: Tab; setTab: (t: Tab) => void; icon: LucideIcon; label: string; count?: number; tone?: "error" }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      data-tab={id}
      className={cn("flex items-center gap-2 border-b-2 px-3 pb-2.5 text-sm", tab === id ? "border-blue-600 font-medium text-blue-700" : "border-transparent text-neutral-600 hover:text-neutral-900")}
      onClick={() => setTab(id)}
    >
      <Icon className="size-4" />
      {label}
      {count !== undefined && <span className={cn("rounded px-1.5 text-xs", tone === "error" ? "bg-red-100 text-red-700" : "bg-neutral-100 text-neutral-600")}>{count}</span>}
    </button>
  );
}

function IssueList({ issues, sample, onIssue, compact }: { issues: Issue[]; sample: Diagnostic[]; onIssue: (issue: Issue) => void; compact?: boolean }) {
  const label = (s?: SectionId) => SECTIONS.find((x) => x.id === s)?.label;
  return (
    <div className={cn("flex flex-col", compact ? "p-3" : "p-5")} data-issue-list="">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
        {issues.length ? <CircleAlert className="size-4 text-red-600" /> : <CheckCircle2 className="size-4 text-emerald-600" />}
        {issues.length ? `${issues.length} issue${issues.length === 1 ? "" : "s"} block publishing` : "Ready to publish"}
      </div>
      <ul className="flex flex-col gap-1">
        {issues.map((i, n) => (
          <li key={n}>
            <button type="button" className="flex w-full items-start gap-2 rounded-md border border-red-100 bg-red-50/50 px-2.5 py-1.5 text-left text-xs hover:bg-red-50" onClick={() => onIssue(i)} data-issue="">
              <span className="mt-0.5 rounded bg-red-600 px-1 text-[10px] font-bold text-white">E</span>
              <span className="flex-1">{i.message}</span>
              {i.section && <span className="shrink-0 text-neutral-500">{label(i.section)} →</span>}
            </button>
          </li>
        ))}
      </ul>
      {sample.length > 0 && (
        <>
          <div className="mt-4 mb-2 flex items-center gap-2 text-sm font-semibold text-neutral-700">
            <AlertTriangle className="size-4 text-amber-600" /> On the sample document ({sample.length})
          </div>
          <ul className="flex flex-col gap-1">
            {sample.map((d, n) => (
              <li key={n} className="flex items-start gap-2 rounded-md border border-amber-100 bg-amber-50/50 px-2.5 py-1.5 text-xs">
                <span className={cn("mt-0.5 rounded px-1 text-[10px] font-bold text-white", d.severity === "error" ? "bg-red-500" : "bg-amber-500")}>{d.severity === "error" ? "E" : "W"}</span>
                <span className="flex-1">{d.message}</span>
                <span className="font-mono text-[10px] text-neutral-400">{d.code}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-neutral-500">These come from resolving the sample content; they don&apos;t block publishing.</p>
        </>
      )}
    </div>
  );
}

function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col rounded-lg border bg-white">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {action}
      </div>
      <div className="min-h-0 flex-1 p-4">{children}</div>
    </section>
  );
}

function Overview({
  template,
  versions,
  current,
  canEdit,
  parentName,
  parentFlat,
  own,
  issues,
  onGoto,
  onValidation,
  onNewVersion,
}: {
  template: StudioTemplate;
  versions: StudioVersion[];
  current: number;
  canEdit: boolean;
  parentName?: string;
  parentFlat: TemplateSpec | null;
  own: TemplateSpec;
  issues: Issue[];
  onGoto: (s?: SectionId) => void;
  onValidation: () => void;
  onNewVersion: (from?: number) => void;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(template.name);
  const [description, setDescription] = useState(template.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const saveIdentity = async () => {
    const res = await fetch(`/api/templates/${template.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, description }) });
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Couldn't save.");
    setEditing(false);
    setError(null);
    router.refresh();
  };
  const inherited = parentFlat
    ? ([
        ["Styles", "styles"],
        ["Counters", "counters"],
        ["Block rules", "blocks"],
        ["References", "refs"],
        ["Fields", "fields"],
      ] as const).map(([label, key]) => {
        const p = Object.keys(parentFlat[key]);
        const mine = Object.keys(own[key] ?? {});
        return { label, inherited: p.filter((k) => !mine.includes(k)).length, overridden: mine.filter((k) => p.includes(k)).length, added: mine.filter((k) => !p.includes(k)).length };
      })
    : [];

  return (
    <div className="grid h-full grid-cols-2 content-start items-start gap-4 overflow-y-auto p-6 xl:grid-cols-4">
      <Card title="Template Identity" action={canEdit && template.workspaceName && <button type="button" className="h-7 rounded-md border px-2 text-xs" onClick={() => setEditing(!editing)}>{editing ? "Cancel" : "Edit"}</button>}>
        {editing ? (
          <div className="flex flex-col gap-3">
            <Field label="Name" required>
              <TextInput value={name} onChange={setName} />
            </Field>
            <Field label="Description">
              <textarea className="min-h-20 rounded-md border border-neutral-200 p-2 text-sm" value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            {error && <p className="text-xs text-red-700">{error}</p>}
            <button type="button" className="h-8 self-start rounded-md bg-blue-600 px-3 text-sm text-white" onClick={() => void saveIdentity()}>
              Save
            </button>
          </div>
        ) : (
          <dl className="grid grid-cols-[6rem_1fr] gap-y-2.5 text-sm">
            <dt className="text-neutral-500">Name</dt>
            <dd className="font-medium">{template.name}</dd>
            <dt className="text-neutral-500">Slug</dt>
            <dd className="font-mono text-xs leading-5">{template.slug}</dd>
            <dt className="text-neutral-500">Description</dt>
            <dd>{template.description ?? <span className="text-neutral-400">—</span>}</dd>
            <dt className="text-neutral-500">Creator</dt>
            <dd>{template.createdBy}</dd>
            <dt className="text-neutral-500">Workspace</dt>
            <dd>{template.workspaceName ?? "System"}</dd>
          </dl>
        )}
      </Card>
      <VersionsCard template={template} versions={versions} current={current} canEdit={canEdit} onNewVersion={onNewVersion} hasDraft={versions.some((v) => v.status === "DRAFT")} />
      <Card title="Inheritance" action={<button type="button" className="h-7 rounded-md border px-2 text-xs" onClick={() => onGoto("settings")}>Edit</button>}>
        {parentName ? (
          <div className="flex flex-col gap-3 text-sm">
            <div>
              <div className="text-xs font-medium text-neutral-500">Extends</div>
              <div className="font-medium text-blue-700">• {parentName} (Published)</div>
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-neutral-500">Resolved from parent</div>
              <ul className="flex flex-col gap-1">
                {inherited.map((r) => (
                  <li key={r.label} className="flex items-center gap-2">
                    <Check className="size-3.5 text-emerald-600" />
                    <span className="flex-1">{r.label}</span>
                    <span className="text-xs text-neutral-500">
                      {r.inherited} inherited · {r.overridden} overridden · {r.added} new
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          <p className="text-sm text-neutral-500">This template doesn’t extend another; every setting is its own.</p>
        )}
      </Card>
      <Card title="Validation & Diagnostics">
        <div className="flex flex-col gap-2 text-sm">
          <div className={cn("flex items-center gap-2 font-medium", issues.length ? "text-red-700" : "text-emerald-700")}>
            {issues.length ? <CircleAlert className="size-4" /> : <CheckCircle2 className="size-4" />}
            {issues.length ? `${issues.length} issue${issues.length === 1 ? "" : "s"} found` : "No issues"}
          </div>
          <ul className="flex flex-col gap-1.5">
            {issues.slice(0, 4).map((i, n) => (
              <li key={n}>
                <button type="button" className="w-full rounded border border-red-100 bg-red-50/50 px-2 py-1 text-left text-xs hover:bg-red-50" onClick={() => onGoto(i.section)}>
                  {i.message}
                </button>
              </li>
            ))}
          </ul>
          {issues.length > 4 && (
            <button type="button" className="self-start text-xs text-blue-700 hover:underline" onClick={onValidation}>
              View all ({issues.length})
            </button>
          )}
        </div>
      </Card>
    </div>
  );
}

function VersionsCard({
  template,
  versions,
  current,
  canEdit,
  onNewVersion,
  hasDraft,
  big,
}: {
  template: StudioTemplate;
  versions: StudioVersion[];
  current: number;
  canEdit: boolean;
  onNewVersion: (from?: number) => void;
  hasDraft: boolean;
  big?: boolean;
}) {
  return (
    <Card
      title="Versions"
      action={
        canEdit &&
        !hasDraft && (
          <button type="button" className="h-7 rounded-md border px-2 text-xs" onClick={() => onNewVersion(versions[0]?.version)}>
            + New Version
          </button>
        )
      }
    >
      <table className={cn("w-full text-sm", big && "max-w-4xl")} data-versions="">
        <thead className="text-left text-xs text-neutral-500">
          <tr>
            <th className="pb-2 font-medium">Version</th>
            <th className="pb-2 font-medium">Status</th>
            <th className="pb-2 font-medium">Documents</th>
            <th className="pb-2 font-medium">{big ? "Created" : "Date"}</th>
            {big && <th className="pb-2 font-medium">Published</th>}
            {big && canEdit && <th />}
          </tr>
        </thead>
        <tbody>
          {versions.map((v) => (
            <tr key={v.version} className={cn("border-t", v.version === current && "bg-blue-50/50")}>
              <td className="py-2">
                <Link href={`/templates/${template.id}?v=${v.version}`} className="font-medium text-blue-700 hover:underline">
                  v{v.version}
                </Link>
              </td>
              <td className="py-2">
                <Badge variant="outline" className={cn("text-[10px]", STATUS_BADGE[v.status])}>
                  {v.status}
                </Badge>
              </td>
              <td className="py-2">{v.status === "DRAFT" ? "—" : v.documents}</td>
              <td className="py-2 text-neutral-600">{new Date(v.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</td>
              {big && <td className="py-2 text-neutral-600">{v.publishedAt ? new Date(v.publishedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—"}</td>}
              {big && canEdit && (
                <td className="py-2 text-right">
                  {!hasDraft && (
                    <button type="button" className="text-xs text-blue-700 hover:underline" onClick={() => onNewVersion(v.version)}>
                      New draft from v{v.version}
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function SettingsSection({
  parents,
  parentName,
  onChangeParent,
}: {
  parents: ParentOption[];
  parentName?: string;
  onChangeParent: (p: { slug: string; version: number; templateId: string } | null) => void;
}) {
  const { own, flat, readOnly, setOwn, parentFlat } = useStudio();
  const current = own.extends ? parents.find((p) => p.slug === own.extends!.id) : undefined;
  const [pick, setPick] = useState<string | undefined>(current ? `${current.templateId}@${own.extends!.version}` : undefined);
  const options = parents.flatMap((p) => p.versions.map((v) => ({ value: `${p.templateId}@${v}`, label: `${p.name} v${v}${p.system ? " (system)" : ""}` })));
  return (
    <div className="h-full overflow-y-auto">
      <div className="border-b px-5 py-4">
        <h2 className="text-base font-semibold">Inheritance &amp; Settings</h2>
        <p className="text-xs text-neutral-500">A child template inherits its parent’s keyed tables (styles, counters, rules, fields, palette) and can override or add entries. Lists — regions, generated pages, skeleton — replace the parent’s.</p>
      </div>
      <div className="flex max-w-2xl flex-col gap-6 p-5">
        <Field label="Extends" hint="Only published versions can be parents">
          <div className="flex gap-2">
            <Select
              value={pick}
              placeholder="(no parent)"
              options={options}
              disabled={readOnly}
              onChange={(v) => {
                setPick(v);
                if (!v) return;
                const [templateId, version] = v.split("@");
                const p = parents.find((x) => x.templateId === templateId)!;
                onChangeParent({ templateId, slug: p.slug, version: Number(version) });
              }}
            />
            {own.extends && !readOnly && (
              <button
                type="button"
                className="h-8 shrink-0 rounded-md border px-2 text-xs"
                title="Copy everything inherited into this version and drop the parent"
                onClick={() => {
                  setPick(undefined);
                  onChangeParent(null);
                }}
              >
                Detach
              </button>
            )}
          </div>
        </Field>
        {parentName && parentFlat && (
          <p className="text-sm text-neutral-600">
            Currently extends <span className="font-medium">{parentName}</span>: {Object.keys(parentFlat.styles).length} styles, {Object.keys(parentFlat.counters).length} counters, {Object.keys(parentFlat.blocks).length} block rules.
          </p>
        )}
        <Field label="Unknown blocks" hint="What happens to a block type this template doesn't know">
          <Select
            value={flat.onUnknownBlock}
            options={[
              { value: "fallbackParagraph", label: "Render as a paragraph" },
              { value: "error", label: "Report an error" },
            ]}
            disabled={readOnly}
            onChange={(v) => v && setOwn((o) => ({ ...o, onUnknownBlock: v }))}
          />
        </Field>
        <Field label="Authoring palette">
          <div className="flex items-center gap-2 text-sm text-neutral-600">
            {flat.authoring ? "On: the editor offers the palette's entries." : "Off: the editor offers every block type."}
            {!readOnly && !flat.authoring && (
              <button type="button" className="h-7 rounded-md border px-2 text-xs" onClick={() => setOwn((o) => ({ ...o, authoring: { palette: { paragraph: { label: "Text", base: "paragraph", focus: "text" } } } }))}>
                Start a palette
              </button>
            )}
          </div>
        </Field>
        <div className="text-xs text-neutral-500">Spec version {flat.specVersion}.</div>
      </div>
    </div>
  );
}

function Segmented<T extends string>({ value, onChange, options, name }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; icon?: LucideIcon; title?: string }[]; name: string }) {
  return (
    <div className="inline-flex rounded-md border bg-neutral-50 p-0.5" role="radiogroup" data-segmented={name}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          data-value={o.value}
          title={o.title}
          className={cn("inline-flex items-center gap-1 rounded px-2 py-0.5 whitespace-nowrap", value === o.value ? "bg-white font-medium text-neutral-900 shadow-sm" : "text-neutral-600 hover:text-neutral-900")}
          onClick={() => onChange(o.value)}
        >
          {o.icon && <o.icon className="size-3.5" />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A form that can't show what's in the spec says so instead of taking the studio down. */
class SectionBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: Error) {
    return { error: e.message };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="p-6 text-sm text-neutral-600" role="alert">
        This form can’t show this part of the spec ({this.state.error}). Edit it in JSON.
      </div>
    );
  }
}
