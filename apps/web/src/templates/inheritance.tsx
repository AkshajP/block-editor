"use client";

import { ChevronDown, RotateCcw, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

import { OriginBadge } from "./controls";
import { type Issue, type Origin, originOf, sameJson } from "./model";

/** A compact, one-line rendering of a spec value. */
export function summarize(value: unknown): string {
  if (value === undefined) return "—";
  if (value === null) return "none";
  if (typeof value === "string") return `“${value}”`;
  if (typeof value !== "object") return String(value);
  if (Array.isArray(value)) {
    if (value.every((v) => v && typeof v === "object" && ("lit" in v || "counter" in v || "field" in v || "pageNumber" in v)))
      return value.map((r) => ("lit" in r ? r.lit : "counter" in r ? `#${r.counter}` : "field" in r ? `{${r.field}}` : "p.N")).join("") || "(empty)";
    return value.map(summarize).join(", ");
  }
  const entries = Object.entries(value as Record<string, unknown>);
  const text = entries.map(([k, v]) => `${k}: ${typeof v === "object" && v !== null ? summarize(v) : String(v)}`).join(", ");
  return text.length > 80 ? `${text.slice(0, 77)}…` : text || "{}";
}

/**
 * Per-property inheritance for one item (a region, a style, a block rule):
 * where each setting comes from, the parent's value, and the effective one.
 */
export function OverridesTable({
  parent,
  effective,
  labels = {},
  onReset,
  readOnly,
}: {
  parent: Record<string, unknown> | null | undefined;
  effective: Record<string, unknown>;
  labels?: Record<string, string>;
  /** Restore one setting to the parent's value. */
  onReset?: (key: string) => void;
  readOnly?: boolean;
}) {
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(false);
  if (!parent) return null;
  const keys = [...new Set([...Object.keys(parent), ...Object.keys(effective)])];
  const rows = keys
    .map((k) => {
      const p = parent[k];
      const e = effective[k];
      const source: Origin = p === undefined ? "own" : sameJson(p, e) ? "inherited" : "override";
      return { k, p, e, source };
    })
    .filter((r) => all || r.source !== "inherited");

  return (
    <section className="rounded-lg border" data-overrides="">
      <div className="flex items-center gap-2 px-3 py-2">
        <button type="button" className="flex items-center gap-1.5 text-sm font-medium" onClick={() => setOpen(!open)}>
          <ChevronDown className={cn("size-4 transition-transform", !open && "-rotate-90")} />
          Inheritance &amp; Overrides
        </button>
        <label className="ml-auto flex items-center gap-2 text-xs text-neutral-600">
          <Switch checked={all} onCheckedChange={setAll} aria-label="Show inherited settings" />
          Show inherited settings
        </label>
      </div>
      {open && (
        <table className="w-full border-t text-xs">
          <thead className="bg-neutral-50 text-left text-neutral-600">
            <tr>
              <th className="px-3 py-1.5 font-medium">Setting</th>
              <th className="px-3 py-1.5 font-medium">Source</th>
              <th className="px-3 py-1.5 font-medium">Parent value</th>
              <th className="px-3 py-1.5 font-medium">Effective value</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-3 text-center text-neutral-400">
                  Everything matches the parent.
                </td>
              </tr>
            )}
            {rows.map(({ k, p, e, source }) => (
              <tr key={k} className="border-t align-top">
                <td className="px-3 py-1.5 font-medium">{labels[k] ?? k}</td>
                <td className="px-3 py-1.5">
                  <OriginBadge origin={source} />
                </td>
                <td className="px-3 py-1.5 text-neutral-500">{summarize(p)}</td>
                <td className="px-3 py-1.5">{summarize(e)}</td>
                <td className="px-1 py-1">
                  {source === "override" && onReset && !readOnly && (
                    <button type="button" className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700" title="Use the parent's value" onClick={() => onReset(k)}>
                      <RotateCcw className="size-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** The header of a record item's detail pane: its key, where it comes
 * from, and what can be done about that. */
export function ItemHeader({
  title,
  subtitle,
  ownValue,
  parentValue,
  readOnly,
  onReset,
  onDelete,
  deleteLabel = "Delete",
  extra,
  issues,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  ownValue: unknown;
  parentValue: unknown;
  readOnly: boolean;
  /** Drop this version's override, back to the parent's. */
  onReset?: () => void;
  onDelete?: () => void;
  deleteLabel?: string;
  extra?: ReactNode;
  issues?: Issue[];
}) {
  const origin = originOf(ownValue, parentValue);
  const hasParent = parentValue !== undefined;
  return (
    <div className="flex flex-col gap-2 border-b px-5 py-4">
      <div className="flex items-center gap-2">
        <h2 className="truncate text-base font-semibold">{title}</h2>
        {(hasParent || ownValue !== undefined) && <OriginBadge origin={origin} />}
        {extra}
        <span className="ml-auto flex items-center gap-1">
          {!readOnly && onReset && origin === "override" && (
            <button type="button" className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs hover:bg-neutral-50" onClick={onReset}>
              <RotateCcw className="size-3.5" />
              Reset to inherited
            </button>
          )}
          {!readOnly && onDelete && (
            <button type="button" className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs text-red-700 hover:bg-red-50" onClick={onDelete}>
              <Trash2 className="size-3.5" />
              {deleteLabel}
            </button>
          )}
        </span>
      </div>
      {subtitle && <div className="text-xs text-neutral-500">{subtitle}</div>}
      {issues && issues.length > 0 && (
        <ul className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          {issues.map((i, n) => (
            <li key={n}>{i.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
