"use client";

import { FONT_FAMILIES } from "@block-editor/fonts";
import { listMacros } from "@block-editor/macros";
import { styleToCss } from "@block-editor/render-dom";
import { formatNumeral } from "@block-editor/resolver";
import { type LabelRun, type Numeral, type RegionSpec, resolveRule, type StyleSpec, type TemplateSpec } from "@block-editor/template";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bold,
  FilePlus2,
  Hash,
  Image as ImageIcon,
  Italic,
  ListTree,
  Lock,
  PanelBottom,
  PanelTop,
  Plus,
  Square,
  Stamp,
  Table2,
  Trash2,
  Type,
  Variable,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { DEV_FIELDS } from "@/editor/devFixture";
import { assetUrl, IMAGE_ACCEPT, uploadAsset } from "@/lib/assetClient";
import { cn } from "@/lib/utils";

import {
  applyStyle,
  type Band,
  type CanvasSelection,
  effectiveStyleOf,
  insertFieldTable,
  insertGenerated,
  insertImageLine,
  insertLine,
  insertRegion,
  moveRegion,
  moveWatermarkItem,
  newField,
  type NewRegionKind,
  pruneStyles,
  regionOf,
  removeRegion,
  removeWatermarkItem,
  type RunsAt,
  runsAt,
  type SampleBlock,
  setGenerated,
  setLines,
  setRunsAt,
  styleNameAt,
  styleRefOf,
  stylesOfLine,
  styleUses,
  updateLineImage,
  updateRegion,
  updateWatermarkItem,
  watermarkItemsAt,
  type WatermarkScope,
} from "./canvasModel";
import { useStudio } from "./context";
import { Chips, inputCls, Select, TextInput } from "./controls";
import { effectiveSpec, resolveStyle, sampleFieldValues, setRecordItem } from "./model";
import { NUMERALS, useBundledFonts } from "./records";
import { ANGLES, describeWatermark, PositionPicker, WatermarkLayer, WatermarkSections } from "./watermark";

// The visual ("Word-like") editor: the template as pages, one per region,
// with a ribbon. Template lines, headers and footers are edited in place;
// sample blocks show how author content will look. Formatting always lands
// on a style of the selected thing's own (canvasModel.applyStyle), named
// automatically.

const PAGE_PT = { A4: { w: 595.28, h: 841.89 }, Letter: { w: 612, h: 792 } } as const;
const SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72];
const LEADINGS = [1, 1.15, 1.3, 1.45, 1.5, 1.75, 2];
const SAMPLE_TITLE: Record<string, string> = { section: "Chapter heading", "section.2": "Section heading", figure: "An example caption", table: "An example caption" };
const SAMPLE_TEXT = "Body text in this section looks like this: its font, size, first-line indent, alignment and spacing.";
const MACROS = listMacros();

type RibbonTab = "home" | "insert" | "layout" | "band" | "table" | "generated" | "watermark" | "image";

const contentLess = (css: CSSProperties | undefined): CSSProperties => {
  const rest = { ...css };
  delete rest.breakAfter;
  delete rest.breakInside;
  delete rest.widows;
  delete rest.orphans;
  return rest;
};

function regionIdOf(flat: TemplateSpec, sel: CanvasSelection | null): string | undefined {
  if (!sel) return undefined;
  if (sel.kind === "entry") return flat.generated.find((g) => g.id === sel.gen)?.place.region;
  if (sel.kind === "watermark") return sel.region ?? (sel.scope === "document" ? undefined : sel.scope);
  return sel.region;
}

function sameSel(a: CanvasSelection | null, b: CanvasSelection): boolean {
  if (!a || a.kind !== b.kind) return false;
  switch (b.kind) {
    case "region":
      return a.kind === "region" && a.region === b.region;
    case "line":
      return a.kind === "line" && a.region === b.region && a.index === b.index && a.part === b.part && a.run === b.run;
    case "band":
      return a.kind === "band" && a.region === b.region && a.band === b.band && a.side === b.side && a.run === b.run;
    case "block":
      return a.kind === "block" && a.region === b.region && a.type === b.type && a.depth === b.depth && a.variant === b.variant;
    case "entry":
      return a.kind === "entry" && a.gen === b.gen && a.depth === b.depth;
    case "watermark":
      return a.kind === "watermark" && a.scope === b.scope && a.index === b.index;
  }
}

/** The runs the selection can take more runs into (a text line or a band slot). */
function runsTarget(flat: TemplateSpec, sel: CanvasSelection | null): RunsAt | null {
  if (sel?.kind === "band") return { kind: "band", region: sel.region, band: sel.band, side: sel.side };
  if (sel?.kind === "line" && !sel.part) {
    const line = regionOf(flat, sel.region)?.lines?.[sel.index];
    if (line && "runs" in line) return { kind: "line", region: sel.region, index: sel.index };
  }
  return null;
}

export function CanvasEditor({ sel, onSelect }: { sel: CanvasSelection | null; onSelect: (s: CanvasSelection | null) => void }) {
  const env = useStudio();
  const { own, flat, parentFlat, readOnly, setOwn } = env;
  useBundledFonts();
  const [zoom, setZoom] = useState(0.9);
  const [tab, setTab] = useState<RibbonTab>("home");
  const [fieldDialog, setFieldDialog] = useState<null | { inline: boolean }>(null);
  const [samples, setSamples] = useState(false);
  const sampleValues = useMemo(() => sampleFieldValues(flat.fields, DEV_FIELDS), [flat.fields]);
  const scroller = useRef<HTMLDivElement>(null);

  // A selection the spec no longer has (undo, JSON edits) falls back to its region.
  const valid = useMemo(() => {
    if (!sel) return null;
    if (sel.kind === "watermark") return watermarkItemsAt(flat, sel.scope)[sel.index] ? sel : sel.region ? ({ kind: "region", region: sel.region } as CanvasSelection) : null;
    const regionId = regionIdOf(flat, sel);
    const region = regionId ? regionOf(flat, regionId) : undefined;
    if (!region) return null;
    if (sel.kind === "line" && !region.lines?.[sel.index]) return { kind: "region", region: region.id } as CanvasSelection;
    if (sel.kind === "band" && !region[sel.band]) return { kind: "region", region: region.id } as CanvasSelection;
    if (sel.kind === "entry" && !flat.generated.find((g) => g.id === sel.gen)?.entries[sel.depth]) return { kind: "region", region: region.id } as CanvasSelection;
    return sel;
  }, [sel, flat]);

  useEffect(() => {
    scroller.current?.querySelector("[data-canvas-selected]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [valid]);

  const commit = (spec: TemplateSpec, next?: CanvasSelection | null) => {
    if (readOnly) return;
    setOwn(() => spec);
    if (next !== undefined) onSelect(next);
  };
  const prune = (spec: TemplateSpec, names: (string | undefined)[]) => pruneStyles(spec, parentFlat, effectiveSpec(spec, parentFlat), names);

  const regionId = regionIdOf(flat, valid);
  const region = regionId ? regionOf(flat, regionId) : undefined;
  const line = valid?.kind === "line" ? region?.lines?.[valid.index] : undefined;
  const gen = valid?.kind === "entry" ? flat.generated.find((g) => g.id === valid.gen) : valid?.kind === "block" && valid.type === "generated" ? flat.generated.find((g) => g.id === valid.variant) : undefined;
  const contextual: { id: RibbonTab; label: string }[] = [
    ...(valid?.kind === "band" ? [{ id: "band" as const, label: "Header & Footer" }] : []),
    ...(line && "fieldTable" in line ? [{ id: "table" as const, label: "Field Table" }] : []),
    ...(line && "image" in line ? [{ id: "image" as const, label: "Image" }] : []),
    ...(gen ? [{ id: "generated" as const, label: "Generated Page" }] : []),
    ...(valid?.kind === "watermark" ? [{ id: "watermark" as const, label: "Watermark" }] : []),
  ];
  const shownTab = ["home", "insert", "layout"].includes(tab) || contextual.some((c) => c.id === tab) ? tab : "home";

  // ---- edits -------------------------------------------------------------
  const deleteSelection = () => {
    if (!valid || readOnly) return;
    if (valid.kind === "watermark") {
      const item = watermarkItemsAt(flat, valid.scope)[valid.index];
      return commit(prune(removeWatermarkItem(own, flat, valid.scope, valid.index), [item && "text" in item ? item.style : undefined]), valid.region ? { kind: "region", region: valid.region } : null);
    }
    if ((valid.kind === "line" || valid.kind === "band") && valid.run !== undefined) {
      const at = runsTarget(flat, { ...valid, run: undefined } as CanvasSelection);
      const runs = at && runsAt(flat, at);
      if (!at || !runs) return;
      const gone = runs[valid.run]?.style;
      const rest = runs.filter((_, i) => i !== valid.run);
      return commit(prune(setRunsAt(own, flat, at, at.kind === "line" && !rest.length ? [{ lit: "" }] : rest), [gone]), { ...valid, run: undefined });
    }
    if (valid.kind === "line") {
      const gone = stylesOfLine(line);
      return commit(prune(setLines(own, flat, valid.region, (ls) => ls.filter((_, i) => i !== valid.index)), gone), { kind: "region", region: valid.region });
    }
    if (valid.kind === "band") {
      const band = region?.[valid.band];
      return commit(prune(updateRegion(own, flat, valid.region, (r) => ({ ...r, [valid.band]: null })), [band?.style, ...[band?.left, band?.center, band?.right].flatMap((rs) => (rs ?? []).map((r) => r.style))]), { kind: "region", region: valid.region });
    }
    if (gen) {
      const gone = Object.values(gen.entries).flatMap((e) => [e.style, e.unnumbered?.style]);
      return commit(prune(setGenerated(own, flat, (gs) => gs.filter((g) => g.id !== gen.id)), gone), { kind: "region", region: gen.place.region });
    }
  };

  const moveSelection = (delta: -1 | 1) => {
    if (!valid || readOnly) return;
    if (valid.kind === "watermark") {
      const j = valid.index + delta;
      if (j < 0 || j >= watermarkItemsAt(flat, valid.scope).length) return;
      return commit(moveWatermarkItem(own, flat, valid.scope, valid.index, delta), { ...valid, index: j });
    }
    if ((valid.kind === "line" || valid.kind === "band") && valid.run !== undefined) {
      const at = runsTarget(flat, { ...valid, run: undefined } as CanvasSelection);
      const runs = at ? [...(runsAt(flat, at) ?? [])] : [];
      const j = valid.run + delta;
      if (!at || j < 0 || j >= runs.length) return;
      [runs[valid.run], runs[j]] = [runs[j], runs[valid.run]];
      return commit(setRunsAt(own, flat, at, runs), { ...valid, run: j });
    }
    if (valid.kind === "line") {
      const n = region?.lines?.length ?? 0;
      const j = valid.index + delta;
      if (j < 0 || j >= n) return;
      return commit(
        setLines(own, flat, valid.region, (ls) => {
          const next = [...ls];
          [next[valid.index], next[j]] = [next[j], next[valid.index]];
          return next;
        }),
        { ...valid, index: j }
      );
    }
    if (valid.kind === "region") commit(moveRegion(own, flat, valid.region, delta));
  };

  /** Put a run into the selected line or band, with a style of its own. */
  const addRun = (run: LabelRun, base = { own, flat }) => {
    const at = runsTarget(base.flat, valid);
    if (!at || !valid || (valid.kind !== "line" && valid.kind !== "band")) return;
    const runs = runsAt(base.flat, at) ?? [];
    const index = valid.run !== undefined ? valid.run + 1 : runs.length;
    const prev = runs[index - 1];
    const spaced: LabelRun[] = prev && !("lit" in prev && /\s$/.test(prev.lit)) && !("lit" in run) ? [{ lit: " " }, run] : [run];
    let spec = setRunsAt(base.own, base.flat, at, [...runs.slice(0, index), ...spaced, ...runs.slice(index)]);
    const runSel: CanvasSelection = { ...valid, run: index + spaced.length - 1 };
    if (!("lit" in run)) spec = applyStyle(spec, effectiveSpec(spec, parentFlat), runSel, {});
    commit(spec, runSel);
  };

  const insertField = (key: string, inline: boolean, base = { own, flat }) => {
    if (!regionId) return;
    if (valid?.kind === "band" || (inline && runsTarget(base.flat, valid))) return addRun({ field: key }, base);
    const r = insertLine(base.own, base.flat, regionId, { runs: [{ field: key }] }, valid?.kind === "line" ? valid.index : undefined);
    commit(r.spec, { kind: "line", region: regionId, index: r.index });
  };

  const insertText = (inline: boolean) => {
    if (!regionId) return;
    if (valid?.kind === "band" || (inline && runsTarget(flat, valid))) return addRun({ lit: "Text" });
    const r = insertLine(own, flat, regionId, { runs: [{ lit: "Text" }] }, valid?.kind === "line" ? valid.index : undefined);
    commit(r.spec, { kind: "line", region: regionId, index: r.index });
  };

  const toggleBand = (band: Band) => {
    if (!region) return;
    if (region[band]) return commit(prune(updateRegion(own, flat, region.id, (r) => ({ ...r, [band]: null })), [region[band]?.style]), { kind: "region", region: region.id });
    let spec = updateRegion(own, flat, region.id, (r) => ({ ...r, [band]: region.pageNumbering ? { center: [{ pageNumber: true }] } : {} }));
    const s: CanvasSelection = { kind: "band", region: region.id, band, side: "center" };
    spec = applyStyle(spec, effectiveSpec(spec, parentFlat), s, { size: 9, align: "center" });
    commit(spec, s);
    setTab("band");
  };

  const [watermarkScope, setWatermarkScope] = useState<WatermarkScope | null>(null);
  const ctx: Ctx = { flat, sel: valid, onSelect, readOnly, commit, own, parentFlat, setTab, samples, sampleValues, openWatermark: () => setWatermarkScope(valid?.kind === "watermark" ? valid.scope : (regionId ?? "document")) };

  return (
    <div className="flex h-full min-h-0 flex-col" data-canvas-editor="">
      <Ribbon
        tab={shownTab}
        setTab={setTab}
        contextual={contextual}
        ctx={ctx}
        region={region}
        line={line}
        gen={gen}
        onDelete={deleteSelection}
        onMove={moveSelection}
        onInsertField={insertField}
        onNewField={(inline) => setFieldDialog({ inline })}
        onInsertText={insertText}
        onToggleBand={toggleBand}
        onPageNumber={() => addRun({ pageNumber: true })}
        onSamples={setSamples}
      />
      <div
        ref={scroller}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-auto bg-neutral-200/70 outline-none"
        onKeyDown={(e) => {
          const t = e.target as HTMLElement;
          if (t.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
          if (e.key === "Delete" || e.key === "Backspace") {
            e.preventDefault();
            deleteSelection();
          } else if (e.key === "Escape") onSelect(null);
          else if (e.altKey && e.key === "ArrowUp") moveSelection(-1);
          else if (e.altKey && e.key === "ArrowDown") moveSelection(1);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) onSelect(null);
        }}
      >
        <div className="flex flex-col items-center gap-10 px-10 py-8" style={{ zoom }}>
          {flat.regions.map((r, i) => (
            <RegionPage key={r.id} region={r} index={i} ctx={ctx} />
          ))}
        </div>
      </div>
      <div className="flex items-center gap-3 border-t bg-white px-3 py-1 text-xs text-neutral-600" data-canvas-status="">
        <span className="min-w-0 flex-1 truncate">{describe(flat, valid)}</span>
        <span className="flex items-center gap-1">
          <button type="button" className="rounded p-1 hover:bg-neutral-100" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(1)))}>
            <ZoomOut className="size-3.5" />
          </button>
          <span className="w-9 text-center">{Math.round(zoom * 100)}%</span>
          <button type="button" className="rounded p-1 hover:bg-neutral-100" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(1)))}>
            <ZoomIn className="size-3.5" />
          </button>
        </span>
      </div>
      <Dialog open={!!watermarkScope} onOpenChange={(o) => !o && setWatermarkScope(null)}>
        <DialogContent className="sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>Watermarks</DialogTitle>
            <DialogDescription>
              Text, an image, or both. Set one for the whole document, then per section: follow it, turn it off (e.g. the cover), or use a section’s own (e.g. a logo on the preliminaries).
            </DialogDescription>
          </DialogHeader>
          {watermarkScope && <WatermarkSections initial={watermarkScope} />}
          <DialogFooter>
            <button type="button" className="h-9 rounded-md bg-blue-600 px-3 text-sm font-medium text-white" onClick={() => setWatermarkScope(null)} data-watermark-done="">
              Done
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <NewFieldDialog
        open={!!fieldDialog}
        onClose={() => setFieldDialog(null)}
        onCreate={(label, type, required) => {
          const { key, field } = newField(flat, label, type);
          const withField = { ...field, required } as typeof field;
          const inline = !!fieldDialog?.inline;
          setFieldDialog(null);
          // Insert against the spec that has the field.
          const base = { own: setRecordItem(own, "fields", key, withField), flat: { ...flat, fields: { ...flat.fields, [key]: withField } } };
          if (regionId) insertField(key, inline, base);
          else {
            const r = insertLine(base.own, base.flat, flat.regions[0].id, { runs: [{ field: key }] });
            commit(r.spec, { kind: "line", region: flat.regions[0].id, index: r.index });
          }
        }}
      />
    </div>
  );
}

interface Ctx {
  flat: TemplateSpec;
  own: TemplateSpec;
  parentFlat: TemplateSpec | null;
  sel: CanvasSelection | null;
  onSelect: (s: CanvasSelection | null) => void;
  readOnly: boolean;
  commit: (spec: TemplateSpec, next?: CanvasSelection | null) => void;
  setTab: (t: RibbonTab) => void;
  openWatermark: () => void;
  /** Show sample data: style samples for author content, sample field values. */
  samples: boolean;
  sampleValues: Record<string, unknown>;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A field as the canvas shows it: `{{key}}`, or with sample data on, a sample value. */
function fieldText(ctx: Ctx, key: string): string {
  if (!ctx.samples) return `{{${key}}}`;
  const value = ctx.sampleValues[key];
  if (value === undefined) return `{{${key}}}`;
  const field = ctx.flat.fields[key];
  const date = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  if (date && field && "format" in field && field.format) return `${Number(date[3])} ${MONTHS[Number(date[2]) - 1]} ${date[1]}`;
  return String(value);
}

function describe(flat: TemplateSpec, sel: CanvasSelection | null): string {
  if (!sel) return "Click a line, header, footer or sample block to format it; insert from the ribbon.";
  const region = regionOf(flat, regionIdOf(flat, sel) ?? "");
  const where = region ? region.label : "";
  const ref = styleRefOf(flat, sel);
  const name = ref ? styleNameAt(flat, ref) : undefined;
  const style = ref ? (name ? ` · style ${name}${styleUses(flat, name) > 1 ? " (shared: formatting creates a copy)" : ""}` : " · no style yet (formatting creates one)") : "";
  switch (sel.kind) {
    case "region":
      return `Section ${where} (${region?.kind === "template" ? "fixed page" : "author content"})`;
    case "line":
      return `${where} › line ${sel.index + 1}${sel.part ? ` › ${sel.part} cells` : ""}${sel.run !== undefined ? ` › item ${sel.run + 1}` : ""}${style}`;
    case "band":
      return `${where} › ${sel.band} › ${sel.side}${sel.run !== undefined ? ` › item ${sel.run + 1}` : ""}${style}`;
    case "block":
      return `${where} › ${sel.type === "paragraph" ? "body text {{body}}" : `sample ${sel.type === "section" ? `heading level ${sel.depth}` : sel.type === "generated" ? "generated page title" : sel.type}`} · rule ${ref?.kind === "rule" ? ref.key : ""}${style}`;
    case "entry":
      return `${where} › ${flat.generated.find((g) => g.id === sel.gen)?.title} › entries at level ${sel.depth}${style}`;
    case "watermark": {
      const item = watermarkItemsAt(flat, sel.scope)[sel.index];
      const owner = sel.scope === "document" ? "the whole document’s" : `${regionOf(flat, sel.scope)?.label ?? sel.scope}’s own`;
      return `Watermark (${owner}) › item ${sel.index + 1}: ${item && "text" in item ? `text “${item.text}”` : "image"}${style}`;
    }
  }
}

// ---------------------------------------------------------------------------
// Ribbon
// ---------------------------------------------------------------------------

function Ribbon({
  tab,
  setTab,
  contextual,
  ctx,
  region,
  line,
  gen,
  onDelete,
  onMove,
  onInsertField,
  onNewField,
  onInsertText,
  onToggleBand,
  onPageNumber,
  onSamples,
}: {
  tab: RibbonTab;
  setTab: (t: RibbonTab) => void;
  contextual: { id: RibbonTab; label: string }[];
  ctx: Ctx;
  region: RegionSpec | undefined;
  line: RegionSpec["lines"] extends (infer L)[] | undefined ? L | undefined : never;
  gen: TemplateSpec["generated"][number] | undefined;
  onDelete: () => void;
  onMove: (d: -1 | 1) => void;
  onInsertField: (key: string, inline: boolean) => void;
  onNewField: (inline: boolean) => void;
  onInsertText: (inline: boolean) => void;
  onToggleBand: (b: Band) => void;
  onPageNumber: () => void;
  onSamples: (on: boolean) => void;
}) {
  const tabs: { id: RibbonTab; label: string }[] = [
    { id: "home", label: "Home" },
    { id: "insert", label: "Insert" },
    { id: "layout", label: "Layout" },
  ];
  return (
    <div className="border-b bg-white" data-ribbon="">
      <div className="flex items-end gap-0.5 border-b bg-neutral-50 px-2 pt-1" role="tablist">
        {[...tabs, ...contextual].map((t) => {
          const ctxTab = contextual.some((c) => c.id === t.id);
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              data-ribbon-tab={t.id}
              className={cn(
                "-mb-px rounded-t-md border border-transparent px-3 py-1 text-xs",
                tab === t.id ? "border-neutral-200 border-b-white bg-white font-medium text-neutral-900" : "text-neutral-600 hover:text-neutral-900",
                ctxTab && (tab === t.id ? "text-amber-800" : "text-amber-700")
              )}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      <div className="flex h-[5.5rem] items-stretch overflow-x-auto px-1 py-1">
        {tab === "home" && <HomeTab ctx={ctx} onDelete={onDelete} onMove={onMove} />}
        {tab === "insert" && <InsertTab ctx={ctx} region={region} onInsertField={onInsertField} onNewField={onNewField} onInsertText={onInsertText} onToggleBand={onToggleBand} onPageNumber={onPageNumber} />}
        {tab === "layout" && <LayoutTab ctx={ctx} region={region} />}
        {tab === "band" && <BandTab ctx={ctx} region={region} onToggleBand={onToggleBand} onPageNumber={onPageNumber} onInsertText={onInsertText} onInsertField={onInsertField} onNewField={onNewField} />}
        {tab === "table" && line && "fieldTable" in line && <TableTab ctx={ctx} line={line} onDelete={onDelete} />}
        {tab === "generated" && gen && <GeneratedTab ctx={ctx} gen={gen} onDelete={onDelete} />}
        {tab === "watermark" && <WatermarkTab ctx={ctx} onDelete={onDelete} onMove={onMove} />}
        {tab === "image" && line && "image" in line && <ImageTab ctx={ctx} line={line} onDelete={onDelete} />}
        <div className="ml-auto flex shrink-0 flex-col border-l border-neutral-200 px-3" data-ribbon-group="View">
          <label className="flex flex-1 cursor-pointer flex-col items-center justify-center gap-1.5 text-[11px] text-neutral-700" title="Show sample author content and sample field values on the pages. Sample data isn't saved and doesn't print.">
            <Switch checked={ctx.samples} onCheckedChange={onSamples} aria-label="Sample data" data-sample-toggle="" />
            Sample data
          </label>
          <div className="pt-0.5 text-center text-[10px] text-neutral-500">View</div>
        </div>
      </div>
    </div>
  );
}

function Group({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className="flex shrink-0 flex-col border-r border-neutral-200 px-2 last:border-r-0" data-ribbon-group={label}>
      <div className={cn("flex flex-1 items-center gap-1", className)}>{children}</div>
      <div className="pt-0.5 text-center text-[10px] text-neutral-500">{label}</div>
    </div>
  );
}

function Big({ icon: Icon, label, onClick, disabled, active, ...rest }: { icon: typeof Bold; label: string; onClick?: () => void; disabled?: boolean; active?: boolean } & Omit<React.ComponentProps<"button">, "onClick">) {
  return (
    <button
      type="button"
      className={cn("flex h-full min-w-14 flex-col items-center justify-center gap-0.5 rounded px-1.5 text-[11px] leading-tight text-neutral-800 hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-transparent", active && "bg-blue-50 text-blue-800")}
      disabled={disabled}
      onClick={onClick}
      {...rest}
    >
      <Icon className="size-5" />
      <span className="flex items-center gap-0.5 whitespace-nowrap">{label}</span>
    </button>
  );
}

function Small({ icon: Icon, label, onClick, disabled, active, showLabel, ...rest }: { icon: typeof Bold; label: string; onClick?: () => void; disabled?: boolean; active?: boolean; showLabel?: boolean } & Omit<React.ComponentProps<"button">, "onClick">) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={cn("inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded px-1 text-xs text-neutral-800 hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-transparent", active && "bg-blue-100 text-blue-800 hover:bg-blue-100")}
      disabled={disabled}
      onClick={onClick}
      {...rest}
    >
      <Icon className="size-4" />
      {showLabel && label}
    </button>
  );
}

const mini = cn(inputCls, "h-7 text-xs");

function HomeTab({ ctx, onDelete, onMove }: { ctx: Ctx; onDelete: () => void; onMove: (d: -1 | 1) => void }) {
  const { flat, sel, readOnly, own, commit } = ctx;
  const ref = sel ? styleRefOf(flat, sel) : null;
  const name = ref ? styleNameAt(flat, ref) : undefined;
  const st = sel ? effectiveStyleOf(flat, sel) : {};
  const off = !ref || readOnly;
  const apply = (p: Partial<StyleSpec>) => sel && commit(applyStyle(own, flat, sel, p));
  // Switching a property off: drop it, unless something inherited would show through.
  const inheritedOf = (k: keyof StyleSpec) => {
    if (!name || !flat.styles[name]?.inherit) return undefined;
    return resolveStyle(flat.styles, flat.styles[name].inherit!)[k as keyof ReturnType<typeof resolveStyle>];
  };
  const toggle = (k: "bold" | "italic" | "smallCaps") => apply({ [k]: st[k] ? (inheritedOf(k) ? false : undefined) : true });
  const rule = (k: "border" | "borderTop" | "borderBottom") => apply({ [k]: st[k] && st[k]!.width > 0 ? (inheritedOf(k) ? { width: 0 } : undefined) : { width: 0.75, color: "#333333" } });
  const size = st.size ?? 11;
  const step = (d: 1 | -1) => apply({ size: d > 0 ? (SIZES.find((s) => s > size) ?? size + 4) : ([...SIZES].reverse().find((s) => s < size) ?? Math.max(1, size - 1)) });
  const isRun = !!sel && (sel.kind === "line" || sel.kind === "band") && sel.run !== undefined;
  const canMove = !!sel && (sel.kind === "line" || sel.kind === "watermark" || isRun);
  const canDelete = !!sel && (sel.kind === "line" || sel.kind === "band" || sel.kind === "entry" || sel.kind === "watermark" || (sel.kind === "block" && sel.type === "generated"));

  return (
    <>
      <Group label="Style" className="flex-col items-stretch justify-center gap-0.5">
        <div className={cn("flex h-7 w-36 items-center gap-1 truncate rounded border px-2 font-mono text-xs", name ? "border-blue-200 bg-blue-50 text-blue-800" : "border-dashed text-neutral-400")} title={name ? "Created and named automatically" : undefined} data-canvas-style={name ?? ""}>
          {name ?? (ref ? "(made on first change)" : "—")}
        </div>
        <div className="w-36 truncate text-[10px] text-neutral-500">{name && flat.styles[name]?.inherit ? `based on ${flat.styles[name].inherit}` : isRun ? "on top of the line's style" : ""}</div>
      </Group>
      <Group label="Font" className="flex-col items-start justify-center gap-1">
        <div className="flex gap-1">
          <select className={cn(mini, "w-40")} value={st.font ?? ""} disabled={off} aria-label="Font" onChange={(e) => apply({ font: e.target.value || undefined })}>
            <option value="">(inherit)</option>
            {FONT_FAMILIES.map((f) => (
              <option key={f.family} value={f.family} style={{ fontFamily: `"${f.family}"` }}>
                {f.family}
              </option>
            ))}
          </select>
          <input
            className={cn(mini, "w-16")}
            type="number"
            min={1}
            step={0.5}
            list="canvas-sizes"
            value={st.size ?? ""}
            disabled={off}
            aria-label="Font size"
            onChange={(e) => Number.isFinite(e.target.valueAsNumber) && e.target.valueAsNumber > 0 && apply({ size: e.target.valueAsNumber })}
          />
          <datalist id="canvas-sizes">
            {SIZES.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
        <div className="flex items-center gap-0.5">
          <Small icon={Bold} label="Bold" active={!!st.bold} disabled={off} onClick={() => toggle("bold")} data-format="bold" />
          <Small icon={Italic} label="Italic" active={!!st.italic} disabled={off} onClick={() => toggle("italic")} data-format="italic" />
          <button type="button" title="Small caps" aria-pressed={!!st.smallCaps} disabled={off} className={cn("h-7 rounded px-1.5 text-xs [font-variant:small-caps] hover:bg-neutral-100 disabled:opacity-40", st.smallCaps && "bg-blue-100 text-blue-800")} onClick={() => toggle("smallCaps")}>
            Sc
          </button>
          <button type="button" title="Grow font" disabled={off} className="h-7 rounded px-1.5 text-xs hover:bg-neutral-100 disabled:opacity-40" onClick={() => step(1)}>
            A<sup>+</sup>
          </button>
          <button type="button" title="Shrink font" disabled={off} className="h-7 rounded px-1.5 text-xs hover:bg-neutral-100 disabled:opacity-40" onClick={() => step(-1)}>
            A<sup>−</sup>
          </button>
          <label className={cn("relative flex h-7 w-7 cursor-pointer flex-col items-center justify-center rounded hover:bg-neutral-100", off && "pointer-events-none opacity-40")} title="Font colour">
            <span className="text-xs font-semibold leading-none">A</span>
            <span className="mt-0.5 h-1 w-4 rounded-sm" style={{ background: st.color ?? "#111111" }} />
            <input type="color" className="absolute inset-0 opacity-0" value={/^#[0-9a-f]{6}$/i.test(st.color ?? "") ? st.color : "#111111"} disabled={off} aria-label="Font colour" onChange={(e) => apply({ color: e.target.value })} />
          </label>
        </div>
      </Group>
      <Group label="Paragraph" className="flex-col items-start justify-center gap-1">
        <div className="flex items-center gap-0.5">
          {(
            [
              ["left", AlignLeft],
              ["center", AlignCenter],
              ["right", AlignRight],
              ["justify", AlignJustify],
            ] as const
          ).map(([a, Icon]) => (
            <Small key={a} icon={Icon} label={`Align ${a}`} active={st.align === a} disabled={off || isRun} onClick={() => apply({ align: a })} data-align={a} />
          ))}
          <select className={cn(mini, "ml-1 w-20")} value={st.leading ?? ""} disabled={off || isRun} aria-label="Line spacing" title="Line spacing" onChange={(e) => apply({ leading: e.target.value ? Number(e.target.value) : undefined })}>
            <option value="">↕ —</option>
            {[...new Set([...LEADINGS, ...(st.leading ? [st.leading] : [])])].sort().map((l) => (
              <option key={l} value={l}>
                ↕ {l}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-1 text-[10px] text-neutral-500">
          <Spin label="Before" value={st.spaceBefore} disabled={off || isRun} onChange={(v) => apply({ spaceBefore: v })} />
          <Spin label="After" value={st.spaceAfter} disabled={off || isRun} onChange={(v) => apply({ spaceAfter: v })} />
          <Spin label="Indent" value={st.indentLeft} disabled={off || isRun} onChange={(v) => apply({ indentLeft: v })} />
          <Spin label="1st line" value={st.indentFirstLine} disabled={off || isRun} onChange={(v) => apply({ indentFirstLine: v })} />
        </div>
      </Group>
      <Group label="Borders & Shading" className="flex-col items-start justify-center gap-1">
        <div className="flex items-center gap-0.5">
          <Small icon={Square} label="Box border" active={!!st.border && st.border.width > 0} disabled={off || isRun} onClick={() => rule("border")} />
          <Small icon={PanelTop} label="Rule above" active={!!st.borderTop && st.borderTop.width > 0} disabled={off || isRun} onClick={() => rule("borderTop")} />
          <Small icon={PanelBottom} label="Rule below" active={!!st.borderBottom && st.borderBottom.width > 0} disabled={off || isRun} onClick={() => rule("borderBottom")} />
          <label className={cn("relative flex h-7 items-center gap-1 rounded px-1 text-xs hover:bg-neutral-100", (off || isRun) && "pointer-events-none opacity-40")} title="Shading">
            <span className="size-4 rounded-sm border" style={{ background: st.background ?? "transparent" }} />
            Shade
            <input type="color" className="absolute inset-0 opacity-0" value={/^#[0-9a-f]{6}$/i.test(st.background ?? "") ? st.background : "#ffffff"} disabled={off || isRun} aria-label="Shading" onChange={(e) => apply({ background: e.target.value })} />
          </label>
          {st.background && (
            <button type="button" className="text-[10px] text-neutral-500 hover:underline" disabled={off} onClick={() => apply({ background: undefined })}>
              clear
            </button>
          )}
        </div>
        <div className="flex items-center gap-1 text-[10px] text-neutral-500">
          <Spin label="Width %" value={st.width} max={100} disabled={off || isRun} onChange={(v) => apply({ width: v && v > 0 ? Math.min(100, v) : undefined })} />
          <Spin label="Padding" value={typeof st.padding === "number" ? st.padding : undefined} disabled={off || isRun} onChange={(v) => apply({ padding: v })} />
        </div>
      </Group>
      <Group label="Arrange">
        <div className="grid grid-cols-2 gap-0.5">
          <Small icon={isRun ? ArrowLeft : ArrowUp} label={isRun ? "Move left" : "Move up"} disabled={readOnly || !canMove} onClick={() => onMove(-1)} />
          <Small icon={isRun ? ArrowRight : ArrowDown} label={isRun ? "Move right" : "Move down"} disabled={readOnly || !canMove} onClick={() => onMove(1)} />
        </div>
        <Big icon={Trash2} label="Delete" disabled={readOnly || !canDelete} onClick={onDelete} data-canvas-delete="" />
      </Group>
    </>
  );
}

/** A compact labelled number input for points. */
function Spin({ label, value, onChange, disabled, max }: { label: string; value: number | undefined; onChange: (v: number | undefined) => void; disabled?: boolean; max?: number }) {
  return (
    <label className="flex items-center gap-0.5" title={`${label} (pt)`}>
      {label}
      <input
        type="number"
        className="h-6 w-11 rounded border border-neutral-200 px-1 text-xs text-neutral-800 disabled:bg-neutral-50"
        value={value ?? ""}
        min={0}
        max={max}
        step={1}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange(e.target.value === "" ? undefined : Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : undefined)}
      />
    </label>
  );
}

function FieldMenu({ ctx, label, onInsertField, onNewField, inlineOnly }: { ctx: Ctx; label: string; onInsertField: (k: string, inline: boolean) => void; onNewField: (inline: boolean) => void; inlineOnly?: boolean }) {
  const { flat, sel, readOnly } = ctx;
  const canInline = !!runsTarget(flat, sel);
  const [inline, setInline] = useState(false);
  const into = inlineOnly || (inline && canInline);
  const fields = Object.entries(flat.fields);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={readOnly || !regionIdOf(flat, sel)}>
        <Big icon={Variable} label={label} data-insert="field" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {!inlineOnly && canInline && (
          <>
            <DropdownMenuCheckboxItem checked={inline} onSelect={(e) => e.preventDefault()} onCheckedChange={(v) => setInline(!!v)}>
              Into the selected line
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuLabel className="text-xs text-neutral-500">{into ? "Add to the selected line" : "Add as a new line, with its own style"}</DropdownMenuLabel>
        {fields.map(([key, f]) => (
          <DropdownMenuItem key={key} onSelect={() => onInsertField(key, into)} data-field-option={key}>
            <Variable className="size-3.5" />
            <span className="flex-1 truncate">{f.label}</span>
            <span className="font-mono text-[10px] text-neutral-400">{"computed" in f ? "computed" : f.type}</span>
          </DropdownMenuItem>
        ))}
        {fields.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem onSelect={() => onNewField(into)} data-new-field="">
          <Plus className="size-3.5" /> New field…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function InsertTab({
  ctx,
  region,
  onInsertField,
  onNewField,
  onInsertText,
  onToggleBand,
  onPageNumber,
}: {
  ctx: Ctx;
  region: RegionSpec | undefined;
  onInsertField: (k: string, inline: boolean) => void;
  onNewField: (inline: boolean) => void;
  onInsertText: (inline: boolean) => void;
  onToggleBand: (b: Band) => void;
  onPageNumber: () => void;
}) {
  const { flat, own, sel, readOnly, commit, setTab } = ctx;
  const { assetOwner, setOwn, parentFlat } = useStudio();
  const content = region?.kind === "content";
  const imageInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const insertImage = async (file: File | undefined) => {
    if (!file || !region) return;
    setUploading(true);
    try {
      const id = await uploadAsset(file, assetOwner);
      const after = sel?.kind === "line" && sel.region === region.id ? sel.index : undefined;
      const index = after === undefined ? (region.lines?.length ?? 0) : after + 1;
      // The spec may have changed while uploading: insert into the latest.
      setOwn((o) => insertImageLine(o, effectiveSpec(o, parentFlat), region.id, id, after).spec);
      ctx.onSelect({ kind: "line", region: region.id, index });
      setTab("image");
    } catch (e) {
      window.alert((e as Error).message);
    } finally {
      setUploading(false);
    }
  };
  const sections: { kind: NewRegionKind; label: string; hint: string }[] = [
    { kind: "cover", label: "Cover page", hint: "A fixed page: fields and text only" },
    { kind: "front", label: "Front matter", hint: "Author content, i, ii, iii" },
    { kind: "body", label: "Main text", hint: "Author content, 1, 2, 3" },
    { kind: "back", label: "Back matter", hint: "Author content, numbering continues" },
  ];
  return (
    <>
      <Group label="Sections">
        <DropdownMenu>
          <DropdownMenuTrigger asChild disabled={readOnly}>
            <Big icon={FilePlus2} label="Section ▾" data-insert="section" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel className="text-xs text-neutral-500">{region ? `After ${region.label}` : "At the end"}</DropdownMenuLabel>
            {sections.map((s) => (
              <DropdownMenuItem
                key={s.kind}
                data-section-kind={s.kind}
                onSelect={() => {
                  const r = insertRegion(own, flat, s.kind, region?.id);
                  commit(r.spec, { kind: "region", region: r.id });
                }}
              >
                <div className="flex flex-col">
                  <span>{s.label}</span>
                  <span className="text-[11px] text-neutral-500">{s.hint}</span>
                </div>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </Group>
      <Group label="Fields & Text">
        <FieldMenu ctx={ctx} label="Field ▾" onInsertField={onInsertField} onNewField={onNewField} />
        <Big icon={Type} label="Text" disabled={readOnly || !region} onClick={() => onInsertText(false)} data-insert="text" />
        <Big icon={ImageIcon} label={uploading ? "Uploading…" : "Image"} disabled={readOnly || !region || uploading} title="A logo or crest in the flow, e.g. on the cover" onClick={() => imageInput.current?.click()} data-insert="image" />
        <input
          ref={imageInput}
          type="file"
          accept={IMAGE_ACCEPT}
          className="hidden"
          data-insert-image-file=""
          onChange={(e) => {
            void insertImage(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <Big
          icon={Table2}
          label="Field table"
          disabled={readOnly || !region || !Object.keys(flat.fields).length}
          data-insert="field-table"
          onClick={() => {
            if (!region) return;
            const fields = Object.entries(flat.fields)
              .filter(([, f]) => !("computed" in f))
              .map(([k]) => k)
              .slice(0, 3);
            const r = insertFieldTable(own, flat, region.id, fields.length ? fields : Object.keys(flat.fields).slice(0, 1), sel?.kind === "line" ? sel.index : undefined);
            commit(r.spec, { kind: "line", region: region.id, index: r.index });
            setTab("table");
          }}
        />
      </Group>
      <Group label="Header & Footer">
        <Big icon={PanelTop} label={region?.header ? "Remove header" : "Header"} disabled={readOnly || !region} onClick={() => onToggleBand("header")} data-insert="header" />
        <Big icon={PanelBottom} label={region?.footer ? "Remove footer" : "Footer"} disabled={readOnly || !region} onClick={() => onToggleBand("footer")} data-insert="footer" />
        <Big icon={Hash} label="Page number" disabled={readOnly || sel?.kind !== "band" || !region?.pageNumbering} title={sel?.kind !== "band" ? "Select a header or footer first" : !region?.pageNumbering ? "This section has no page numbers (Layout)" : undefined} onClick={onPageNumber} data-insert="page-number" />
      </Group>
      <Group label="Generated">
        <DropdownMenu>
          <DropdownMenuTrigger asChild disabled={readOnly || !content}>
            <Big icon={ListTree} label="Generated page ▾" title={!content ? "Select an author-content section" : undefined} data-insert="generated" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {MACROS.map((m) => (
              <DropdownMenuItem
                key={m.name}
                data-macro={m.name}
                onSelect={() => {
                  if (!region) return;
                  const r = insertGenerated(own, flat, region.id, m);
                  commit(r.spec, { kind: "block", region: region.id, type: "generated", depth: 0, variant: r.id });
                }}
              >
                {m.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </Group>
    </>
  );
}

function LayoutTab({ ctx, region }: { ctx: Ctx; region: RegionSpec | undefined }) {
  const { flat, own, readOnly, commit, onSelect } = ctx;
  const page = flat.page;
  const setPage = (p: Partial<typeof page>) => commit({ ...own, page: { ...page, ...p } });
  const setRegion = (fn: (r: RegionSpec) => RegionSpec) => region && commit(updateRegion(own, flat, region.id, fn));
  const n = region?.pageNumbering;
  const b = region?.border;
  const base = flat.styles.base;
  const off = readOnly || !region;
  return (
    <>
      <Group label="Page setup" className="flex-col items-start justify-center gap-1">
        <div className="flex items-center gap-1">
          <select className={cn(mini, "w-20")} value={page.size} disabled={readOnly} aria-label="Paper size" onChange={(e) => setPage({ size: e.target.value as "A4" | "Letter" })}>
            <option value="A4">A4</option>
            <option value="Letter">Letter</option>
          </select>
          <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={page.facing} disabled={readOnly} onChange={(e) => setPage({ facing: e.target.checked })} /> Facing pages
          </label>
        </div>
        <div className="flex gap-1 text-[10px] text-neutral-500">
          {(["top", "bottom", page.facing ? "inner" : "inner", "outer"] as const).map((k) => (
            <Spin key={k} label={k === "inner" ? (page.facing ? "Inner" : "Left") : k === "outer" ? (page.facing ? "Outer" : "Right") : k[0].toUpperCase() + k.slice(1)} value={page.margins[k]} disabled={readOnly} onChange={(v) => setPage({ margins: { ...page.margins, [k]: v ?? 0 } })} />
          ))}
        </div>
      </Group>
      <Group label={region ? `Section: ${region.label}` : "Section"} className="flex-col items-start justify-center gap-1">
        <div className="flex items-center gap-1">
          <TextInput className="h-7 w-36 text-xs" value={region?.label} disabled={off} aria-label="Section name" onChange={(label) => label && setRegion((r) => ({ ...r, label }))} />
          <select
            className={cn(mini, "w-32")}
            value={region?.kind ?? ""}
            disabled={off}
            aria-label="Section kind"
            onChange={(e) => setRegion((r) => (e.target.value === "template" ? { ...r, kind: "template", topLevel: undefined, levels: undefined } : { ...r, kind: "content" }))}
          >
            <option value="content">Author content</option>
            <option value="template">Fixed page</option>
          </select>
        </div>
        <div className="flex items-center gap-1">
          <select className={cn(mini, "w-28")} value={region?.role ?? ""} disabled={off} aria-label="Role" title="Role: content moves between templates by it" onChange={(e) => setRegion((r) => ({ ...r, role: (e.target.value || undefined) as RegionSpec["role"] }))}>
            <option value="">(no role)</option>
            <option value="front">Front</option>
            <option value="body">Body</option>
            <option value="back">Back</option>
          </select>
          <select className={cn(mini, "w-40")} value={region?.startOnPage ?? "next"} disabled={off} aria-label="Starts on" onChange={(e) => setRegion((r) => ({ ...r, startOnPage: e.target.value === "recto" ? "recto" : undefined }))}>
            <option value="next">Starts on a new page</option>
            <option value="recto">Starts on a right page</option>
          </select>
        </div>
      </Group>
      <Group label="Page numbers" className="flex-col items-start justify-center gap-1">
        <select
          className={cn(mini, "w-32")}
          value={n?.numeral ?? ""}
          disabled={off}
          aria-label="Page numbers"
          onChange={(e) => setRegion((r) => ({ ...r, pageNumbering: e.target.value ? { ...(r.pageNumbering ?? { start: 1 }), numeral: e.target.value as Numeral } : null }))}
        >
          <option value="">None</option>
          {NUMERALS.map((x) => (
            <option key={x.value} value={x.value}>
              {x.label}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-1">
          <select className={cn(mini, "w-24")} value={n?.start === "continue" ? "continue" : "number"} disabled={off || !n} aria-label="Start numbering" onChange={(e) => n && setRegion((r) => ({ ...r, pageNumbering: { ...n, start: e.target.value === "continue" ? "continue" : 1 } }))}>
            <option value="number">Start at</option>
            <option value="continue">Continue</option>
          </select>
          {n && n.start !== "continue" && (
            <input type="number" className="h-7 w-12 rounded border border-neutral-200 px-1 text-xs" min={0} step={1} value={n.start} disabled={off} aria-label="First page number" onChange={(e) => Number.isInteger(e.target.valueAsNumber) && setRegion((r) => ({ ...r, pageNumbering: { ...n, start: Math.max(0, e.target.valueAsNumber) } }))} />
          )}
        </div>
      </Group>
      <Group label="Page border" className="flex-col items-start justify-center gap-1">
        <label className="flex items-center gap-1 text-xs">
          <input type="checkbox" checked={!!b} disabled={off} onChange={(e) => setRegion((r) => ({ ...r, border: e.target.checked ? { width: 0.75, inset: 24 } : null }))} /> Border
        </label>
        <div className="flex items-center gap-1 text-[10px] text-neutral-500">
          <Spin label="Width" value={b?.width} disabled={off || !b} onChange={(v) => b && v && v > 0 && setRegion((r) => ({ ...r, border: { ...b, width: v } }))} />
          <Spin label="Inset" value={b?.inset} disabled={off || !b} onChange={(v) => b && setRegion((r) => ({ ...r, border: { ...b, inset: v } }))} />
          <input type="color" className="h-6 w-6" value={/^#[0-9a-f]{6}$/i.test(b?.color ?? "") ? b!.color : "#000000"} disabled={off || !b} aria-label="Border colour" onChange={(e) => b && setRegion((r) => ({ ...r, border: { ...b, color: e.target.value } }))} />
        </div>
      </Group>
      <Group label="Arrange sections">
        <div className="grid grid-cols-1 gap-0.5">
          <Small icon={ArrowUp} label="Move section up" disabled={off || flat.regions[0]?.id === region?.id} onClick={() => region && commit(moveRegion(own, flat, region.id, -1))} />
          <Small icon={ArrowDown} label="Move section down" disabled={off || flat.regions.at(-1)?.id === region?.id} onClick={() => region && commit(moveRegion(own, flat, region.id, 1))} />
        </div>
        <Big
          icon={Trash2}
          label="Delete section"
          disabled={off || flat.regions.length < 2}
          data-delete-section=""
          onClick={() => {
            if (!region || !window.confirm(`Delete the section “${region.label}”? Documents' content in it moves to another section by role.`)) return;
            commit(removeRegion(own, flat, region.id));
            onSelect(null);
          }}
        />
      </Group>
      <Group label="Watermark">
        <Big icon={Stamp} label={region && region.watermark !== undefined ? (region.watermark ? "Section's own" : "Off here") : flat.watermark ? "Document's" : "Watermark"} disabled={readOnly} onClick={ctx.openWatermark} data-layout="watermark" />
      </Group>
      <Group label="Default text" className="flex-col items-start justify-center gap-1">
        <select className={cn(mini, "w-40")} value={base?.font ?? ""} disabled={readOnly || !base} aria-label="Default font" title="The base style every style starts from" onChange={(e) => base && commit(setRecordItem(own, "styles", "base", { ...base, font: e.target.value || undefined }))}>
          <option value="">(none)</option>
          {FONT_FAMILIES.map((f) => (
            <option key={f.family} value={f.family}>
              {f.family}
            </option>
          ))}
        </select>
        <div className="text-[10px] text-neutral-500">
          <Spin label="Size" value={base?.size} disabled={readOnly || !base} onChange={(v) => base && v && commit(setRecordItem(own, "styles", "base", { ...base, size: v }))} />
        </div>
      </Group>
    </>
  );
}

function BandTab({
  ctx,
  region,
  onToggleBand,
  onPageNumber,
  onInsertText,
  onInsertField,
  onNewField,
}: {
  ctx: Ctx;
  region: RegionSpec | undefined;
  onToggleBand: (b: Band) => void;
  onPageNumber: () => void;
  onInsertText: (inline: boolean) => void;
  onInsertField: (k: string, inline: boolean) => void;
  onNewField: (inline: boolean) => void;
}) {
  const { sel, readOnly, onSelect } = ctx;
  if (sel?.kind !== "band" || !region) return null;
  return (
    <>
      <Group label="Insert">
        <Big icon={Hash} label="Page number" disabled={readOnly || !region.pageNumbering} onClick={onPageNumber} />
        <FieldMenu ctx={ctx} label="Field ▾" inlineOnly onInsertField={onInsertField} onNewField={onNewField} />
        <Big icon={Type} label="Text" disabled={readOnly} onClick={() => onInsertText(true)} />
      </Group>
      <Group label="Position">
        {(["left", "center", "right"] as const).map((side) => (
          <Big key={side} icon={side === "left" ? AlignLeft : side === "center" ? AlignCenter : AlignRight} label={side[0].toUpperCase() + side.slice(1)} active={sel.side === side} onClick={() => onSelect({ kind: "band", region: region.id, band: sel.band, side })} />
        ))}
      </Group>
      <Group label="Go to">
        <Big icon={sel.band === "header" ? PanelBottom : PanelTop} label={sel.band === "header" ? "Footer" : "Header"} disabled={!region[sel.band === "header" ? "footer" : "header"]} onClick={() => onSelect({ kind: "band", region: region.id, band: sel.band === "header" ? "footer" : "header", side: "center" })} />
      </Group>
      <Group label="Close">
        <Big icon={Trash2} label={`Remove ${sel.band}`} disabled={readOnly} onClick={() => onToggleBand(sel.band)} />
      </Group>
    </>
  );
}

function TableTab({ ctx, line, onDelete }: { ctx: Ctx; line: Extract<NonNullable<RegionSpec["lines"]>[number], { fieldTable: unknown }>; onDelete: () => void }) {
  const { flat, own, sel, readOnly, commit, onSelect } = ctx;
  if (sel?.kind !== "line") return null;
  return (
    <>
      <Group label="Rows (one per field)" className="w-[28rem]">
        <div className="w-full">
          <Chips
            values={line.fieldTable.fields}
            options={Object.keys(flat.fields)}
            disabled={readOnly}
            onChange={(fields) => fields.length && commit(setLines(own, flat, sel.region, (ls) => ls.map((l, i) => (i === sel.index && "fieldTable" in l ? { ...l, fieldTable: { ...l.fieldTable, fields } } : l))))}
          />
        </div>
      </Group>
      <Group label="Format">
        <Big icon={Square} label="Frame" active={!sel.part} onClick={() => onSelect({ kind: "line", region: sel.region, index: sel.index })} />
        <Big icon={Bold} label="Labels" active={sel.part === "label"} onClick={() => onSelect({ kind: "line", region: sel.region, index: sel.index, part: "label" })} />
        <Big icon={Type} label="Values" active={sel.part === "value"} onClick={() => onSelect({ kind: "line", region: sel.region, index: sel.index, part: "value" })} />
      </Group>
      <Group label="Table">
        <Big icon={Trash2} label="Delete table" disabled={readOnly} onClick={onDelete} />
      </Group>
    </>
  );
}

function GeneratedTab({ ctx, gen, onDelete }: { ctx: Ctx; gen: TemplateSpec["generated"][number]; onDelete: () => void }) {
  const { flat, own, sel, readOnly, commit, onSelect } = ctx;
  const update = (next: typeof gen) => commit(setGenerated(own, flat, (gs) => gs.map((g) => (g.id === gen.id ? next : g))));
  const depth = sel?.kind === "entry" ? sel.depth : "1";
  const entry = gen.entries[depth];
  const macro = MACROS.find((m) => m.name === gen.macro);
  return (
    <>
      <Group label="Page" className="flex-col items-start justify-center gap-1">
        <TextInput className="h-7 w-48 text-xs" value={gen.title} disabled={readOnly} aria-label="Generated page title" onChange={(title) => update({ ...gen, title })} />
        <span className="text-[10px] text-neutral-500">{macro?.label ?? gen.macro}</span>
      </Group>
      <Group label="Format">
        <Big icon={Type} label="Title" active={sel?.kind === "block"} onClick={() => onSelect({ kind: "block", region: gen.place.region, type: "generated", depth: 0, variant: gen.id })} />
        {Array.from({ length: Math.min(macro?.maxDepth ?? 1, 3) }, (_, i) => String(i + 1)).map((d) => (
          <Big
            key={d}
            icon={ListTree}
            label={`Level ${d}`}
            active={sel?.kind === "entry" && sel.depth === d}
            disabled={!gen.entries[d] && readOnly}
            onClick={() => {
              if (!gen.entries[d]) {
                const field = macro?.entryFields.includes("title") ? "self.title" : `self.${macro?.entryFields[0] ?? "title"}`;
                const spec = setGenerated(own, flat, (gs) => gs.map((g) => (g.id === gen.id ? { ...g, entries: { ...g.entries, [d]: { runs: [{ field }], leader: "dots", showPage: true } } } : g)));
                const s: CanvasSelection = { kind: "entry", gen: gen.id, depth: d };
                return commit(applyStyle(spec, { ...flat, generated: spec.generated }, s, { indentLeft: 18 * (Number(d) - 1) }), s);
              }
              onSelect({ kind: "entry", gen: gen.id, depth: d });
            }}
          />
        ))}
      </Group>
      {entry && sel?.kind === "entry" && (
        <Group label={`Level ${depth} entries`} className="flex-col items-start justify-center gap-1">
          <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={entry.leader === "dots"} disabled={readOnly} onChange={(e) => update({ ...gen, entries: { ...gen.entries, [depth]: { ...entry, leader: e.target.checked ? "dots" : undefined } } })} /> Dot leader
          </label>
          <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={entry.showPage !== false} disabled={readOnly} onChange={(e) => update({ ...gen, entries: { ...gen.entries, [depth]: { ...entry, showPage: e.target.checked ? true : false } } })} /> Page number
          </label>
        </Group>
      )}
      <Group label="Remove">
        <Big icon={Trash2} label="Delete page" disabled={readOnly} onClick={onDelete} />
      </Group>
    </>
  );
}

function ImageTab({ ctx, line, onDelete }: { ctx: Ctx; line: Extract<NonNullable<RegionSpec["lines"]>[number], { image: unknown }>; onDelete: () => void }) {
  const { flat, own, sel, readOnly, commit } = ctx;
  const { assetOwner } = useStudio();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  if (sel?.kind !== "line") return null;
  const width = line.image.width ?? 30;
  const set = (patch: { assetId?: string; width?: number }) => commit(updateLineImage(own, flat, sel.region, sel.index, patch));
  const src = assetUrl(line.image.assetId);
  return (
    <>
      <Group label="Image">
        <div className="flex h-14 w-20 items-center justify-center overflow-hidden rounded border bg-neutral-50">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {src ? <img src={src} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-[10px] text-neutral-400">no preview</span>}
        </div>
        <Big icon={ImageIcon} label={uploading ? "Uploading…" : "Replace"} disabled={readOnly || uploading} onClick={() => input.current?.click()} />
        <input
          ref={input}
          type="file"
          accept={IMAGE_ACCEPT}
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setUploading(true);
            try {
              set({ assetId: await uploadAsset(file, assetOwner) });
            } catch (err) {
              window.alert((err as Error).message);
            } finally {
              setUploading(false);
            }
          }}
        />
      </Group>
      <Group label="Size (% of the text width)" className="flex-col items-start justify-center gap-1">
        <div className="flex gap-0.5">
          {[15, 25, 40, 60, 100].map((w) => (
            <button key={w} type="button" disabled={readOnly} className={cn("h-7 rounded px-2 text-xs", width === w ? "bg-blue-100 text-blue-800" : "hover:bg-neutral-100")} onClick={() => set({ width: w })} data-image-width={w}>
              {w}%
            </button>
          ))}
        </div>
        <input type="range" min={5} max={100} step={1} value={width} disabled={readOnly} onChange={(e) => set({ width: Number(e.target.value) })} aria-label="Image width" />
      </Group>
      <Group label="Placement">
        <div className="max-w-44 text-[11px] leading-snug text-neutral-500">Align and space it from the Home tab, like any line: it has a style of its own.</div>
      </Group>
      <Group label="Remove">
        <Big icon={Trash2} label="Delete image" disabled={readOnly} onClick={onDelete} />
      </Group>
    </>
  );
}

function WatermarkTab({ ctx, onDelete, onMove }: { ctx: Ctx; onDelete: () => void; onMove: (d: -1 | 1) => void }) {
  const { flat, own, sel, readOnly, commit } = ctx;
  if (sel?.kind !== "watermark") return null;
  const items = watermarkItemsAt(flat, sel.scope);
  const item = items[sel.index];
  if (!item) return null;
  const set = (p: Parameters<typeof updateWatermarkItem>[4]) => commit(updateWatermarkItem(own, flat, sel.scope, sel.index, p));
  const rotate = item.rotate ?? 0;
  const opacity = item.opacity ?? 0.15;
  return (
    <>
      <Group label="Position">
        <PositionPicker small value={item.position ?? "center"} disabled={readOnly} onChange={(p) => set({ position: p === "center" ? undefined : p })} />
      </Group>
      <Group label="Angle & opacity" className="flex-col items-start justify-center gap-1">
        <select className={cn(mini, "w-32")} value={rotate} disabled={readOnly} aria-label="Angle" onChange={(e) => set({ rotate: Number(e.target.value) || undefined })}>
          {[...ANGLES, ...(ANGLES.some((a) => a.value === rotate) ? [] : [{ value: rotate, label: `${rotate}°` }])].map((a) => (
            <option key={a.value} value={a.value}>
              {a.label}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-[10px] text-neutral-500">
          <input type="range" min={0.05} max={1} step={0.05} value={opacity} disabled={readOnly} onChange={(e) => set({ opacity: Number(e.target.value) })} aria-label="Opacity" />
          {Math.round(opacity * 100)}%
        </label>
      </Group>
      <Group label="Layer">
        <Big icon={PanelBottom} label="Behind text" active={(item.layer ?? "behind") === "behind"} disabled={readOnly} onClick={() => set({ layer: undefined })} />
        <Big icon={PanelTop} label="In front" active={item.layer === "front"} disabled={readOnly} onClick={() => set({ layer: "front" })} />
      </Group>
      <Group label="Stack">
        <Big icon={ArrowDown} label="Send back" disabled={readOnly || sel.index === 0} onClick={() => onMove(-1)} />
        <Big icon={ArrowUp} label="Bring forward" disabled={readOnly || sel.index === items.length - 1} onClick={() => onMove(1)} />
      </Group>
      <Group label="Watermark">
        <Big icon={Stamp} label="All watermarks…" onClick={ctx.openWatermark} />
        <Big icon={Trash2} label="Delete item" disabled={readOnly} onClick={onDelete} />
      </Group>
    </>
  );
}

function NewFieldDialog({ open, onClose, onCreate }: { open: boolean; onClose: () => void; onCreate: (label: string, type: "string" | "date" | "number" | "richText", required: boolean) => void }) {
  const [label, setLabel] = useState("");
  const [type, setType] = useState<"string" | "date" | "number" | "richText">("string");
  const [required, setRequired] = useState(true);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
        setLabel("");
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>New field</DialogTitle>
          <DialogDescription>Authors fill it in per document. It goes on the page with a style of its own.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (label.trim()) onCreate(label.trim(), type, required);
            setLabel("");
          }}
        >
          <label className="flex flex-col gap-1 text-xs font-medium text-neutral-700">
            Label
            <input className={inputCls} autoFocus value={label} placeholder="e.g. Supervisor" onChange={(e) => setLabel(e.target.value)} data-new-field-label="" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-neutral-700">
            Type
            <Select
              value={type}
              options={[
                { value: "string", label: "Text" },
                { value: "date", label: "Date" },
                { value: "number", label: "Number" },
                { value: "richText", label: "Rich text" },
              ]}
              onChange={(t) => t && setType(t)}
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} /> Required
          </label>
          <DialogFooter>
            <button type="button" className="h-9 rounded-md border px-3 text-sm" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="h-9 rounded-md bg-blue-600 px-3 text-sm font-medium text-white disabled:opacity-50" disabled={!label.trim()} data-create-field="">
              Insert field
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

/** Template styles as CSS, the way the paged renderer maps them. */
function cssFor(flat: TemplateSpec) {
  return (name: string | undefined): CSSProperties => (name ? contentLess(styleToCss(resolveStyle(flat.styles, name), { ordered: false })) : {});
}

const selCls = (on: boolean, readOnly?: boolean) =>
  cn("relative cursor-default outline-offset-2", on ? "outline-2 outline-blue-500" : readOnly ? "hover:outline-1 hover:outline-neutral-300" : "hover:outline-1 hover:outline-blue-300 hover:outline-dashed");

/** One piece of a section's flow; `breakBefore` comes from its block rule's `startOnPage`. */
interface FlowItem {
  key: string;
  breakBefore?: "next" | "recto";
  node: ReactNode;
}

/** Split a flow into sheets where the template starts a new page (never before the first item). */
type SheetBreak = "next" | "recto" | "overflow";

/** Split a flow into sheets where the template starts a new page, and where
 * the previous sheet ran out of room (`overflow`: measured after layout).
 * Never before a sheet's first item. */
function paginateFlow(items: FlowItem[], overflow: ReadonlySet<string> = new Set()): { items: FlowItem[]; breakBefore?: SheetBreak }[] {
  const sheets: { items: FlowItem[]; breakBefore?: SheetBreak }[] = [{ items: [] }];
  for (const item of items) {
    const current = sheets[sheets.length - 1];
    const brk: SheetBreak | undefined = item.breakBefore ?? (overflow.has(item.key) ? "overflow" : undefined);
    if (brk && current.items.length) sheets.push({ items: [item], breakBefore: brk });
    else current.items.push(item);
  }
  return sheets;
}

/**
 * Overflow pagination for a section's sheets, as the paged document does
 * it: after each render (before paint), the first item that ends below a
 * sheet's text area moves to a new sheet. Start over when the section's
 * content or look changes, and re-measure when something resizes (images,
 * fonts loading). Items aren't split, so a long item moves whole.
 */
const NO_OVERFLOW: ReadonlySet<string> = new Set();

function useOverflow(signature: string) {
  const [state, setState] = useState<{ signature: string; overflow: ReadonlySet<string> }>({ signature, overflow: new Set() });
  // A change to the section starts over (reset during render, not in an effect).
  if (state.signature !== signature) setState({ signature, overflow: new Set() });
  const overflow = state.signature === signature ? state.overflow : NO_OVERFLOW;
  const [tick, setTick] = useState(0);
  const areas = useRef(new Map<number, HTMLDivElement>());
  const observer = useRef<ResizeObserver | null>(null);
  useEffect(() => {
    observer.current = new ResizeObserver(() => setTick((t) => t + 1));
    return () => observer.current?.disconnect();
  }, []);
  useLayoutEffect(() => {
    const sheets = [...areas.current.entries()].sort((a, b) => a[0] - b[0]).map(([, el]) => el);
    for (const area of sheets) {
      const limit = (area.querySelector("[data-text-area-end]") as HTMLElement | null)?.offsetTop ?? Infinity;
      const items = [...area.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.dataset.flowKey !== undefined);
      items.forEach((el) => observer.current?.observe(el));
      for (const el of items.slice(1)) {
        const key = el.dataset.flowKey!;
        if (el.offsetTop + el.offsetHeight > limit + 0.5 && !overflow.has(key)) {
          // Measuring the laid-out DOM is what this effect is for; the next
          // render moves the item before anything is painted.
           
          setState({ signature, overflow: new Set([...overflow, key]) });
          return;
        }
      }
    }
  }, [signature, overflow, tick]);
  const register = (n: number) => (el: HTMLDivElement | null) => {
    if (el) areas.current.set(n, el);
    else areas.current.delete(n);
  };
  return { overflow, register };
}

function RegionPage({ region, index, ctx }: { region: RegionSpec; index: number; ctx: Ctx }) {
  const { flat, sel, onSelect, readOnly } = ctx;
  const css = cssFor(flat);
  const size = PAGE_PT[flat.page.size] ?? PAGE_PT.A4;
  const m = flat.page.margins;
  const selected = sel?.kind === "region" && sel.region === region.id;
  const numbering = region.pageNumbering;
  const startAt = numbering && numbering.start !== "continue" ? numbering.start : 1;
  const firstNumber = numbering ? formatNumeral(startAt, numbering.numeral) : null;
  const gens = flat.generated.filter((g) => g.place.region === region.id).sort((a, b) => a.place.order - b.place.order);
  const regionSel: CanvasSelection = { kind: "region", region: region.id };
  const pageBreak = (type: string, depth: number, variant?: string) => {
    const s = resolveRule(flat.blocks, type, depth, variant, region.id)?.startOnPage;
    return s === "next" || s === "recto" ? s : undefined;
  };
  const sample = (block: SampleBlock, tag: string): FlowItem => ({
    key: `sample-${block.type}-${block.depth}`,
    breakBefore: pageBreak(block.type, block.depth),
    node: (
      <div className="relative" data-canvas-samples="">
        <span className="pointer-events-none absolute inset-y-0 -left-3 w-0.5 rounded bg-amber-300" />
        <SampleView region={region} block={block} ctx={ctx} css={css} tag={tag} />
      </div>
    ),
  });

  const flow: FlowItem[] = (region.lines ?? []).map((line, i) => ({ key: `line-${i}`, node: <LineView region={region} index={i} line={line} ctx={ctx} css={css} /> }));
  if (region.kind === "template" && !region.lines?.length)
    flow.push({ key: "empty", node: <p className="rounded border border-dashed border-neutral-300 p-6 text-center font-sans text-xs text-neutral-400">An empty fixed page. Insert a field or text from the ribbon.</p> });
  if (region.kind === "content") {
    for (const s of (flat.skeleton ?? []).filter((x) => x.region === region.id && x.title))
      flow.push({
        key: `slot-${s.slot}`,
        node: (
          <div className="mt-3 mb-1 flex items-center gap-1 font-sans text-[10px] text-neutral-500">
            <Lock className="size-3" /> Every document gets “{s.title}” here
          </div>
        ),
      });
    if (ctx.samples) {
      flow.push({ key: "sample-note", node: <div className="mt-3 font-sans text-[10px] text-amber-800 select-none">Sample data (marked in the margin): how author content looks here. Not saved; doesn’t print.</div> });
      flow.push(sample({ type: "section", depth: 1 }, "Heading 1"), sample({ type: "paragraph", depth: 1 }, "Body text"), sample({ type: "section", depth: 2 }, "Heading 2"), sample({ type: "figure", depth: 2 }, "Caption"));
    } else flow.push({ key: "body", node: <BodyToken region={region} ctx={ctx} css={css} /> });
    for (const g of gens) {
      const breakBefore = pageBreak("generated", 0, g.id);
      flow.push({
        key: `gen-${g.id}`,
        breakBefore,
        node: (
          <div className={breakBefore ? "" : "mt-6"} data-canvas-generated={g.id}>
            {!breakBefore && (
              <div className="mb-3 flex items-center gap-2 font-sans text-[9px] tracking-wide text-neutral-400 uppercase select-none">
                <span className="h-px flex-1 border-t border-dashed border-neutral-300" />
                Generated page (continues on the same page)
                <span className="h-px flex-1 border-t border-dashed border-neutral-300" />
              </div>
            )}
            <SampleView region={region} block={{ type: "generated", depth: 0, variant: g.id }} ctx={ctx} css={css} text={g.title} />
            {Object.keys(g.entries)
              .sort()
              .map((d) => (
                <EntryView key={d} gen={g} depth={d} ctx={ctx} css={css} />
              ))}
          </div>
        ),
      });
    }
  }
  // Anything that changes how the section lays out starts pagination over.
  const signature = JSON.stringify([region, flat.styles, flat.page, flat.fields, gens, ctx.samples, flat.skeleton]);
  const { overflow, register } = useOverflow(signature);
  const sheets = paginateFlow(flow, overflow);
  const textHeight = size.h - m.top - m.bottom;
  const mark = (region.watermark === undefined ? flat.watermark : region.watermark) ?? undefined;
  const markScope: WatermarkScope = region.watermark === undefined ? "document" : region.id;
  const selectedItem = sel?.kind === "watermark" && sel.scope === markScope && (sel.region ?? markScope) === region.id ? sel.index : undefined;
  const pickItem = readOnly ? undefined : (index: number) => onSelect({ kind: "watermark", scope: markScope, index, region: region.id });

  return (
    <section className="flex flex-col items-start gap-1.5" data-canvas-region={region.id}>
      <button
        type="button"
        className={cn("flex items-center gap-2 rounded px-1.5 py-0.5 text-xs", selected ? "bg-blue-600 text-white" : "text-neutral-600 hover:bg-white/70")}
        onClick={() => onSelect(regionSel)}
        {...(selected ? { "data-canvas-selected": "" } : {})}
      >
        <span className="font-semibold">
          {index + 1}. {region.label}
        </span>
        <span className="opacity-80">
          {region.kind === "template" ? "Fixed page" : "Author content"} · {numbering ? (numbering.start === "continue" ? `pages continue (${NUMERALS.find((x) => x.value === numbering.numeral)?.label})` : `pages ${firstNumber}, …`) : "no page numbers"}
          {region.startOnPage === "recto" && " · right page"}
          {" · "}
          <span data-canvas-watermark-status="">
            watermark:{" "}
            {region.watermark === undefined ? (flat.watermark ? `document’s (${describeWatermark(flat.watermark)})` : "none") : region.watermark === null ? "none here" : `own (${describeWatermark(region.watermark)})`}
          </span>
        </span>
      </button>
      {sheets.map((sheet, n) => {
        const pageNumber = numbering ? formatNumeral(startAt + n, numbering.numeral) : null;
        return (
          <div key={n} className="flex flex-col items-start gap-1.5" data-canvas-sheet={n}>
            {n > 0 && (
              <div className="flex items-center gap-1.5 px-1.5 pt-3 font-sans text-[11px] text-neutral-500" data-canvas-break={sheet.breakBefore}>
                <span className="font-semibold">{region.label}</span>·{" "}
                {sheet.breakBefore === "overflow" ? (
                  region.kind === "template" ? (
                    <span className="text-amber-700" data-canvas-overflow="">continued: this fixed page doesn’t fit on one page</span>
                  ) : (
                    "continued on the next page"
                  )
                ) : sheet.breakBefore === "recto" ? (
                  "starts on the next right-hand page (the template breaks the page here)"
                ) : (
                  "new page (the template breaks the page here)"
                )}
              </div>
            )}
            <div
              className={cn("relative bg-white shadow-md ring-offset-4", selected && "ring-2 ring-blue-500")}
              // The paged document's defaults (no app styles): the browser's serif at 16px, normal line height.
              style={{ width: `${size.w}pt`, minHeight: `${size.h}pt`, padding: `${m.top}pt ${m.outer}pt ${m.bottom}pt ${m.inner}pt`, font: "16px serif", color: "#000" }}
              onClick={(e) => {
                if (e.target === e.currentTarget) onSelect(regionSel);
              }}
            >
              {mark && <WatermarkLayer mark={mark} spec={flat} layer="behind" scope={markScope} selected={selectedItem} onSelectItem={pickItem} />}
              {region.border && (
                <div
                  className="pointer-events-none absolute"
                  style={{ inset: `${region.border.inset ?? 0}pt`, border: `${region.border.width}pt ${region.border.style ?? "solid"} ${region.border.color ?? "#000"}` }}
                />
              )}
              <BandView region={region} band="header" ctx={ctx} css={css} pageNumber={pageNumber} />
              <BandView region={region} band="footer" ctx={ctx} css={css} pageNumber={pageNumber} />
              {/* Block flow, so margins collapse as on the page. */}
              {/* Empty text area lets clicks through (to watermarks behind it, or the page). */}
              <div ref={register(n)} className="pointer-events-none relative" style={{ minHeight: `${textHeight}pt`, display: "flow-root" }}>
                {sheet.items.map((item) => (
                  <div key={item.key} data-flow-key={item.key} className="pointer-events-auto">
                    {item.node}
                  </div>
                ))}
                <div className="pointer-events-none absolute inset-x-0" style={{ top: `${textHeight}pt` }} data-text-area-end="" aria-hidden />
              </div>
              {mark && <WatermarkLayer mark={mark} spec={flat} layer="front" scope={markScope} selected={selectedItem} onSelectItem={pickItem} className="z-20" />}
              {!readOnly && !region.header && <AddBand band="header" ctx={ctx} />}
              {!readOnly && !region.footer && <AddBand band="footer" ctx={ctx} />}
            </div>
          </div>
        );
      })}
    </section>
  );
}

function AddBand({ band, ctx }: { band: Band; ctx: Ctx }) {
  const m = ctx.flat.page.margins;
  return (
    <div className="group absolute inset-x-0 flex items-center justify-center" style={band === "header" ? { top: 0, height: `${m.top}pt` } : { bottom: 0, height: `${m.bottom}pt` }}>
      <span className="font-sans text-[10px] text-neutral-400 opacity-0 transition-opacity group-hover:opacity-100">Insert › {band === "header" ? "Header" : "Footer"} adds one to this section</span>
    </div>
  );
}

function BandView({ region, band, ctx, css, pageNumber }: { region: RegionSpec; band: Band; ctx: Ctx; css: (n?: string) => CSSProperties; pageNumber: string | null }) {
  const { flat, sel, onSelect, readOnly, own, commit } = ctx;
  const spec = region[band];
  if (!spec) return null;
  const m = flat.page.margins;
  const bandSelected = sel?.kind === "band" && sel.region === region.id && sel.band === band;
  return (
    <div
      className={cn("absolute flex", band === "header" ? "items-end" : "items-start", bandSelected ? "bg-blue-50/40" : "")}
      style={band === "header" ? { top: 0, height: `${m.top}pt`, left: `${m.inner}pt`, right: `${m.outer}pt`, paddingBottom: "12pt" } : { bottom: 0, height: `${m.bottom}pt`, left: `${m.inner}pt`, right: `${m.outer}pt` }}
      data-canvas-band={band}
    >
      <div className="grid w-full grid-cols-3 gap-2" style={css(spec.style)}>
        {(["left", "center", "right"] as const).map((side) => {
          const s: CanvasSelection = { kind: "band", region: region.id, band, side };
          const on = sameSel(sel, s);
          const at: RunsAt = { kind: "band", region: region.id, band, side };
          return (
            <div
              key={side}
              className={cn(selCls(on, readOnly), "min-h-[1.2em]", side === "left" ? "text-left" : side === "center" ? "text-center" : "text-right")}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(s);
              }}
              data-canvas-slot={side}
              {...(on ? { "data-canvas-selected": "" } : {})}
            >
              <RunsView
                runs={spec[side] ?? []}
                ctx={ctx}
                css={css}
                pageNumber={pageNumber}
                selectedRun={sel?.kind === "band" && sel.region === region.id && sel.band === band && sel.side === side ? sel.run : undefined}
                onSelectRun={(run) => onSelect({ ...s, run })}
                onText={(runs) => commit(setRunsAt(own, flat, at, runs))}
              />
              {!spec[side]?.length && bandSelected && <span className="font-sans text-[9px] text-neutral-300">{side}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function LineView({ region, index, line, ctx, css }: { region: RegionSpec; index: number; line: NonNullable<RegionSpec["lines"]>[number]; ctx: Ctx; css: (n?: string) => CSSProperties }) {
  const { flat, sel, onSelect, readOnly, own, commit } = ctx;
  const base: CanvasSelection = { kind: "line", region: region.id, index };
  const lineSel = sel?.kind === "line" && sel.region === region.id && sel.index === index ? sel : null;
  const on = !!lineSel && lineSel.part === undefined && lineSel.run === undefined;
  if ("image" in line) {
    const src = assetUrl(line.image.assetId);
    return (
      <div
        className={selCls(on, readOnly)}
        style={css(line.style)}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(base);
        }}
        data-canvas-line={index}
        data-canvas-image-line=""
        {...(lineSel ? { "data-canvas-selected": "" } : {})}
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" className="inline-block align-top" style={{ width: `${line.image.width ?? 30}%` }} />
        ) : (
          <span className="inline-flex h-20 items-center justify-center border border-dashed border-neutral-400 align-top font-sans text-[10px] text-neutral-500" style={{ width: `${line.image.width ?? 30}%` }}>
            image
          </span>
        )}
      </div>
    );
  }
  if ("fieldTable" in line) {
    const t = line.fieldTable;
    const part = (p: "label" | "value") => lineSel?.part === p;
    return (
      <div
        className={selCls(on || !!lineSel, readOnly)}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(base);
        }}
        data-canvas-line={index}
        {...(lineSel ? { "data-canvas-selected": "" } : {})}
      >
        <table style={{ ...css(line.style), borderCollapse: "collapse" }}>
          <tbody>
            {t.fields.map((f) => (
              <tr key={f}>
                <td
                  className={cn(part("label") && "bg-blue-100/60")}
                  style={css(t.labelStyle)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect({ ...base, part: "label" });
                  }}
                >
                  {flat.fields[f]?.label ?? f}
                </td>
                <td
                  className={cn(part("value") && "bg-blue-100/60")}
                  style={css(t.valueStyle)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect({ ...base, part: "value" });
                  }}
                >
                  <span className="text-sky-800">{fieldText(ctx, f)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div
      className={selCls(on || lineSel?.run !== undefined, readOnly)}
      style={css(line.style)}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(base);
      }}
      data-canvas-line={index}
      {...(lineSel ? { "data-canvas-selected": "" } : {})}
    >
      <RunsView
        runs={line.runs}
        ctx={ctx}
        css={css}
        pageNumber={null}
        selectedRun={lineSel?.run}
        onSelectRun={(run) => onSelect({ ...base, run })}
        onText={(runs) => commit(setRunsAt(own, flat, { kind: "line", region: region.id, index }, runs))}
      />
      {!line.runs.length && <span className="font-sans text-xs text-neutral-300">(empty line)</span>}
    </div>
  );
}

function RunsView({
  runs,
  ctx,
  css,
  pageNumber,
  selectedRun,
  onSelectRun,
  onText,
}: {
  runs: LabelRun[];
  ctx: Ctx;
  css: (n?: string) => CSSProperties;
  pageNumber: string | null;
  selectedRun: number | undefined;
  onSelectRun: (i: number) => void;
  onText: (runs: LabelRun[]) => void;
}) {
  const { flat, readOnly } = ctx;
  return (
    <>
      {runs.map((run, i) => {
        const style = css(run.style);
        const on = selectedRun === i;
        if ("lit" in run)
          return (
            <EditableText
              key={i}
              value={run.lit}
              style={style}
              disabled={readOnly}
              className={cn("rounded-sm", on && "bg-blue-100")}
              onChange={(lit) => onText(runs.map((r, j) => (j === i ? { ...r, lit } : r)))}
            />
          );
        const label = "field" in run ? (flat.fields[run.field]?.label ?? run.field) : "counter" in run ? formatNumeral(flat.counters[run.counter]?.startAt ?? 1, flat.counters[run.counter]?.numeral ?? "decimal") : (pageNumber ?? "#");
        return (
          <span
            key={i}
            role="button"
            tabIndex={-1}
            style={style}
            className={cn("rounded-sm px-0.5", "field" in run ? "bg-sky-100/70 text-sky-900" : "bg-emerald-100/70 text-emerald-900", on && "ring-2 ring-blue-500")}
            title={"field" in run ? `Field ${run.field}${run.style ? ` · style ${run.style}` : ""}` : "pageNumber" in run ? "Page number" : `Counter ${"counter" in run ? run.counter : ""}`}
            data-canvas-run={"field" in run ? `field:${run.field}` : "pageNumber" in run ? "pageNumber" : "counter"}
            onClick={(e) => {
              e.stopPropagation();
              onSelectRun(i);
            }}
          >
            {"field" in run ? fieldText(ctx, run.field) : label}
          </span>
        );
      })}
    </>
  );
}

/** Plain text edited in place; the DOM keeps the caret, the spec keeps the text. */
function EditableText({ value, onChange, disabled, className, style }: { value: string; onChange: (v: string) => void; disabled?: boolean; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (ref.current && ref.current.textContent !== value) ref.current.textContent = value;
  }, [value]);
  return (
    <span
      ref={ref}
      contentEditable={disabled ? false : "plaintext-only"}
      suppressContentEditableWarning
      spellCheck={false}
      className={cn("inline-block min-w-[0.5em] whitespace-pre-wrap outline-none focus:bg-yellow-50", className)}
      style={style}
      data-canvas-text=""
      onInput={(e) => onChange(e.currentTarget.textContent ?? "")}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}

function sampleRuns(runs: LabelRun[] | undefined, flat: TemplateSpec, title: string, css: (n?: string) => CSSProperties): ReactNode {
  return (runs ?? []).map((run, i) => {
    const text = "lit" in run ? run.lit : "counter" in run ? formatNumeral(flat.counters[run.counter]?.startAt ?? 1, flat.counters[run.counter]?.numeral ?? "decimal") : "field" in run ? (run.field === "self.title" ? title : run.field.startsWith("self.") ? run.field.slice(5) : `{{${run.field}}}`) : "1";
    return (
      <span key={i} style={css(run.style)} className="whitespace-pre-wrap">
        {text}
      </span>
    );
  });
}

/** Where authors' content goes, in the body text style; clicking it styles body text. */
function BodyToken({ region, ctx, css }: { region: RegionSpec; ctx: Ctx; css: (n?: string) => CSSProperties }) {
  const { flat, sel, onSelect, readOnly } = ctx;
  const s: CanvasSelection = { kind: "block", region: region.id, type: "paragraph", depth: 1 };
  const on = sameSel(sel, s);
  const rule = resolveRule(flat.blocks, "paragraph", 1, undefined, region.id);
  return (
    <div
      className={cn(selCls(on, readOnly), "mt-4")}
      style={css(rule?.style)}
      title="Authors' content goes here. Click to style body text; turn on Sample data to see headings and captions."
      onClick={(e) => {
        e.stopPropagation();
        onSelect(s);
      }}
      data-canvas-body=""
      {...(on ? { "data-canvas-selected": "" } : {})}
    >
      <span className="rounded bg-violet-100 px-1 font-mono text-[0.9em] text-violet-800">{"{{body}}"}</span>
    </div>
  );
}

function SampleView({ region, block, ctx, css, text, tag }: { region: RegionSpec; block: SampleBlock; ctx: Ctx; css: (n?: string) => CSSProperties; text?: string; tag?: string }) {
  const inner = <SampleBody region={region} block={block} ctx={ctx} css={css} text={text} />;
  if (!tag) return inner;
  return (
    <div className="mt-1.5 first-of-type:mt-0">
      <div className="font-sans text-[9px] tracking-wide text-neutral-400 uppercase select-none">{tag}</div>
      {inner}
    </div>
  );
}

function SampleBody({ region, block, ctx, css, text }: { region: RegionSpec; block: SampleBlock; ctx: Ctx; css: (n?: string) => CSSProperties; text?: string }) {
  const { flat, sel, onSelect, readOnly } = ctx;
  const s: CanvasSelection = { kind: "block", region: region.id, ...block };
  const on = sameSel(sel, s);
  const rule = resolveRule(flat.blocks, block.type, block.depth, block.variant, region.id);
  const key = block.type === "section" ? (block.depth > 1 ? "section.2" : "section") : block.type;
  const title = text ?? SAMPLE_TITLE[key] ?? "";
  const label = rule?.label ? <span style={css(rule.label.style)}>{sampleRuns(rule.label.runs, flat, title, css)}</span> : null;
  const select = (e: React.MouseEvent) => {
    e.stopPropagation();
    onSelect(s);
  };
  const attrs = { "data-canvas-sample": `${block.type}${block.variant ? `#${block.variant}` : ""}.${block.depth}`, ...(on ? { "data-canvas-selected": "" } : {}) };

  if (block.type === "figure" || block.type === "table") {
    const caption = (
      <div style={css(rule?.style)} className={selCls(on, readOnly)} onClick={select} {...attrs}>
        {rule?.label?.runs.some((r) => "field" in r && r.field === "self.title") ? label : (
          <>
            {label}
            {title}
          </>
        )}
      </div>
    );
    const above = rule?.labelPlacement === "above";
    return (
      <div className="flex flex-col">
        {above && caption}
        <div style={css(rule?.frameStyle)}>
          <div className="flex h-10 items-center justify-center bg-neutral-100 font-sans text-[10px] text-neutral-400 select-none">{block.type === "figure" ? "image" : "table"}</div>
        </div>
        {!above && caption}
      </div>
    );
  }
  const body = block.type === "paragraph" ? SAMPLE_TEXT : title;
  return (
    <div style={css(rule?.style)} className={selCls(on, readOnly)} onClick={select} {...attrs}>
      {rule?.labelPlacement !== "after" && label}
      {body}
      {rule?.labelPlacement === "after" && label}
    </div>
  );
}

const ENTRY_SAMPLES = ["Introduction", "Background", "Related work"];

function EntryView({ gen, depth, ctx, css }: { gen: TemplateSpec["generated"][number]; depth: string; ctx: Ctx; css: (n?: string) => CSSProperties }) {
  const { flat, sel, onSelect, readOnly } = ctx;
  const entry = gen.entries[depth];
  const s: CanvasSelection = { kind: "entry", gen: gen.id, depth };
  const on = sameSel(sel, s);
  return (
    <div
      className={cn(selCls(on, readOnly), "flex items-baseline")}
      style={css(entry.style)}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(s);
      }}
      data-canvas-entry={`${gen.id}:${depth}`}
      {...(on ? { "data-canvas-selected": "" } : {})}
    >
      <span>{sampleRuns(entry.runs, flat, ENTRY_SAMPLES[Number(depth) - 1] ?? "Entry", css)}</span>
      {entry.showPage !== false && (
        <>
          <span className={cn("mx-1 flex-1", entry.leader === "dots" && "border-b border-dotted border-current opacity-60")} />
          <span>{depth === "1" ? "1" : "3"}</span>
        </>
      )}
    </div>
  );
}
