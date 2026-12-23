"use client";

import { BLOCK_TYPES } from "@block-editor/doc-model";
import { facesFor, FONT_FAMILIES,fontFaceCss } from "@block-editor/fonts";
import { styleToCss } from "@block-editor/render-dom";
import { formatNumeral } from "@block-editor/resolver";
import {
  type BlockRenderSpec,
  type BoxSpacing,
  checkRuleKey,
  ComputedExprSchema,
  type CounterSpec,
  type FieldSpec,
  INSERTABLE_TYPES,
  type LabelSpec,
  MARK_TYPES,
  type PaletteEntry,
  type RefFormatSpec,
  REQUIRABLE_PARTS,
  type RuleSpec,
  type StyleSpec,
} from "@block-editor/template";
import { RotateCcw } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";

import { cn } from "@/lib/utils";

import { useStudio } from "./context";
import { Chips, Empty, Field, Group, ItemList, JsonInput, NumberInput, RunsEditor, Select, TextInput, Toggle } from "./controls";
import { ItemHeader, OverridesTable } from "./inheritance";
import { freshKey, issuesFor, recordItems, recordOf, type RecordSection, renameRecordItem, resolveStyle, setRecordItem } from "./model";

const NUMERALS = [
  { value: "decimal", label: "1, 2, 3" },
  { value: "lowerRoman", label: "i, ii, iii" },
  { value: "upperRoman", label: "I, II, III" },
  { value: "lowerAlpha", label: "a, b, c" },
  { value: "upperAlpha", label: "A, B, C" },
] as const;
export { NUMERALS };

const SECTION_ID: Record<RecordSection, "fields" | "counters" | "styles" | "blocks" | "refs" | "palette"> = {
  fields: "fields",
  counters: "counters",
  styles: "styles",
  blocks: "blocks",
  refs: "refs",
  palette: "palette",
};

interface DetailProps<T> {
  itemKey: string;
  value: T;
  parentValue: T | undefined;
  update: (next: T) => void;
  readOnly: boolean;
}

/**
 * A keyed table (styles, counters, …) as a list and a detail pane. Edits
 * to an inherited entry write the whole effective entry into this
 * version's spec, which makes it an override; "Reset" drops it again.
 */
function RecordSectionView<T extends object>({
  section,
  title,
  description,
  newKey,
  newItem,
  subtitle,
  tags,
  Detail,
  renameValidator,
}: {
  section: RecordSection;
  title: string;
  description: string;
  newKey: string;
  newItem: (key: string) => T;
  subtitle?: (value: T, key: string) => string | undefined;
  tags?: (value: T, key: string) => ReactNode;
  Detail: (props: DetailProps<T>) => ReactNode;
  renameValidator?: (key: string) => string | null;
}) {
  const { own, parentFlat, readOnly, setOwn, issues, focus } = useStudio();
  const items = recordItems<T>(own, parentFlat, section);
  const focused = focus?.section === SECTION_ID[section] ? focus.key : undefined;
  const [picked, setSelected] = useState<string | null>(focused ?? items[0]?.key ?? null);
  const [seenFocus, setSeenFocus] = useState(focus);
  if (seenFocus !== focus) {
    setSeenFocus(focus);
    if (focused) setSelected(focused);
  }
  const selected = items.some((i) => i.key === picked) ? picked : (items[0]?.key ?? null);
  const current = items.find((i) => i.key === selected) ?? null;

  const parentValue = (k: string) => recordOf(parentFlat, section)[k] as T | undefined;
  const ownValue = (k: string) => recordOf(own, section)[k];
  const sectionId = SECTION_ID[section];
  const [renameError, setRenameError] = useState<string | null>(null);

  return (
    <div className="grid h-full min-h-0 grid-cols-[17rem_minmax(0,1fr)]">
      <ItemList
        title={title}
        description={description}
        searchable
        disabled={readOnly}
        selected={selected}
        onSelect={setSelected}
        addLabel="Add"
        onAdd={() => {
          const key = freshKey(newKey, items.map((i) => i.key));
          setOwn((o) => setRecordItem(o, section, key, newItem(key)));
          setSelected(key);
        }}
        items={items.map((i) => ({
          key: i.key,
          title: i.key,
          subtitle: i.removed ? "removed in this version" : i.value ? subtitle?.(i.value, i.key) : undefined,
          origin: parentFlat ? i.origin : undefined,
          removed: i.removed,
          issues: issuesFor(issues, sectionId, i.key).length,
          tags: i.value ? tags?.(i.value, i.key) : undefined,
        }))}
      />
      <div className="min-h-0 overflow-y-auto" data-detail={selected ?? ""}>
        {!current ? (
          <Empty>Select an entry, or add one.</Empty>
        ) : (
          <>
            <ItemHeader
              title={
                current.origin === "own" && !readOnly ? (
                  <span className="flex flex-col gap-1">
                    <TextInput
                      className="h-8 w-64 font-semibold"
                      aria-label="Key"
                      value={current.key}
                      commitOnBlur
                      onChange={(to) => {
                        const error = !to ? "A key can't be empty" : to !== current.key && items.some((i) => i.key === to) ? `"${to}" already exists` : (renameValidator?.(to) ?? null);
                        setRenameError(error);
                        if (error || to === current.key) return;
                        setOwn((o) => renameRecordItem(o, section, current.key, to));
                        setSelected(to);
                      }}
                    />
                    {renameError && <span className="text-xs font-normal text-red-600">{renameError}</span>}
                  </span>
                ) : (
                  current.key
                )
              }
              subtitle={current.origin === "own" ? undefined : "Renaming an inherited entry isn't possible; add a new one instead."}
              ownValue={ownValue(current.key)}
              parentValue={parentValue(current.key)}
              readOnly={readOnly}
              issues={issuesFor(issues, sectionId, current.key)}
              onReset={() => setOwn((o) => setRecordItem(o, section, current.key, undefined))}
              onDelete={
                current.origin === "own"
                  ? () => setOwn((o) => setRecordItem(o, section, current.key, undefined))
                  : section === "palette" && !current.removed
                    ? () => setOwn((o) => setRecordItem(o, section, current.key, null))
                    : undefined
              }
              deleteLabel={current.origin === "own" ? "Delete" : "Remove from palette"}
            />
            {current.removed || !current.value ? (
              <div className="flex flex-col items-start gap-3 p-5 text-sm text-neutral-600">
                This inherited entry is removed in this version, so the editor doesn’t offer it.
                {!readOnly && (
                  <button type="button" className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs hover:bg-neutral-50" onClick={() => setOwn((o) => setRecordItem(o, section, current.key, undefined))}>
                    <RotateCcw className="size-3.5" />
                    Restore
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-6 p-5">
                <Detail
                  key={current.key}
                  itemKey={current.key}
                  value={current.value}
                  parentValue={parentValue(current.key)}
                  readOnly={readOnly}
                  update={(next) => setOwn((o) => setRecordItem(o, section, current.key, next))}
                />
                {current.origin !== "own" && parentValue(current.key) && (
                  <OverridesTable
                    parent={parentValue(current.key) as Record<string, unknown>}
                    effective={current.value as Record<string, unknown>}
                    readOnly={readOnly}
                    onReset={(k) => {
                      const p = parentValue(current.key) as Record<string, unknown>;
                      setOwn((o) => setRecordItem(o, section, current.key, { ...current.value, [k]: p[k] }));
                    }}
                  />
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Set or clear (undefined) one optional property of an object. */
function patch<T extends object, K extends keyof T>(value: T, key: K, next: T[K] | undefined): T {
  const out = { ...value };
  if (next === undefined) delete out[key];
  else out[key] = next;
  return out;
}

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

function FieldDetail({ value, update, readOnly }: DetailProps<FieldSpec>) {
  const computed = "computed" in value;
  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Label" required>
          <TextInput value={value.label} disabled={readOnly} onChange={(label) => update({ ...value, label })} />
        </Field>
        <Field label="Value" hint="Input: authors fill it in. Computed: the resolver works it out from the content.">
          <Select
            value={computed ? "computed" : "input"}
            options={[
              { value: "input", label: "Filled in by the author" },
              { value: "computed", label: "Computed" },
            ]}
            disabled={readOnly}
            onChange={(mode) =>
              update(mode === "computed" ? { type: "number", label: value.label, computed: { fn: "count", of: { types: ["figure"] } } } : { type: "string", label: value.label, required: false })
            }
          />
        </Field>
      </div>
      {computed ? (
        <>
          <Field label="Type">
            <Select value={value.type} options={["number", "string"] as const} disabled={readOnly} onChange={(type) => type && update({ ...value, type })} />
          </Field>
          <Field label="Expression" hint="count, wordCount, concat, max/min, formatDate (JSON)">
            <JsonInput value={value.computed} schema={ComputedExprSchema} disabled={readOnly} onChange={(c) => update({ ...value, computed: c as never })} />
          </Field>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          <Field label="Type">
            <Select
              value={value.type}
              options={["string", "richText", "number", "date", "asset"] as const}
              disabled={readOnly}
              onChange={(type) => type && update({ ...patch(value, "default", undefined), type })}
            />
          </Field>
          <div className="flex items-end pb-1.5">
            <Toggle label="Required" checked={value.required} disabled={readOnly} onChange={(required) => update({ ...value, required })} />
          </div>
          {value.type === "date" && (
            <Field label="Display format" hint='e.g. "D MMMM YYYY"; the stored value stays YYYY-MM-DD'>
              <TextInput value={value.format} placeholder="YYYY-MM-DD" disabled={readOnly} onChange={(f) => update(patch(value, "format", f || undefined))} />
            </Field>
          )}
          {value.type === "number" ? (
            <Field label="Default">
              <NumberInput value={typeof value.default === "number" ? value.default : undefined} disabled={readOnly} onChange={(d) => update(patch(value, "default", d))} />
            </Field>
          ) : value.type !== "asset" ? (
            <Field label="Default">
              <TextInput value={typeof value.default === "string" ? value.default : undefined} disabled={readOnly} onChange={(d) => update(patch(value, "default", d === "" ? undefined : d))} />
            </Field>
          ) : null}
        </div>
      )}
    </>
  );
}

export function FieldsSection() {
  return (
    <RecordSectionView<FieldSpec>
      section="fields"
      title="Fields"
      description="Values authors fill in once per document (title, date, …), or computed from the content."
      newKey="field"
      newItem={() => ({ type: "string", required: false, label: "New field" })}
      subtitle={(v) => `${v.label} · ${"computed" in v ? "computed" : v.type}${"required" in v && v.required ? " · required" : ""}`}
      Detail={FieldDetail}
    />
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

function RuleInput({ value, onChange, disabled }: { value: RuleSpec | undefined; onChange: (v: RuleSpec | undefined) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-1.5">
      <input type="checkbox" checked={!!value} disabled={disabled} aria-label="Enabled" onChange={(e) => onChange(e.target.checked ? { width: 0.5 } : undefined)} />
      {value && (
        <>
          <div className="w-20">
            <NumberInput value={value.width} unit="pt" min={0} step={0.25} disabled={disabled} onChange={(w) => onChange({ ...value, width: w ?? 0 })} />
          </div>
          <Select
            className="w-24"
            value={value.style ?? "solid"}
            options={["solid", "double", "dashed", "dotted"] as const}
            disabled={disabled}
            onChange={(s) => onChange(patch(value, "style", s === "solid" ? undefined : s))}
          />
          <ColorInput value={value.color} disabled={disabled} onChange={(c) => onChange(patch(value, "color", c))} />
        </>
      )}
    </div>
  );
}

function ColorInput({ value, onChange, disabled }: { value: string | undefined; onChange: (v: string | undefined) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-1">
      <input
        type="color"
        className="size-8 shrink-0 cursor-pointer rounded border border-neutral-200 bg-white p-0.5 disabled:cursor-default"
        value={/^#[0-9a-f]{6}$/i.test(value ?? "") ? value : "#000000"}
        disabled={disabled}
        aria-label="Colour"
        onChange={(e) => onChange(e.target.value)}
      />
      <TextInput className="w-24 font-mono text-xs" value={value} placeholder="inherit" disabled={disabled} onChange={(c) => onChange(c || undefined)} />
    </div>
  );
}

function Padding({ value, onChange, disabled }: { value: BoxSpacing | undefined; onChange: (v: BoxSpacing | undefined) => void; disabled?: boolean }) {
  const sides = typeof value === "number" ? { top: value, right: value, bottom: value, left: value } : (value ?? {});
  const set = (side: "top" | "right" | "bottom" | "left", v: number | undefined) => {
    const next = { ...sides, [side]: v };
    const vals = (["top", "right", "bottom", "left"] as const).map((s) => next[s]);
    if (vals.every((x) => x === undefined)) return onChange(undefined);
    if (vals.every((x) => x === vals[0])) return onChange(vals[0]);
    onChange(Object.fromEntries(Object.entries(next).filter(([, x]) => x !== undefined)));
  };
  return (
    <div className="grid grid-cols-4 gap-1">
      {(["top", "right", "bottom", "left"] as const).map((s) => (
        <NumberInput key={s} value={sides[s]} placeholder={s[0].toUpperCase()} min={0} disabled={disabled} onChange={(v) => set(s, v)} />
      ))}
    </div>
  );
}

let fontsInjected = false;
/** The bundled fonts, so style swatches show the real faces. */
function useBundledFonts() {
  useEffect(() => {
    if (fontsInjected) return;
    fontsInjected = true;
    const el = document.createElement("style");
    el.textContent = fontFaceCss(
      facesFor(FONT_FAMILIES.map((f) => f.family)),
      (file) => `/vendor/fonts/${file}`
    );
    document.head.appendChild(el);
  }, []);
}

function StyleDetail({ itemKey, value, update, readOnly }: DetailProps<StyleSpec>) {
  const { flat, names } = useStudio();
  useBundledFonts();
  const resolved = useMemo(() => resolveStyle({ ...flat.styles, [itemKey]: value }, itemKey), [flat.styles, itemKey, value]);
  const inherited = useMemo(() => (value.inherit ? resolveStyle(flat.styles, value.inherit) : {}), [flat.styles, value.inherit]);
  const set = <K extends keyof StyleSpec>(k: K) => (v: StyleSpec[K] | undefined) => update(patch(value, k, v));
  const ph = (k: keyof StyleSpec) => (inherited[k as keyof typeof inherited] !== undefined ? String(inherited[k as keyof typeof inherited]) : undefined);

  return (
    <>
      <div className="rounded-lg border bg-neutral-50 p-4" data-style-swatch="">
        <div className="mx-auto max-w-md bg-white p-4 shadow-sm">
          <p style={{ ...styleToCss(resolved, { ordered: false }), margin: 0, breakAfter: undefined, breakInside: undefined }}>
            The quick brown fox jumps over the lazy dog. Sphinx of black quartz, judge my vow — 1234567890.
          </p>
        </div>
      </div>
      <Group title="Inheritance">
        <Field label="Inherits from" hint="Unset properties come from this style">
          <Select value={value.inherit} placeholder="(none)" options={names.styles.filter((s) => s !== itemKey)} disabled={readOnly} onChange={set("inherit")} />
        </Field>
      </Group>
      <Group title="Type">
        <div className="grid grid-cols-3 gap-4">
          <Field label="Font" className="col-span-3">
            <Select value={value.font} placeholder={ph("font") ? `${ph("font")} (inherited)` : "(inherit)"} options={FONT_FAMILIES.map((f) => f.family)} disabled={readOnly} onChange={set("font")} />
          </Field>
          <Field label="Size">
            <NumberInput value={value.size} unit="pt" min={1} placeholder={ph("size")} disabled={readOnly} onChange={set("size")} />
          </Field>
          <Field label="Leading" hint="Line height, × size">
            <NumberInput value={value.leading} step={0.05} min={0.5} placeholder={ph("leading")} disabled={readOnly} onChange={set("leading")} />
          </Field>
          <Field label="Colour">
            <ColorInput value={value.color} disabled={readOnly} onChange={set("color")} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-4">
          {(["bold", "italic", "smallCaps"] as const).map((k) => (
            <TriState key={k} label={k === "smallCaps" ? "Small caps" : k[0].toUpperCase() + k.slice(1)} value={value[k]} inherited={inherited[k]} disabled={readOnly} onChange={set(k)} />
          ))}
        </div>
      </Group>
      <Group title="Paragraph">
        <div className="grid grid-cols-3 gap-4">
          <Field label="Align">
            <Select value={value.align} placeholder={ph("align") ? `${ph("align")} (inherited)` : "(inherit)"} options={["left", "center", "right", "justify"] as const} disabled={readOnly} onChange={set("align")} />
          </Field>
          <Field label="Space before">
            <NumberInput value={value.spaceBefore} unit="pt" placeholder={ph("spaceBefore")} disabled={readOnly} onChange={set("spaceBefore")} />
          </Field>
          <Field label="Space after">
            <NumberInput value={value.spaceAfter} unit="pt" placeholder={ph("spaceAfter")} disabled={readOnly} onChange={set("spaceAfter")} />
          </Field>
          <Field label="First-line indent">
            <NumberInput value={value.indentFirstLine} unit="pt" placeholder={ph("indentFirstLine")} disabled={readOnly} onChange={set("indentFirstLine")} />
          </Field>
          <Field label="Left indent">
            <NumberInput value={value.indentLeft} unit="pt" placeholder={ph("indentLeft")} disabled={readOnly} onChange={set("indentLeft")} />
          </Field>
          <Field label="Width" hint="% of the text width">
            <NumberInput value={value.width} unit="%" min={1} max={100} placeholder={ph("width")} disabled={readOnly} onChange={set("width")} />
          </Field>
        </div>
      </Group>
      <Group title="Pagination">
        <div className="grid grid-cols-4 items-end gap-4">
          <TriState label="Keep with next" value={value.keepWithNext} inherited={inherited.keepWithNext} disabled={readOnly} onChange={set("keepWithNext")} />
          <TriState label="Keep together" value={value.keepTogether} inherited={inherited.keepTogether} disabled={readOnly} onChange={set("keepTogether")} />
          <Field label="Widows">
            <NumberInput value={value.widows} min={1} step={1} placeholder={ph("widows")} disabled={readOnly} onChange={set("widows")} />
          </Field>
          <Field label="Orphans">
            <NumberInput value={value.orphans} min={1} step={1} placeholder={ph("orphans")} disabled={readOnly} onChange={set("orphans")} />
          </Field>
        </div>
      </Group>
      <Group title="Box">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Background">
            <ColorInput value={value.background} disabled={readOnly} onChange={set("background")} />
          </Field>
          <Field label="Padding" hint="Top, right, bottom, left (pt)">
            <Padding value={value.padding} disabled={readOnly} onChange={set("padding")} />
          </Field>
          <Field label="Border">
            <RuleInput value={value.border} disabled={readOnly} onChange={set("border")} />
          </Field>
          <Field label="Border top">
            <RuleInput value={value.borderTop} disabled={readOnly} onChange={set("borderTop")} />
          </Field>
          <Field label="Border bottom">
            <RuleInput value={value.borderBottom} disabled={readOnly} onChange={set("borderBottom")} />
          </Field>
        </div>
      </Group>
      <Group title="Lists">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Bullet">
            <Select value={value.bullet} placeholder="(inherit)" options={["disc", "circle", "square", "dash", "none"] as const} disabled={readOnly} onChange={set("bullet")} />
          </Field>
          <Field label="Numbered lists">
            <Select value={value.listNumber} placeholder="(inherit)" options={NUMERALS} disabled={readOnly} onChange={set("listNumber")} />
          </Field>
        </div>
      </Group>
    </>
  );
}

/** On, off, or inherited: a style can switch a property back off. */
function TriState({ label, value, inherited, onChange, disabled }: { label: string; value: boolean | undefined; inherited?: boolean; onChange: (v: boolean | undefined) => void; disabled?: boolean }) {
  const opts = [
    { v: undefined, t: `Inherit${inherited !== undefined ? ` (${inherited ? "on" : "off"})` : ""}` },
    { v: true, t: "On" },
    { v: false, t: "Off" },
  ];
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-neutral-700">{label}</span>
      <div className="inline-flex rounded-md border border-neutral-200 p-0.5" role="radiogroup" aria-label={label}>
        {opts.map((o) => (
          <button
            key={String(o.v)}
            type="button"
            role="radio"
            aria-checked={value === o.v}
            disabled={disabled}
            className={cn("rounded px-2 py-0.5 text-xs", value === o.v ? "bg-neutral-900 text-white" : "text-neutral-600 hover:bg-neutral-100")}
            onClick={() => onChange(o.v)}
          >
            {o.t}
          </button>
        ))}
      </div>
    </div>
  );
}

export function StylesSection() {
  return (
    <RecordSectionView<StyleSpec>
      section="styles"
      title="Styles"
      description="Named text and box styles that block rules, labels and lines refer to."
      newKey="style"
      newItem={() => ({ inherit: "base" })}
      subtitle={(v) => [v.inherit && `← ${v.inherit}`, v.font, v.size && `${v.size}pt`, v.bold && "bold", v.italic && "italic"].filter(Boolean).join(" · ") || undefined}
      Detail={StyleDetail}
    />
  );
}

// ---------------------------------------------------------------------------
// Counters
// ---------------------------------------------------------------------------

function CounterDetail({ itemKey, value, update, readOnly }: DetailProps<CounterSpec>) {
  const { names } = useStudio();
  const p = value.incrementOn;
  const setP = (next: CounterSpec["incrementOn"]) => update({ ...value, incrementOn: next });
  const where = { ...(p.where ?? {}) };
  const onlyNumbered = where.numbered === true;
  delete where.numbered;
  return (
    <>
      <div className="rounded-lg border bg-neutral-50 px-4 py-3 text-sm">
        Counts{" "}
        <span className="font-medium">{p.types?.join(", ") || "every block"}</span>
        {p.depth !== undefined && <> at depth {p.depth}</>}
        {p.region && <> in region “{p.region}”</>}
        {p.role && <> in {p.role} regions</>}
        {onlyNumbered && <>, numbered only</>}
        . Shows {[0, 1, 2].map((i) => formatNumeral(value.startAt + i, value.numeral)).join(", ")}, …
        {value.resetBy && <> and restarts at each new “{value.resetBy}”.</>}
      </div>
      <Group title="Counts">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Block types" className="col-span-2">
            <Chips values={p.types ?? []} options={BLOCK_TYPES} disabled={readOnly} onChange={(types) => setP(patch(p, "types", types.length ? types : undefined))} />
          </Field>
          <Field label="Section depth" hint="1 = top-level sections">
            <NumberInput value={p.depth} min={1} step={1} placeholder="any" disabled={readOnly} onChange={(d) => setP(patch(p, "depth", d))} />
          </Field>
          <Field label="Region">
            <Select value={p.region} placeholder="(any)" options={names.regions} disabled={readOnly} onChange={(r) => setP(patch(p, "region", r))} />
          </Field>
          <Field label="Region role">
            <Select value={p.role} placeholder="(any)" options={["front", "body", "back"] as const} disabled={readOnly} onChange={(r) => setP(patch(p, "role", r))} />
          </Field>
          <div className="flex items-end pb-1.5">
            <Toggle
              label="Numbered blocks only"
              checked={onlyNumbered}
              disabled={readOnly}
              onChange={(on) => {
                const next = { ...where, ...(on ? { numbered: true } : {}) };
                setP(patch(p, "where", Object.keys(next).length ? next : undefined));
              }}
            />
          </div>
        </div>
      </Group>
      <Group title="Display">
        <div className="grid grid-cols-3 gap-4">
          <Field label="Numerals">
            <Select value={value.numeral} options={NUMERALS} disabled={readOnly} onChange={(n) => n && update({ ...value, numeral: n })} />
          </Field>
          <Field label="Starts at" hint="The first displayed value">
            <NumberInput value={value.startAt} step={1} disabled={readOnly} onChange={(s) => update({ ...value, startAt: s ?? 1 })} />
          </Field>
          <Field label="Reset by" hint="Restarts when this counter advances">
            <Select value={value.resetBy ?? undefined} placeholder="(never)" options={names.counters.filter((c) => c !== itemKey)} disabled={readOnly} onChange={(r) => update({ ...value, resetBy: r ?? null })} />
          </Field>
        </div>
      </Group>
    </>
  );
}

export function CountersSection() {
  return (
    <RecordSectionView<CounterSpec>
      section="counters"
      title="Counters"
      description="Numbering sequences: chapters, sections, figures, tables. Labels and references show them."
      newKey="counter"
      newItem={() => ({ incrementOn: { types: ["equation"] }, resetBy: null, startAt: 1, numeral: "decimal" })}
      subtitle={(v) => `${v.incrementOn.types?.join(", ") ?? "any"}${v.incrementOn.depth ? ` · depth ${v.incrementOn.depth}` : ""}${v.resetBy ? ` · resets by ${v.resetBy}` : ""}`}
      Detail={CounterDetail}
    />
  );
}

// ---------------------------------------------------------------------------
// Block rules
// ---------------------------------------------------------------------------

function LabelInput({
  value,
  onChange,
  disabled,
  allowPageNumber,
  selfFields,
  title,
}: {
  value: LabelSpec | undefined;
  onChange: (v: LabelSpec | undefined) => void;
  disabled: boolean;
  allowPageNumber?: boolean;
  selfFields?: string[];
  title: string;
}) {
  const { names } = useStudio();
  return (
    <Group
      title={title}
      actions={
        <Toggle label={value ? "On" : "Off"} checked={!!value} disabled={disabled} onChange={(on) => onChange(on ? { runs: [] } : undefined)} />
      }
    >
      {value && (
        <div className="grid grid-cols-[minmax(0,1fr)_10rem] gap-3">
          <RunsEditor runs={value.runs} names={names} disabled={disabled} allowPageNumber={allowPageNumber} selfFields={selfFields} onChange={(runs) => onChange({ ...value, runs })} />
          <Select value={value.style} placeholder="(block style)" options={names.styles} disabled={disabled} aria-label={`${title} style`} onChange={(s) => onChange(patch(value, "style", s))} />
        </div>
      )}
    </Group>
  );
}

function BlockRuleDetail({ itemKey, value, update, readOnly }: DetailProps<BlockRenderSpec>) {
  const { names } = useStudio();
  const set = <K extends keyof BlockRenderSpec>(k: K) => (v: BlockRenderSpec[K] | undefined) => update(patch(value, k, v));
  const type = itemKey.split(/[#@.]/)[0];
  return (
    <>
      <RuleKeyHelp ruleKey={itemKey} />
      <Group title="Look">
        <div className="grid grid-cols-2 gap-4">
          <Field label={type === "figure" || type === "table" ? "Caption style" : "Style"}>
            <Select value={value.style} placeholder="(none)" options={names.styles} disabled={readOnly} onChange={set("style")} />
          </Field>
          {(type === "figure" || type === "table") && (
            <Field label="Frame style" hint="The box around the image or the table grid">
              <Select value={value.frameStyle} placeholder="(none)" options={names.styles} disabled={readOnly} onChange={set("frameStyle")} />
            </Field>
          )}
          <Field label="Start on" hint="Pagination is template-only">
            <Select
              value={value.startOnPage}
              placeholder="(inherit)"
              options={[
                { value: "any", label: "Anywhere" },
                { value: "next", label: "A new page" },
                { value: "recto", label: "A right-hand page" },
              ]}
              disabled={readOnly}
              onChange={set("startOnPage")}
            />
          </Field>
        </div>
      </Group>
      <Group title="Numbering">
        <div className="grid grid-cols-3 gap-4">
          <Field label="Counter" hint="The block is numbered when this counter advances on it">
            <Select value={value.numbering?.counter} placeholder="(not numbered)" options={names.counters} disabled={readOnly} onChange={(c) => set("numbering")(c ? { counter: c } : undefined)} />
          </Field>
          <Field label="Label placement">
            <Select value={value.labelPlacement} placeholder="(default)" options={["before", "after", "above", "below"] as const} disabled={readOnly} onChange={set("labelPlacement")} />
          </Field>
          {type === "section" && (
            <Field label="Contents depth" hint="Depth in the table of contents; empty = leave out">
              <NumberInput value={value.tocDepth ?? undefined} min={1} step={1} placeholder="not listed" disabled={readOnly} onChange={(d) => set("tocDepth")(d ?? null)} />
            </Field>
          )}
        </div>
      </Group>
      <LabelInput title="Label" value={value.label} disabled={readOnly} selfFields={["title"]} onChange={set("label")} />
    </>
  );
}

function RuleKeyHelp({ ruleKey }: { ruleKey: string }) {
  const m = /^([^#@.]+)(?:#([^@.]+))?(?:@([^.]+))?(?:\.(\d+))?$/.exec(ruleKey);
  if (!m) return null;
  const [, type, variant, region, depth] = m;
  return (
    <div className="flex flex-wrap gap-1.5 text-xs text-neutral-600">
      Applies to
      <span className="rounded bg-neutral-100 px-1.5">{type}</span>
      {variant && <span className="rounded bg-amber-50 px-1.5 text-amber-800">variant {variant}</span>}
      {region && <span className="rounded bg-sky-50 px-1.5 text-sky-800">in {region}</span>}
      {depth && <span className="rounded bg-violet-50 px-1.5 text-violet-800">depth {depth}</span>}
      <span className="text-neutral-400">— merges over more general rules (type → @region → .depth → #variant)</span>
    </div>
  );
}

export function BlocksSection() {
  const { names } = useStudio();
  return (
    <RecordSectionView<BlockRenderSpec>
      section="blocks"
      title="Block Rules"
      description="How each block type looks, keyed type[#variant][@region][.depth]; matching rules merge."
      newKey="equation"
      newItem={() => ({})}
      subtitle={(v) => [v.style, v.numbering && `#${v.numbering.counter}`, v.label && "label"].filter(Boolean).join(" · ") || undefined}
      renameValidator={(key) => checkRuleKey(key, names.regions)}
      Detail={BlockRuleDetail}
    />
  );
}

// ---------------------------------------------------------------------------
// References
// ---------------------------------------------------------------------------

function RefDetail({ itemKey, value, update, readOnly }: DetailProps<RefFormatSpec>) {
  return (
    <>
      <RuleKeyHelp ruleKey={itemKey} />
      <p className="text-xs text-neutral-500">How a cross-reference to such a block reads, per display mode an author picks.</p>
      <LabelInput title="Full (e.g. “Figure 2.1”)" value={value.full} disabled={readOnly} onChange={(v) => update(patch(value, "full", v))} />
      <LabelInput title="Number only (e.g. “2.1”)" value={value.numberOnly} disabled={readOnly} onChange={(v) => update(patch(value, "numberOnly", v))} />
      <LabelInput title="Page (e.g. “p. 12”)" value={value.page} disabled={readOnly} allowPageNumber onChange={(v) => update(patch(value, "page", v))} />
    </>
  );
}

export function RefsSection() {
  const { names } = useStudio();
  return (
    <RecordSectionView<RefFormatSpec>
      section="refs"
      title="References"
      description="Cross-reference formats, keyed like block rules."
      newKey="equation"
      newItem={() => ({ full: { runs: [{ lit: "Equation " }] } })}
      subtitle={(v) => (["full", "numberOnly", "page"] as const).filter((k) => v[k]).join(" · ")}
      renameValidator={(key) => checkRuleKey(key, names.regions)}
      Detail={RefDetail}
    />
  );
}

// ---------------------------------------------------------------------------
// Authoring palette
// ---------------------------------------------------------------------------

function PaletteDetail({ itemKey, value, update, readOnly }: DetailProps<PaletteEntry>) {
  const { names } = useStudio();
  const set = <K extends keyof PaletteEntry>(k: K) => (v: PaletteEntry[K] | undefined) => update(patch(value, k, v));
  return (
    <>
      <div className="grid grid-cols-3 gap-4">
        <Field label="Label" required hint="Shown in the editor's insert menu">
          <TextInput value={value.label} disabled={readOnly} onChange={(l) => update({ ...value, label: l })} />
        </Field>
        <Field label="Block type" required>
          <Select value={value.base} options={INSERTABLE_TYPES} disabled={readOnly} onChange={(b) => b && update({ ...value, base: b })} />
        </Field>
        <Field label="Variant" hint={`Selects block rules keyed ${value.base}#variant`}>
          <TextInput value={value.variant} placeholder="(none)" disabled={readOnly} onChange={(v) => set("variant")(v || undefined)} />
        </Field>
      </div>
      <Group title="Author rules">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Required parts" hint="Empty ones are errors in the document">
            <Chips values={value.require ?? []} options={REQUIRABLE_PARTS} disabled={readOnly} onChange={(r) => set("require")(r.length ? (r as PaletteEntry["require"]) : undefined)} />
          </Field>
          <Field label="Cursor after insert">
            <Select value={value.focus} placeholder="(default)" options={REQUIRABLE_PARTS} disabled={readOnly} onChange={set("focus")} />
          </Field>
          <Field label="Allowed marks" className="col-span-2">
            <div className="flex flex-col gap-2">
              <Toggle label="All marks" checked={value.marks === undefined || value.marks === "all"} disabled={readOnly} onChange={(all) => set("marks")(all ? undefined : ["bold", "italic"])} />
              {Array.isArray(value.marks) && <Chips values={value.marks} options={MARK_TYPES} disabled={readOnly} onChange={(m) => set("marks")(m as PaletteEntry["marks"])} />}
            </div>
          </Field>
          <Field label="Initial children" hint="Palette entries inserted inside (containers only)" className="col-span-2">
            <Chips values={value.children ?? []} options={names.palette.filter((p) => p !== itemKey)} disabled={readOnly} onChange={(c) => set("children")(c.length ? c : undefined)} />
          </Field>
          <Field label="Default attributes (JSON)" className="col-span-2" hint='e.g. { "numbered": false }'>
            <JsonInput value={value.defaults} rows={3} allowUndefined disabled={readOnly} onChange={(d) => set("defaults")(d as Record<string, unknown> | undefined)} />
          </Field>
        </div>
      </Group>
    </>
  );
}

export function PaletteSection() {
  const { flat } = useStudio();
  if (!flat.authoring)
    return <Empty>This template has no authoring palette: the editor offers every block type and allows every mark. Add an entry in the JSON tab to start one.</Empty>;
  return (
    <RecordSectionView<PaletteEntry>
      section="palette"
      title="Authoring Palette"
      description="What the editor's insert menu offers, and the rules each block follows."
      newKey="entry"
      newItem={() => ({ label: "New block", base: "paragraph" })}
      subtitle={(v) => `${v.label} · ${v.base}${v.variant ? `#${v.variant}` : ""}`}
      tags={(v) => (v.require?.length ? <span className="text-[10px] text-amber-700">required</span> : null)}
      Detail={PaletteDetail}
    />
  );
}

export { ColorInput, LabelInput, patch, RuleInput, useBundledFonts };
