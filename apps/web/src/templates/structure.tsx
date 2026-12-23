"use client";

import { ALLOWED_CHILDREN } from "@block-editor/doc-model";
import { getMacro, listMacros } from "@block-editor/macros";
import type { GeneratedEntrySpec, GeneratedSpec, PageSetup, RegionSpec, RunningSlotsSpec, SkeletonEntry, TemplateLineSpec, TemplateSpec } from "@block-editor/template";
import { ArrowDown, ArrowUp, FileText, LayoutTemplate, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { assetUrl, IMAGE_ACCEPT, uploadAsset } from "@/lib/assetClient";
import { cn } from "@/lib/utils";

import { useStudio } from "./context";
import { Chips, Empty, Field, Group, ItemList, JsonInput, NumberInput, RunsEditor, Select, SubTabs, TextInput, Toggle } from "./controls";
import { ItemHeader, OverridesTable } from "./inheritance";
import { freshKey, issuesFor, originOf } from "./model";
import { ColorInput, NUMERALS, patch } from "./records";
import { WatermarkEditor, WatermarkSections } from "./watermark";

const REGION_ID = /^[a-z][A-Za-z0-9_-]*$/;

function moveIn<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const j = index + delta;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[index], next[j]] = [next[j], next[index]];
  return next;
}

// ---------------------------------------------------------------------------
// Page setup
// ---------------------------------------------------------------------------

const PAGE_SIZES = { A4: { w: 595.28, h: 841.89, label: "A4 (210 × 297 mm)" }, Letter: { w: 612, h: 792, label: "Letter (8.5 × 11 in)" } };

export function PageSection() {
  const { own, flat, parentFlat, readOnly, setOwn } = useStudio();
  const page = flat.page;
  const update = (next: PageSetup) => setOwn((o) => ({ ...o, page: next }));
  const m = page.margins;
  const size = PAGE_SIZES[page.size] ?? PAGE_SIZES.A4;
  const scale = 220 / size.h;
  const setMargin = (k: keyof PageSetup["margins"]) => (v: number | undefined) => update({ ...page, margins: { ...m, [k]: v ?? 0 } });

  return (
    <div className="h-full overflow-y-auto" data-detail="page">
      <ItemHeader title="Page Setup" subtitle="Paper, margins and facing pages; every region prints on these pages." ownValue={own.page} parentValue={parentFlat?.page} readOnly={readOnly} onReset={() => setOwn((o) => ({ ...o, page: parentFlat!.page }))} />
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-8 p-5">
        <div className="flex flex-col gap-6">
          <Group title="Paper">
            <div className="grid grid-cols-2 gap-4">
              <Field label="Size">
                <Select value={page.size} options={Object.entries(PAGE_SIZES).map(([value, s]) => ({ value: value as PageSetup["size"], label: s.label }))} disabled={readOnly} onChange={(s) => s && update({ ...page, size: s })} />
              </Field>
              <div className="flex items-end pb-1.5">
                <Toggle label="Facing pages (mirror margins)" checked={page.facing} disabled={readOnly} onChange={(facing) => update({ ...page, facing })} />
              </div>
            </div>
          </Group>
          <Group title="Margins">
            <div className="grid grid-cols-2 gap-4">
              <Field label="Top">
                <NumberInput value={m.top} unit="pt" min={0} disabled={readOnly} onChange={setMargin("top")} />
              </Field>
              <Field label="Bottom">
                <NumberInput value={m.bottom} unit="pt" min={0} disabled={readOnly} onChange={setMargin("bottom")} />
              </Field>
              <Field label={page.facing ? "Inner" : "Left"}>
                <NumberInput value={m.inner} unit="pt" min={0} disabled={readOnly} onChange={setMargin("inner")} />
              </Field>
              <Field label={page.facing ? "Outer" : "Right"}>
                <NumberInput value={m.outer} unit="pt" min={0} disabled={readOnly} onChange={setMargin("outer")} />
              </Field>
            </div>
            <p className="text-xs text-neutral-500">72 pt = 1 inch = 25.4 mm.</p>
          </Group>
          {parentFlat && <OverridesTable parent={{ ...parentFlat.page.margins, size: parentFlat.page.size, facing: parentFlat.page.facing }} effective={{ ...m, size: page.size, facing: page.facing }} readOnly />}
        </div>
        <div className="flex gap-1" aria-hidden>
          {(page.facing ? [false, true] : [true]).map((right) => (
            <div key={String(right)} className="relative border bg-white shadow-sm" style={{ width: size.w * scale, height: size.h * scale }}>
              <div
                className="absolute border border-dashed border-blue-400 bg-blue-50/50"
                style={{
                  top: m.top * scale,
                  bottom: m.bottom * scale,
                  left: (right ? m.inner : m.outer) * scale,
                  right: (right ? m.outer : m.inner) * scale,
                }}
              />
            </div>
          ))}
        </div>
      </div>
      <div className="border-t p-5">
        <Group title="Watermarks">
          <WatermarkSections />
        </Group>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Regions
// ---------------------------------------------------------------------------

type RegionTab = "general" | "lines" | "numbering" | "running" | "border" | "watermark";

export function RegionsSection() {
  const { own, flat, parentFlat, readOnly, setOwn, issues, focus } = useStudio();
  const regions = flat.regions;
  const focused = focus?.section === "regions" ? focus : null;
  const [picked, setSelected] = useState<string | null>(focused?.key ?? regions.find((r) => r.kind === "content")?.id ?? regions[0]?.id ?? null);
  const selected = regions.some((r) => r.id === picked) ? picked : (regions[0]?.id ?? null);
  const [tab, setTab] = useState<RegionTab>(focused?.tab ?? "general");
  const [seenFocus, setSeenFocus] = useState(focus);
  if (seenFocus !== focus) {
    setSeenFocus(focus);
    if (focused?.key) setSelected(focused.key);
    if (focused?.tab) setTab(focused.tab);
  }
  const region = regions.find((r) => r.id === selected) ?? null;
  const parentRegion = parentFlat?.regions.find((r) => r.id === selected);

  const setRegions = (fn: (rs: RegionSpec[]) => RegionSpec[]) => setOwn((o) => ({ ...o, regions: fn(o.regions ?? flat.regions) }));
  const update = (next: RegionSpec) => setRegions((rs) => rs.map((r) => (r.id === region?.id ? next : r)));
  const rename = (to: string) => {
    if (!region || to === region.id) return;
    if (!REGION_ID.test(to)) return window.alert("Region ids start with a lowercase letter: letters, digits, _ and -.");
    if (regions.some((r) => r.id === to)) return window.alert(`A region "${to}" already exists.`);
    const from = region.id;
    // Things that name the region follow it.
    setOwn((o) => ({
      ...o,
      regions: (o.regions ?? flat.regions).map((r) => (r.id === from ? { ...r, id: to } : r)),
      generated: (o.generated ?? flat.generated).map((g) => (g.place.region === from ? { ...g, place: { ...g.place, region: to } } : g)),
      ...(o.skeleton || flat.skeleton ? { skeleton: (o.skeleton ?? flat.skeleton ?? []).map((s) => (s.region === from ? { ...s, region: to } : s)) } : {}),
    }));
    setSelected(to);
  };

  const regionIssues = region ? issuesFor(issues, "regions", region.id) : [];
  const tabs: { id: RegionTab; label: string; dot?: boolean }[] = [
    { id: "general", label: "General" },
    { id: "lines", label: "Lines", dot: !!region?.lines?.length },
    { id: "numbering", label: "Numbering" },
    { id: "running", label: "Header & Footer", dot: !!(region?.header || region?.footer) },
    { id: "border", label: "Border", dot: !!region?.border },
    { id: "watermark", label: "Watermark", dot: region?.watermark !== undefined },
  ];

  return (
    <div className="grid h-full min-h-0 grid-cols-[17rem_minmax(0,1fr)]">
      <ItemList
        title="Regions"
        description="The document's page sequence, in order. At least one content region is required."
        disabled={readOnly}
        selected={selected}
        onSelect={setSelected}
        addLabel="Add Region"
        onAdd={() => {
          const id = freshKey("appendix", regions.map((r) => r.id));
          setRegions((rs) => [...rs, { id, label: "New region", kind: "content", role: "back", pageNumbering: { numeral: "decimal", start: "continue" } }]);
          setSelected(id);
        }}
        onMove={(id, d) => setRegions((rs) => moveIn(rs, rs.findIndex((r) => r.id === id), d))}
        items={regions.map((r) => ({
          key: r.id,
          title: r.id,
          subtitle: r.label,
          origin: parentFlat ? originOf(r, parentFlat.regions.find((p) => p.id === r.id)) : undefined,
          issues: issuesFor(issues, "regions", r.id).length,
          tags: (
            <span className="flex shrink-0 items-center gap-1">
              <Badge variant="outline" className={cn("font-normal", r.kind === "content" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-neutral-200 bg-neutral-100 text-neutral-600")}>
                {r.kind === "content" ? "Content" : "Template"}
              </Badge>
              {r.role && <Badge variant="outline" className="border-amber-200 bg-amber-50 font-normal text-amber-800">{r.role}</Badge>}
            </span>
          ),
        }))}
      />
      <div className="flex min-h-0 flex-col" data-detail={selected ?? ""}>
        {!region ? (
          <Empty>Select a region.</Empty>
        ) : (
          <>
            <ItemHeader
              title={
                <span className="flex items-center gap-2">
                  {region.kind === "content" ? <FileText className="size-4 text-neutral-500" /> : <LayoutTemplate className="size-4 text-neutral-500" />}
                  Region: {region.id}
                </span>
              }
              subtitle={region.label}
              ownValue={own.regions ? region : undefined}
              parentValue={parentRegion}
              readOnly={readOnly}
              issues={regionIssues}
              onReset={parentRegion ? () => update(parentRegion) : undefined}
              onDelete={regions.length > 1 ? () => setRegions((rs) => rs.filter((r) => r.id !== region.id)) : undefined}
            />
            <SubTabs tabs={tabs} value={tab} onChange={setTab} />
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="flex flex-col gap-6 p-5">
                {tab === "general" && <RegionGeneral region={region} update={update} rename={rename} readOnly={readOnly} />}
                {tab === "lines" && <RegionLines region={region} update={update} readOnly={readOnly} />}
                {tab === "numbering" && <RegionNumbering region={region} update={update} readOnly={readOnly} />}
                {tab === "running" && (
                  <>
                    <RunningSlots title="Header" value={region.header} numbered={!!region.pageNumbering} readOnly={readOnly} onChange={(h) => update(patch(region, "header", h))} />
                    <RunningSlots title="Footer" value={region.footer} numbered={!!region.pageNumbering} readOnly={readOnly} onChange={(f) => update(patch(region, "footer", f))} />
                  </>
                )}
                {tab === "border" && <RegionBorder region={region} update={update} readOnly={readOnly} />}
                {tab === "watermark" && (
                  <Group title="Watermark">
                    <WatermarkEditor scope={region.id} />
                  </Group>
                )}
                {parentRegion && (
                  <OverridesTable
                    parent={parentRegion as unknown as Record<string, unknown>}
                    effective={region as unknown as Record<string, unknown>}
                    labels={{ pageNumbering: "Page numbering", topLevel: "Top-level blocks", levels: "Section levels", startOnPage: "Start of region" }}
                    readOnly={readOnly}
                    onReset={(k) => update({ ...region, [k]: (parentRegion as unknown as Record<string, unknown>)[k] } as RegionSpec)}
                  />
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

interface RegionProps {
  region: RegionSpec;
  update: (next: RegionSpec) => void;
  readOnly: boolean;
}

function RegionGeneral({ region, update, rename, readOnly }: RegionProps & { rename: (to: string) => void }) {
  const { flat } = useStudio();
  const sectionEntries = Object.entries(flat.authoring?.palette ?? {})
    .filter(([, entry]) => entry?.base === "section")
    .map(([key]) => key);
  return (
    <div className="grid grid-cols-2 gap-4 2xl:grid-cols-4">
      <Field label="Region ID" required hint="Content stores blocks under this id; renaming moves references with it">
        <TextInput value={region.id} commitOnBlur disabled={readOnly} onChange={rename} aria-label="Region ID" />
      </Field>
      <Field label="Label" required>
        <TextInput value={region.label} disabled={readOnly} onChange={(label) => update({ ...region, label })} />
      </Field>
      <Field label="Kind" required hint="Content: authors write here. Template: fixed lines only">
        <Select
          value={region.kind}
          options={[
            { value: "content", label: "Content" },
            { value: "template", label: "Template" },
          ]}
          disabled={readOnly}
          onChange={(kind) => kind && update(kind === "template" ? { ...patch(patch(region, "topLevel", undefined), "levels", undefined), kind, lines: region.lines?.length ? region.lines : [{ runs: [{ field: "title" }] }] } : { ...region, kind })}
        />
      </Field>
      <Field label="Role" hint="Content moves between templates by role">
        <Select value={region.role} placeholder="(none)" options={["front", "body", "back"] as const} disabled={readOnly} onChange={(role) => update(patch(region, "role", role))} />
      </Field>
      <Field label="Start of region" className="col-span-2">
        <Select
          value={region.startOnPage ?? "next"}
          options={[
            { value: "next", label: "Next (new page)" },
            { value: "recto", label: "Next right-hand page" },
          ]}
          disabled={readOnly}
          onChange={(s) => update(patch(region, "startOnPage", s === "next" ? undefined : s))}
        />
      </Field>
      {region.kind === "content" && (
        <Field label="Top-level blocks" hint="Block types allowed at the region's top level; empty = all" className="col-span-2">
          <Chips values={region.topLevel ?? []} options={ALLOWED_CHILDREN.region} disabled={readOnly} placeholder="All allowed" onChange={(t) => update(patch(region, "topLevel", t.length ? t : undefined))} />
        </Field>
      )}
      {region.kind === "content" && (
        <Field
          label="Section levels"
          hint="What a heading is at each level, in order from level 1 (e.g. Chapter). Deeper levels are plain headings."
          className="col-span-2"
        >
          <Chips
            values={region.levels ?? []}
            options={sectionEntries}
            disabled={readOnly}
            placeholder="All plain headings"
            onChange={(l) => update(patch(region, "levels", l.length ? l : undefined))}
          />
        </Field>
      )}
    </div>
  );
}

function RegionLines({ region, update, readOnly }: RegionProps) {
  const { names, assetOwner } = useStudio();
  const fileInput = useRef<HTMLInputElement>(null);
  const target = useRef<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pickImage = (index: number | null) => {
    target.current = index;
    fileInput.current?.click();
  };
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const assetId = await uploadAsset(file, assetOwner);
      const i = target.current;
      if (i === null) setLines([...lines, { image: { assetId, width: 30 } }]);
      else setLines(lines.map((l, j) => (j === i && "image" in l ? { ...l, image: { ...l.image, assetId } } : l)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const lines = region.lines ?? [];
  const setLines = (next: TemplateLineSpec[]) => update(patch(region, "lines", next.length ? next : undefined));
  const setLine = (i: number, line: TemplateLineSpec) => setLines(lines.map((l, j) => (j === i ? line : l)));
  return (
    <Group
      title={region.kind === "template" ? "Lines (the region's whole content)" : "Lines (printed before the author's blocks)"}
      actions={
        !readOnly && (
          <span className="flex gap-1">
            <SmallButton onClick={() => setLines([...lines, { runs: [{ lit: "" }] }])}>
              <Plus className="size-3" /> Text line
            </SmallButton>
            <SmallButton onClick={() => setLines([...lines, { fieldTable: { fields: names.fields.slice(0, 1) } }])}>
              <Plus className="size-3" /> Field table
            </SmallButton>
            <SmallButton onClick={() => pickImage(null)}>
              <Plus className="size-3" /> {busy ? "Uploading…" : "Image"}
            </SmallButton>
          </span>
        )
      }
    >
      <input
        ref={fileInput}
        type="file"
        accept={IMAGE_ACCEPT}
        className="hidden"
        data-line-image-upload=""
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {error && (
        <p className="text-xs text-red-600" role="alert">
          {error}
        </p>
      )}
      {lines.length === 0 && <p className="text-sm text-neutral-500">No template lines.</p>}
      {lines.map((line, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-lg border p-3" data-line={i}>
          <div className="flex items-center gap-2 text-xs text-neutral-500">
            <span className="font-medium text-neutral-700">{"runs" in line ? "Text line" : "image" in line ? "Image" : "Field table"}</span>
            <Select className="ml-auto h-7 w-40 text-xs" value={line.style} placeholder="(no style)" options={names.styles} disabled={readOnly} aria-label="Line style" onChange={(s) => setLine(i, patch(line, "style", s))} />
            {!readOnly && (
              <>
                <IconButton label="Move up" onClick={() => setLines(moveIn(lines, i, -1))}>
                  <ArrowUp className="size-3.5" />
                </IconButton>
                <IconButton label="Move down" onClick={() => setLines(moveIn(lines, i, 1))}>
                  <ArrowDown className="size-3.5" />
                </IconButton>
                <IconButton label="Remove line" onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                  <Trash2 className="size-3.5" />
                </IconButton>
              </>
            )}
          </div>
          {"runs" in line ? (
            <RunsEditor runs={line.runs} names={names} allowCounters={false} disabled={readOnly} onChange={(runs) => setLine(i, { ...line, runs })} />
          ) : "image" in line ? (
            <div className="flex items-center gap-3">
              <div className="flex h-14 w-20 items-center justify-center overflow-hidden rounded border bg-neutral-50">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {assetUrl(line.image.assetId) ? <img src={assetUrl(line.image.assetId)} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-[10px] text-neutral-400">no preview</span>}
              </div>
              {!readOnly && (
                <SmallButton onClick={() => pickImage(i)}>{busy ? "Uploading…" : "Replace"}</SmallButton>
              )}
              <label className="flex items-center gap-2 text-xs text-neutral-600">
                Width
                <input type="range" min={5} max={100} value={line.image.width ?? 30} disabled={readOnly} onChange={(e) => setLine(i, { ...line, image: { ...line.image, width: Number(e.target.value) } })} aria-label="Image width" />
                {line.image.width ?? 30}% of the text width
              </label>
              <span className="text-xs text-neutral-500">Its line style aligns and spaces it.</span>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              <Field label="Fields (one row each)" className="col-span-3">
                <Chips values={line.fieldTable.fields} options={names.fields} disabled={readOnly} onChange={(fields) => setLine(i, { ...line, fieldTable: { ...line.fieldTable, fields } })} />
              </Field>
              <Field label="Label style">
                <Select value={line.fieldTable.labelStyle} placeholder="(none)" options={names.styles} disabled={readOnly} onChange={(s) => setLine(i, { ...line, fieldTable: patch(line.fieldTable, "labelStyle", s) })} />
              </Field>
              <Field label="Value style">
                <Select value={line.fieldTable.valueStyle} placeholder="(none)" options={names.styles} disabled={readOnly} onChange={(s) => setLine(i, { ...line, fieldTable: patch(line.fieldTable, "valueStyle", s) })} />
              </Field>
            </div>
          )}
        </div>
      ))}
    </Group>
  );
}

function RegionNumbering({ region, update, readOnly }: RegionProps) {
  const n = region.pageNumbering;
  return (
    <Group title="Page numbering" actions={<Toggle label={n ? "Numbered" : "Unnumbered"} checked={!!n} disabled={readOnly} onChange={(on) => update({ ...region, pageNumbering: on ? { numeral: "decimal", start: 1 } : null })} />}>
      {n ? (
        <div className="grid grid-cols-3 gap-4">
          <Field label="Numerals">
            <Select value={n.numeral} options={NUMERALS} disabled={readOnly} onChange={(numeral) => numeral && update({ ...region, pageNumbering: { ...n, numeral } })} />
          </Field>
          <Field label="Starts at" hint='"Continue" carries on from the last numbered region'>
            <div className="flex gap-2">
              <Select
                className="w-32"
                value={n.start === "continue" ? "continue" : "number"}
                options={[
                  { value: "number", label: "Number" },
                  { value: "continue", label: "Continue" },
                ]}
                disabled={readOnly}
                onChange={(m) => update({ ...region, pageNumbering: { ...n, start: m === "continue" ? "continue" : 1 } })}
              />
              {n.start !== "continue" && <NumberInput value={n.start} min={0} step={1} disabled={readOnly} onChange={(s) => update({ ...region, pageNumbering: { ...n, start: s ?? 1 } })} />}
            </div>
          </Field>
          <div className="flex items-end pb-1.5">
            <Toggle
              label="Authors may change the first page"
              checked={n.authorOverride !== false}
              disabled={readOnly}
              onChange={(on) => update({ ...region, pageNumbering: patch(n, "authorOverride", on ? undefined : false) })}
            />
          </div>
        </div>
      ) : (
        <p className="text-sm text-neutral-500">Pages in this region show no number and don’t count towards “continue”.</p>
      )}
    </Group>
  );
}

function RunningSlots({ title, value, onChange, numbered, readOnly }: { title: string; value: RunningSlotsSpec | null | undefined; onChange: (v: RunningSlotsSpec | null | undefined) => void; numbered: boolean; readOnly: boolean }) {
  const { names } = useStudio();
  return (
    <Group title={title} actions={<Toggle label={value ? "Shown" : "None"} checked={!!value} disabled={readOnly} onChange={(on) => onChange(on ? { center: numbered ? [{ pageNumber: true }] : [] } : undefined)} />}>
      {value && (
        <div className="flex flex-col gap-3 rounded-lg border p-3">
          <Field label="Style">
            <Select value={value.style} placeholder="(none)" options={names.styles} disabled={readOnly} onChange={(s) => onChange(patch(value, "style", s))} />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            {(["left", "center", "right"] as const).map((side) => (
              <Field key={side} label={side[0].toUpperCase() + side.slice(1)}>
                <RunsEditor runs={value[side]} names={names} allowCounters={false} allowPageNumber={numbered} disabled={readOnly} onChange={(runs) => onChange(patch(value, side, runs.length ? runs : undefined))} />
              </Field>
            ))}
          </div>
          <p className="text-xs text-neutral-500">Running text is the same on every page of the region; only the page number changes.</p>
        </div>
      )}
    </Group>
  );
}

function RegionBorder({ region, update, readOnly }: RegionProps) {
  const b = region.border;
  return (
    <Group title="Page border" actions={<Toggle label={b ? "On" : "Off"} checked={!!b} disabled={readOnly} onChange={(on) => update(patch(region, "border", on ? { width: 0.75, inset: 36 } : undefined))} />}>
      {b && (
        <div className="grid grid-cols-4 gap-4">
          <Field label="Width">
            <NumberInput value={b.width} unit="pt" min={0.1} step={0.25} disabled={readOnly} onChange={(w) => update({ ...region, border: { ...b, width: w ?? 0.5 } })} />
          </Field>
          <Field label="Line">
            <Select value={b.style ?? "solid"} options={["solid", "double", "dashed", "dotted"] as const} disabled={readOnly} onChange={(s) => update({ ...region, border: patch(b, "style", s === "solid" ? undefined : s) })} />
          </Field>
          <Field label="Colour">
            <ColorInput value={b.color} disabled={readOnly} onChange={(c) => update({ ...region, border: patch(b, "color", c) })} />
          </Field>
          <Field label="Inset" hint="Distance from the page edge">
            <NumberInput value={b.inset} unit="pt" min={0} disabled={readOnly} onChange={(i) => update({ ...region, border: patch(b, "inset", i) })} />
          </Field>
        </div>
      )}
    </Group>
  );
}

function SmallButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs hover:bg-neutral-50" onClick={onClick}>
      {children}
    </button>
  );
}

function IconButton({ children, onClick, label }: { children: ReactNode; onClick: () => void; label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-800" onClick={onClick}>
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Generated pages
// ---------------------------------------------------------------------------

export function GeneratedSection() {
  const { own, flat, parentFlat, readOnly, setOwn, issues, names, focus } = useStudio();
  const list = flat.generated;
  const focused = focus?.section === "generated" ? focus.key : undefined;
  const [picked, setSelected] = useState<string | null>(focused ?? list[0]?.id ?? null);
  const [seenFocus, setSeenFocus] = useState(focus);
  if (seenFocus !== focus) {
    setSeenFocus(focus);
    if (focused) setSelected(focused);
  }
  const selected = list.some((g) => g.id === picked) ? picked : (list[0]?.id ?? null);
  const gen = list.find((g) => g.id === selected) ?? null;
  const setList = (fn: (l: GeneratedSpec[]) => GeneratedSpec[]) => setOwn((o) => ({ ...o, generated: fn(o.generated ?? flat.generated) }));
  const update = (next: GeneratedSpec) => setList((l) => l.map((g) => (g.id === gen?.id ? next : g)));
  const macro = gen ? getMacro(gen.macro) : undefined;
  const parentGen = parentFlat?.generated.find((g) => g.id === selected);

  return (
    <div className="grid h-full min-h-0 grid-cols-[17rem_minmax(0,1fr)]">
      <ItemList
        title="Generated Pages"
        description="Contents, lists of figures and tables, abbreviations: collected by a macro, styled here."
        disabled={readOnly}
        selected={selected}
        onSelect={setSelected}
        onAdd={() => {
          const id = freshKey("gen_lof", list.map((g) => g.id));
          setList((l) => [
            ...l,
            { id, macro: "listOfFigures", title: "List of Figures", place: { region: names.contentRegions[0] ?? names.regions[0], order: l.length + 1 }, entries: { "1": { runs: [{ field: "self.title" }], leader: "dots", showPage: true } } },
          ]);
          setSelected(id);
        }}
        onMove={(id, d) => setList((l) => moveIn(l, l.findIndex((g) => g.id === id), d))}
        items={list.map((g) => ({
          key: g.id,
          title: g.title,
          subtitle: `${g.macro} · ${g.place.region} #${g.place.order}`,
          origin: parentFlat ? originOf(g, parentFlat.generated.find((p) => p.id === g.id)) : undefined,
          issues: issuesFor(issues, "generated", g.id).length,
        }))}
      />
      <div className="min-h-0 overflow-y-auto" data-detail={selected ?? ""}>
        {!gen ? (
          <Empty>No generated pages. Add a table of contents or a list of figures.</Empty>
        ) : (
          <>
            <ItemHeader
              title={gen.title}
              subtitle={macro ? `${macro.label} — reads ${macro.reads?.blockTypes?.join(", ") ?? "the document"}` : undefined}
              ownValue={own.generated ? gen : undefined}
              parentValue={parentGen}
              readOnly={readOnly}
              issues={issuesFor(issues, "generated", gen.id)}
              onReset={parentGen ? () => update(parentGen) : undefined}
              onDelete={() => setList((l) => l.filter((g) => g.id !== gen.id))}
            />
            <div className="flex flex-col gap-6 p-5">
              <div className="grid grid-cols-4 gap-4">
                <Field label="Id" required>
                  <TextInput
                    value={gen.id}
                    commitOnBlur
                    disabled={readOnly}
                    onChange={(id) => {
                      if (!id || list.some((g) => g.id === id)) return;
                      update({ ...gen, id });
                      setSelected(id);
                    }}
                  />
                </Field>
                <Field label="Title" required>
                  <TextInput value={gen.title} disabled={readOnly} onChange={(title) => update({ ...gen, title })} />
                </Field>
                <Field label="Macro" required>
                  <Select value={gen.macro} options={listMacros().map((m) => ({ value: m.name, label: m.label }))} disabled={readOnly} onChange={(m) => m && update({ ...gen, macro: m, options: undefined })} />
                </Field>
                <div />
                <Field label="Region">
                  <Select value={gen.place.region} options={names.regions} disabled={readOnly} onChange={(r) => r && update({ ...gen, place: { ...gen.place, region: r } })} />
                </Field>
                <Field label="Order" hint="After the region's content, by ascending order">
                  <NumberInput value={gen.place.order} step={1} disabled={readOnly} onChange={(o) => update({ ...gen, place: { ...gen.place, order: o ?? 0 } })} />
                </Field>
                <Field label="Options (JSON)" className="col-span-2" hint="Checked against the macro's options at publish">
                  <JsonInput value={gen.options} rows={2} allowUndefined disabled={readOnly} onChange={(o) => update(patch(gen, "options", o as Record<string, unknown> | undefined))} />
                </Field>
              </div>
              {Array.from({ length: macro?.maxDepth ?? 1 }, (_, i) => String(i + 1)).map((depth) => (
                <EntryEditor
                  key={depth}
                  depth={depth}
                  value={gen.entries[depth]}
                  selfFields={[...(macro?.entryFields ?? [])]}
                  readOnly={readOnly}
                  onChange={(e) => {
                    const entries = { ...gen.entries };
                    if (e) entries[depth] = e;
                    else delete entries[depth];
                    update({ ...gen, entries });
                  }}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function EntryEditor({ depth, value, onChange, selfFields, readOnly }: { depth: string; value: GeneratedEntrySpec | undefined; onChange: (v: GeneratedEntrySpec | undefined) => void; selfFields: string[]; readOnly: boolean }) {
  const { names } = useStudio();
  return (
    <Group
      title={`Entries at depth ${depth}`}
      actions={<Toggle label={value ? "Listed" : "Left out"} checked={!!value} disabled={readOnly} onChange={(on) => onChange(on ? { runs: [{ field: selfFields.includes("title") ? "self.title" : `self.${selfFields[0] ?? "title"}` }], leader: "dots", showPage: true } : undefined)} />}
    >
      {value && (
        <div className="flex flex-col gap-3 rounded-lg border p-3">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Style">
              <Select value={value.style} placeholder="(none)" options={names.styles} disabled={readOnly} onChange={(s) => onChange(patch(value, "style", s))} />
            </Field>
            <Field label="Leader">
              <Select value={value.leader ?? "none"} options={["dots", "none"] as const} disabled={readOnly} onChange={(l) => onChange(patch(value, "leader", l === "none" ? undefined : l))} />
            </Field>
            <div className="flex items-end pb-1.5">
              <Toggle label="Page number" checked={value.showPage !== false} disabled={readOnly} onChange={(on) => onChange(patch(value, "showPage", on ? undefined : false))} />
            </div>
          </div>
          <Field label="Entry">
            <RunsEditor runs={value.runs} names={names} selfFields={selfFields} disabled={readOnly} onChange={(runs) => onChange({ ...value, runs })} />
          </Field>
          <Toggle label="Different text for unnumbered targets" checked={!!value.unnumbered} disabled={readOnly} onChange={(on) => onChange(patch(value, "unnumbered", on ? { runs: [{ field: "self.title" }] } : undefined))} />
          {value.unnumbered && (
            <div className="grid grid-cols-[minmax(0,1fr)_10rem] gap-3">
              <RunsEditor runs={value.unnumbered.runs} names={names} selfFields={selfFields} disabled={readOnly} onChange={(runs) => onChange({ ...value, unnumbered: { ...value.unnumbered!, runs } })} />
              <Select value={value.unnumbered.style} placeholder="(entry style)" options={names.styles} disabled={readOnly} onChange={(s) => onChange({ ...value, unnumbered: patch(value.unnumbered!, "style", s) })} />
            </div>
          )}
        </div>
      )}
    </Group>
  );
}

// ---------------------------------------------------------------------------
// Skeleton
// ---------------------------------------------------------------------------

export function SkeletonSection() {
  const { own, flat, parentFlat, readOnly, setOwn, issues, names, focus } = useStudio();
  const list = flat.skeleton ?? [];
  const focused = focus?.section === "skeleton" ? focus.key : undefined;
  const [picked, setSelected] = useState<string | null>(focused ?? list[0]?.slot ?? null);
  const [seenFocus, setSeenFocus] = useState(focus);
  if (seenFocus !== focus) {
    setSeenFocus(focus);
    if (focused) setSelected(focused);
  }
  const selected = list.some((s) => s.slot === picked) ? picked : (list[0]?.slot ?? null);
  const entry = list.find((s) => s.slot === selected) ?? null;
  const setList = (fn: (l: SkeletonEntry[]) => SkeletonEntry[]) =>
    setOwn((o) => {
      const next = fn(o.skeleton ?? flat.skeleton ?? []);
      const out: TemplateSpec = { ...o, skeleton: next };
      if (!next.length && !parentFlat?.skeleton) delete out.skeleton;
      return out;
    });
  const update = (next: SkeletonEntry) => setList((l) => l.map((s) => (s.slot === entry?.slot ? next : s)));
  const paletteLabel = (key: string) => flat.authoring?.palette[key]?.label ?? key;

  return (
    <div className="grid h-full min-h-0 grid-cols-[17rem_minmax(0,1fr)]">
      <ItemList
        title="Skeleton"
        description="Locked blocks every document gets: authors write their content but can't delete, retype or retitle them."
        disabled={readOnly}
        selected={selected}
        onSelect={setSelected}
        onAdd={() => {
          const slot = freshKey("section", list.map((s) => s.slot));
          setList((l) => [...l, { slot, region: names.contentRegions[0] ?? "body", palette: names.palette.includes("heading") ? "heading" : (names.palette[0] ?? "section"), title: "New section" }]);
          setSelected(slot);
        }}
        onMove={(slot, d) => setList((l) => moveIn(l, l.findIndex((s) => s.slot === slot), d))}
        items={list.map((s) => ({
          key: s.slot,
          title: s.title ?? s.slot,
          subtitle: `${paletteLabel(s.palette)} · ${s.region}`,
          origin: parentFlat ? originOf(s, parentFlat.skeleton?.find((p) => p.slot === s.slot)) : undefined,
          issues: issues.filter((i) => i.section === "skeleton" && i.message.includes(s.slot)).length,
        }))}
      />
      <div className="min-h-0 overflow-y-auto" data-detail={selected ?? ""}>
        {!entry ? (
          <Empty>No locked structure. Documents start empty.</Empty>
        ) : (
          <>
            <ItemHeader
              title={`Slot: ${entry.slot}`}
              ownValue={own.skeleton ? entry : undefined}
              parentValue={parentFlat?.skeleton?.find((p) => p.slot === entry.slot)}
              readOnly={readOnly}
              issues={issues.filter((i) => i.section === "skeleton" && i.message.includes(entry.slot))}
              onDelete={() => setList((l) => l.filter((s) => s.slot !== entry.slot))}
            />
            <div className="grid grid-cols-2 gap-4 p-5">
              <Field label="Slot" required hint="Stable name stored on the block (attrs.slot)">
                <TextInput
                  value={entry.slot}
                  commitOnBlur
                  disabled={readOnly}
                  onChange={(slot) => {
                    if (!slot || list.some((s) => s.slot === slot)) return;
                    update({ ...entry, slot });
                    setSelected(slot);
                  }}
                />
              </Field>
              <Field label="Region" required>
                <Select value={entry.region} options={names.contentRegions} disabled={readOnly} onChange={(r) => r && update({ ...entry, region: r })} />
              </Field>
              <Field label="Block" required hint="The palette entry it's built from">
                <Select value={entry.palette} options={names.palette.map((p) => ({ value: p, label: paletteLabel(p) }))} disabled={readOnly} onChange={(p) => p && update({ ...entry, palette: p })} />
              </Field>
              <Field label="Fixed title" hint="Sections, figures, tables only; empty = the author titles it">
                <TextInput value={entry.title} placeholder="(author's)" disabled={readOnly} onChange={(t) => update(patch(entry, "title", t.trim() ? t : undefined))} />
              </Field>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
