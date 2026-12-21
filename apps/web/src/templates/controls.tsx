"use client";

import type { LabelRun } from "@block-editor/template";
import { ChevronDown, ChevronUp, Hash, Plus, Search, Type, Variable, X } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

import type { Origin } from "./model";

// Small, dense form controls for the studio. They take values and report
// changes; none of them knows about TemplateSpec as a whole.

export const inputCls =
  "h-8 w-full min-w-0 rounded-md border border-neutral-200 bg-white px-2 text-sm outline-none focus-visible:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500/20 disabled:bg-neutral-50 disabled:text-neutral-500 aria-invalid:border-red-400";

export function Field({ label, hint, required, children, className }: { label: string; hint?: string; required?: boolean; children: ReactNode; className?: string }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="text-xs font-medium text-neutral-700" title={hint}>
        {label}
        {required && <span className="text-red-500"> *</span>}
        {hint && <span className="ml-1 font-normal text-neutral-400">ⓘ</span>}
      </span>
      {children}
    </label>
  );
}

export function TextInput({
  value,
  onChange,
  disabled,
  placeholder,
  invalid,
  list,
  commitOnBlur,
  className,
  ...rest
}: {
  value: string | undefined;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  invalid?: boolean;
  list?: string;
  /** Report only on blur or Enter (for keys and ids, which re-key state). */
  commitOnBlur?: boolean;
  className?: string;
  "aria-label"?: string;
}) {
  const [draft, setDraft] = useState(value ?? "");
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value ?? "");
  }
  return (
    <input
      className={cn(inputCls, className)}
      value={commitOnBlur ? draft : (value ?? "")}
      disabled={disabled}
      placeholder={placeholder}
      aria-invalid={invalid || undefined}
      list={list}
      aria-label={rest["aria-label"]}
      onChange={(e) => (commitOnBlur ? setDraft(e.target.value) : onChange(e.target.value))}
      onBlur={() => commitOnBlur && draft !== (value ?? "") && onChange(draft)}
      onKeyDown={(e) => {
        if (commitOnBlur && e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

/** A number, or undefined when cleared. */
export function NumberInput({
  value,
  onChange,
  disabled,
  placeholder,
  step = "any",
  min,
  max,
  unit,
}: {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  disabled?: boolean;
  placeholder?: string;
  step?: number | "any";
  min?: number;
  max?: number;
  unit?: string;
}) {
  const [draft, setDraft] = useState(value === undefined ? "" : String(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value === undefined ? "" : String(value));
  }
  return (
    <div className="relative">
      <input
        type="number"
        className={cn(inputCls, unit && "pr-8")}
        value={draft}
        step={step}
        min={min}
        max={max}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => {
          setDraft(e.target.value);
          if (e.target.value === "") onChange(undefined);
          else if (Number.isFinite(e.target.valueAsNumber)) onChange(e.target.valueAsNumber);
        }}
      />
      {unit && <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-xs text-neutral-400">{unit}</span>}
    </div>
  );
}

export function Select<T extends string>({
  value,
  options,
  onChange,
  disabled,
  placeholder,
  className,
  ...rest
}: {
  value: T | undefined;
  options: readonly (T | { value: T; label: string })[];
  onChange: (value: T | undefined) => void;
  disabled?: boolean;
  /** Shown for `undefined`; without it, a value is required. */
  placeholder?: string;
  className?: string;
  "aria-label"?: string;
}) {
  const opts = options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  const known = value === undefined || opts.some((o) => o.value === value);
  return (
    <select
      className={cn(inputCls, "pr-6", className)}
      value={value ?? ""}
      disabled={disabled}
      aria-label={rest["aria-label"]}
      onChange={(e) => onChange((e.target.value || undefined) as T | undefined)}
    >
      {(placeholder !== undefined || value === undefined) && <option value="">{placeholder ?? "—"}</option>}
      {!known && <option value={value}>{value} (undeclared)</option>}
      {opts.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <label className="flex items-center gap-2 text-sm text-neutral-700">
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={label} />
      {label}
    </label>
  );
}

/** Pick several values; `allowCustom` also takes typed values. */
export function Chips({
  values,
  options,
  onChange,
  disabled,
  allowCustom,
  placeholder = "Add…",
}: {
  values: string[];
  options: readonly string[];
  onChange: (values: string[]) => void;
  disabled?: boolean;
  allowCustom?: boolean;
  placeholder?: string;
}) {
  const [typed, setTyped] = useState("");
  const rest = options.filter((o) => !values.includes(o));
  const add = (v: string) => {
    const t = v.trim();
    if (t && !values.includes(t)) onChange([...values, t]);
  };
  return (
    <div className="flex min-h-8 flex-wrap items-center gap-1 rounded-md border border-neutral-200 bg-white px-1.5 py-1">
      {values.map((v) => (
        <span key={v} className="inline-flex items-center gap-0.5 rounded bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-800">
          {v}
          {!disabled && (
            <button type="button" aria-label={`Remove ${v}`} className="text-neutral-400 hover:text-neutral-700" onClick={() => onChange(values.filter((x) => x !== v))}>
              <X className="size-3" />
            </button>
          )}
        </span>
      ))}
      {!disabled &&
        (allowCustom ? (
          <>
            <input
              className="h-6 min-w-16 flex-1 bg-transparent text-xs outline-none"
              placeholder={placeholder}
              value={typed}
              list={`${placeholder}-opts`}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  add(typed);
                  setTyped("");
                }
              }}
              onBlur={() => {
                add(typed);
                setTyped("");
              }}
            />
            <datalist id={`${placeholder}-opts`}>
              {rest.map((o) => (
                <option key={o} value={o} />
              ))}
            </datalist>
          </>
        ) : (
          rest.length > 0 && (
            <select className="h-6 bg-transparent text-xs text-neutral-500 outline-none" value="" onChange={(e) => add(e.target.value)} aria-label={placeholder}>
              <option value="">{placeholder}</option>
              {rest.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          )
        ))}
      {disabled && values.length === 0 && <span className="px-1 text-xs text-neutral-400">none</span>}
    </div>
  );
}

export interface RunNames {
  counters: string[];
  fields: string[];
  styles: string[];
}

/**
 * Label runs as tokens: literal text, a counter, a field, or the page
 * number. Literal spaces matter ("1.2  Title"), so they're shown as typed.
 */
export function RunsEditor({
  runs,
  onChange,
  names,
  disabled,
  allowCounters = true,
  allowPageNumber = false,
  selfFields = [],
}: {
  runs: LabelRun[] | undefined;
  onChange: (runs: LabelRun[]) => void;
  names: RunNames;
  disabled?: boolean;
  allowCounters?: boolean;
  allowPageNumber?: boolean;
  /** `self.*` fields this context offers (block labels, generated entries). */
  selfFields?: string[];
}) {
  const id = useId();
  const list = runs ?? [];
  const set = (i: number, run: LabelRun) => onChange(list.map((r, j) => (j === i ? run : r)));
  const remove = (i: number) => onChange(list.filter((_, j) => j !== i));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const fieldOptions = [...names.fields, ...selfFields.map((f) => `self.${f}`)];

  return (
    <div className="flex flex-col gap-1.5" data-runs-editor="">
      <div className="flex min-h-9 flex-wrap items-center gap-1 rounded-md border border-neutral-200 bg-white p-1.5">
        {list.length === 0 && <span className="px-1 text-xs text-neutral-400">empty</span>}
        {list.map((run, i) => {
          const tone =
            "lit" in run ? "bg-neutral-50 border-neutral-200" : "counter" in run ? "bg-violet-50 border-violet-200" : "field" in run ? "bg-sky-50 border-sky-200" : "bg-emerald-50 border-emerald-200";
          return (
            <span key={i} className={cn("group inline-flex items-center gap-1 rounded border px-1 py-0.5 text-xs", tone)} data-run={Object.keys(run).find((k) => k !== "style")}>
              {"lit" in run && (
                <input
                  className="bg-transparent font-mono whitespace-pre outline-none"
                  style={{ width: `${Math.max(2, run.lit.length + 1)}ch` }}
                  value={run.lit}
                  disabled={disabled}
                  aria-label="Text"
                  onChange={(e) => set(i, { ...run, lit: e.target.value })}
                />
              )}
              {"lit" in run && run.lit !== "" && !run.lit.trim() && (
                <span className="-ml-1 text-[10px] text-neutral-400" title={`${run.lit.length} space${run.lit.length === 1 ? "" : "s"}`}>
                  ␣{run.lit.length > 1 ? `×${run.lit.length}` : ""}
                </span>
              )}
              {"counter" in run && (
                <>
                  <Hash className="size-3 text-violet-500" />
                  <select className="bg-transparent outline-none" value={run.counter} disabled={disabled} aria-label="Counter" onChange={(e) => set(i, { ...run, counter: e.target.value })}>
                    {!names.counters.includes(run.counter) && <option value={run.counter}>{run.counter} (undeclared)</option>}
                    {names.counters.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </>
              )}
              {"field" in run && (
                <>
                  <Variable className="size-3 text-sky-600" />
                  <input
                    className="bg-transparent outline-none"
                    style={{ width: `${Math.max(4, run.field.length + 1)}ch` }}
                    value={run.field}
                    list={`${id}-fields`}
                    disabled={disabled}
                    aria-label="Field"
                    onChange={(e) => set(i, { ...run, field: e.target.value })}
                  />
                </>
              )}
              {"pageNumber" in run && <span className="font-medium text-emerald-700">page #</span>}
              {names.styles.length > 0 && (
                <select
                  className={cn("max-w-20 bg-transparent text-[10px] text-neutral-400 outline-none", !run.style && "w-6")}
                  value={run.style ?? ""}
                  disabled={disabled}
                  title="Run style (relative to the block's)"
                  aria-label="Run style"
                  onChange={(e) => {
                    const { style: _old, ...base } = run;
                    void _old;
                    set(i, (e.target.value ? { ...base, style: e.target.value } : base) as LabelRun);
                  }}
                >
                  <option value="">Aa</option>
                  {run.style && !names.styles.includes(run.style) && <option value={run.style}>{run.style}</option>}
                  {names.styles.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              )}
              {!disabled && (
                <span className="hidden items-center group-focus-within:inline-flex group-hover:inline-flex">
                  <button type="button" className="text-neutral-400 hover:text-neutral-700" aria-label="Move left" onClick={() => move(i, -1)}>
                    <ChevronUp className="size-3 -rotate-90" />
                  </button>
                  <button type="button" className="text-neutral-400 hover:text-neutral-700" aria-label="Move right" onClick={() => move(i, 1)}>
                    <ChevronDown className="size-3 -rotate-90" />
                  </button>
                  <button type="button" className="text-neutral-400 hover:text-red-600" aria-label="Remove run" onClick={() => remove(i)}>
                    <X className="size-3" />
                  </button>
                </span>
              )}
            </span>
          );
        })}
        <datalist id={`${id}-fields`}>
          {fieldOptions.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
      </div>
      {!disabled && (
        <div className="flex flex-wrap gap-1 text-xs">
          <AddRun icon={<Type className="size-3" />} label="Text" onClick={() => onChange([...list, { lit: "" }])} />
          {allowCounters && names.counters.length > 0 && (
            <AddRun icon={<Hash className="size-3" />} label="Counter" onClick={() => onChange([...list, { counter: names.counters[0] }])} />
          )}
          {fieldOptions.length > 0 && <AddRun icon={<Variable className="size-3" />} label="Field" onClick={() => onChange([...list, { field: fieldOptions[0] }])} />}
          {allowPageNumber && <AddRun icon={<Hash className="size-3" />} label="Page number" onClick={() => onChange([...list, { pageNumber: true }])} />}
        </div>
      )}
    </div>
  );
}

function AddRun({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 rounded border border-dashed border-neutral-300 px-1.5 py-0.5 text-neutral-600 hover:bg-neutral-50">
      <Plus className="size-3" />
      {icon}
      {label}
    </button>
  );
}

/** Edit a value as JSON; applies on blur when it parses (and fits `schema`). */
export function JsonInput({
  value,
  onChange,
  disabled,
  schema,
  rows = 6,
  allowUndefined,
}: {
  value: unknown;
  onChange: (value: unknown) => void;
  disabled?: boolean;
  schema?: { safeParse(value: unknown): { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } } };
  rows?: number;
  /** Empty text means "unset". */
  allowUndefined?: boolean;
}) {
  const text = value === undefined ? "" : JSON.stringify(value, null, 2);
  const [draft, setDraft] = useState(text);
  const [error, setError] = useState<string | null>(null);
  const [seen, setSeen] = useState(text);
  if (seen !== text) {
    setSeen(text);
    setDraft(text);
    setError(null);
  }
  const commit = () => {
    if (draft === text) return;
    if (!draft.trim() && allowUndefined) return onChange(undefined);
    try {
      const parsed = JSON.parse(draft);
      if (schema) {
        const r = schema.safeParse(parsed);
        if (!r.success) return setError((r.error?.issues ?? []).map((i) => `${i.path.join(".") || "value"}: ${i.message}`).join("; "));
      }
      setError(null);
      onChange(parsed);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div className="flex flex-col gap-1">
      <textarea
        className={cn(inputCls, "h-auto py-1.5 font-mono text-xs")}
        rows={rows}
        value={draft}
        disabled={disabled}
        aria-invalid={!!error || undefined}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
      />
      {error && <span className="text-xs text-red-600">{error}</span>}
    </div>
  );
}

export function OriginBadge({ origin, parentName }: { origin: Origin; parentName?: string }) {
  if (origin === "inherited")
    return (
      <Badge variant="outline" className="border-neutral-200 bg-neutral-50 font-normal text-neutral-600" title={parentName ? `From ${parentName}` : undefined}>
        Inherited
      </Badge>
    );
  if (origin === "override") return <Badge className="border-blue-200 bg-blue-50 font-normal text-blue-700">Override</Badge>;
  return <Badge className="border-emerald-200 bg-emerald-50 font-normal text-emerald-700">New</Badge>;
}

export interface ListItem {
  key: string;
  title: string;
  subtitle?: string;
  origin?: Origin;
  removed?: boolean;
  issues?: number;
  tags?: ReactNode;
}

/** The list column of a list/detail section. */
export function ItemList({
  title,
  description,
  items,
  selected,
  onSelect,
  onAdd,
  addLabel = "Add",
  onMove,
  disabled,
  searchable,
}: {
  title: string;
  description?: string;
  items: ListItem[];
  selected: string | null;
  onSelect: (key: string) => void;
  onAdd?: () => void;
  addLabel?: string;
  onMove?: (key: string, delta: -1 | 1) => void;
  disabled?: boolean;
  searchable?: boolean;
}) {
  const [query, setQuery] = useState("");
  const shown = query ? items.filter((i) => `${i.key} ${i.title} ${i.subtitle ?? ""}`.toLowerCase().includes(query.toLowerCase())) : items;
  return (
    <div className="flex min-h-0 flex-col border-r" data-item-list={title}>
      <div className="flex flex-col gap-2 border-b p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold">{title}</h2>
          {onAdd && !disabled && (
            <button type="button" className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs font-medium hover:bg-neutral-50" onClick={onAdd}>
              <Plus className="size-3.5" />
              {addLabel}
            </button>
          )}
        </div>
        {description && <p className="text-xs text-neutral-500">{description}</p>}
        {searchable && items.length > 6 && (
          <div className="relative">
            <Search className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-neutral-400" />
            <input className={cn(inputCls, "h-7 pl-7 text-xs")} placeholder="Filter" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        )}
      </div>
      <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3">
        {shown.length === 0 && <li className="px-2 py-4 text-center text-xs text-neutral-400">Nothing here yet</li>}
        {shown.map((item, i) => (
          <li key={item.key}>
            <div
              role="button"
              tabIndex={0}
              data-item={item.key}
              className={cn(
                "group flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-sm transition-colors",
                selected === item.key ? "border-blue-400 bg-blue-50/60 ring-1 ring-blue-400" : "border-neutral-200 hover:bg-neutral-50",
                item.removed && "opacity-60"
              )}
              onClick={() => onSelect(item.key)}
              onKeyDown={(e) => e.key === "Enter" && onSelect(item.key)}
            >
              <div className="min-w-0 flex-1">
                <div className={cn("truncate font-medium", item.removed && "line-through")}>{item.title}</div>
                {item.subtitle && <div className="truncate text-xs text-neutral-500">{item.subtitle}</div>}
              </div>
              {item.tags}
              {item.issues ? <span className="rounded-full bg-red-100 px-1.5 text-[10px] font-semibold text-red-700">{item.issues}</span> : null}
              {item.origin && item.origin !== "own" && <span className={cn("size-1.5 shrink-0 rounded-full", item.origin === "inherited" ? "bg-neutral-300" : "bg-blue-500")} title={item.origin} />}
              {onMove && !disabled && !query && (
                <span className="hidden flex-col group-hover:flex">
                  <button type="button" aria-label="Move up" disabled={i === 0} className="text-neutral-400 hover:text-neutral-800 disabled:opacity-30" onClick={(e) => (e.stopPropagation(), onMove(item.key, -1))}>
                    <ChevronUp className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Move down"
                    disabled={i === shown.length - 1}
                    className="text-neutral-400 hover:text-neutral-800 disabled:opacity-30"
                    onClick={(e) => (e.stopPropagation(), onMove(item.key, 1))}
                  >
                    <ChevronDown className="size-3.5" />
                  </button>
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A titled block of form rows inside a detail pane. */
export function Group({ title, children, actions }: { title?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      {(title || actions) && (
        <div className="flex items-center justify-between">
          {title && <h3 className="text-xs font-semibold tracking-wide text-neutral-500 uppercase">{title}</h3>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="flex h-full items-center justify-center p-8 text-center text-sm text-neutral-400">{children}</div>;
}

/** Sub-tabs inside a detail pane. */
export function SubTabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; dot?: boolean }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="flex gap-1 border-b px-5" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          className={cn("relative -mb-px border-b-2 px-2.5 py-2 text-sm", value === t.id ? "border-blue-600 font-medium text-blue-700" : "border-transparent text-neutral-600 hover:text-neutral-900")}
          onClick={() => onChange(t.id)}
        >
          {t.label}
          {t.dot && <span className="absolute top-1.5 right-0.5 size-1.5 rounded-full bg-blue-500" />}
        </button>
      ))}
    </div>
  );
}
