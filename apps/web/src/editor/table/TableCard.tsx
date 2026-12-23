"use client";

import type { TableBlock } from "@block-editor/doc-model";
import type { ResolvedBlock } from "@block-editor/resolver";
import { useMemo } from "react";

import { editorPalette } from "../blocks";
import { type AttrsOf, Card, type CardProps, Numbering, useTitleLocked } from "../cards";
import { useEditorEnv } from "../context";
import { fromPlainText, plainText } from "../plain";
import { setWidths, widthPercents } from "./ops";
import { TableGrid } from "./TableGrid";

const field =
  "w-full rounded border border-transparent bg-transparent px-1 py-0.5 outline-none hover:border-neutral-200 focus:border-neutral-400 focus:bg-white disabled:hover:border-transparent";
const select = "rounded border border-neutral-300 bg-white px-1.5 py-0.5 text-xs text-neutral-700 disabled:opacity-60";

/** The resolved block with this id, from the latest resolve. */
function useResolvedBlock(id: string): ResolvedBlock | undefined {
  const { result } = useEditorEnv();
  return useMemo(() => {
    const find = (blocks: ResolvedBlock[]): ResolvedBlock | undefined => {
      for (const b of blocks) {
        if (b.id === id) return b;
        const inner = b.children && find(b.children);
        if (inner) return inner;
      }
    };
    for (const region of result?.regions ?? []) {
      const found = find(region.blocks);
      if (found) return found;
    }
  }, [result, id]);
}

/** The template's label without the caption text: "Table 2.1". */
function labelPrefix(resolved: ResolvedBlock | undefined, title: string): string | undefined {
  const label = resolved?.label;
  if (!label) return undefined;
  let text = label.text;
  if (label.includesTitle && title && text.endsWith(title)) text = text.slice(0, -title.length);
  return text.replace(/[\s:.\-–—]+$/, "").trim() || undefined;
}

export function TableCard({ block, update, readOnly }: CardProps<"table">) {
  const titleLocked = useTitleLocked(block);
  const { spec } = useEditorEnv();
  const resolved = useResolvedBlock(block.id);
  const commit = (next: TableBlock) => {
    if (next !== block) update(next);
  };
  const set = (patch: Partial<AttrsOf<"table">>) => commit({ ...block, attrs: { ...block.attrs, ...patch } });
  const variants = useMemo(() => editorPalette(spec).filter((p) => p.entry.base === "table"), [spec]);
  const variantKey = variants.find((p) => (p.entry.variant ?? undefined) === (block.attrs.variant ?? undefined))?.key;
  const title = plainText(block.attrs.title);
  const prefix = labelPrefix(resolved, title);
  const hasWidths = !!widthPercents(block);

  return (
    <Card block={block} title="Table">
      <div className="mb-1 flex items-baseline gap-2" data-table-caption="">
        {prefix && <span className="shrink-0 text-xs font-semibold text-neutral-500">{prefix}</span>}
        <input
          className={`${field} text-sm font-medium text-neutral-800`}
          aria-label="Caption"
          placeholder={titleLocked ? "" : "Caption"}
          value={title}
          disabled={readOnly || titleLocked}
          onChange={(e) => set({ title: fromPlainText(e.target.value, block.attrs.title) })}
        />
      </div>
      <TableGrid table={block} commit={commit} readOnly={readOnly} />
      {(variants.length > 1 || (hasWidths && !readOnly)) && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-neutral-600" data-table-options="">
          {variants.length > 1 && (
            <select
              className={select}
              aria-label="Table style"
              value={variantKey ?? ""}
              disabled={readOnly}
              onChange={(e) => {
                const entry = variants.find((p) => p.key === e.target.value)?.entry;
                if (entry) set({ variant: entry.variant });
              }}
            >
              {!variantKey && <option value="">{block.attrs.variant ?? "Table"}</option>}
              {variants.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.entry.label}
                </option>
              ))}
            </select>
          )}
          {hasWidths && !readOnly && (
            <button
              type="button"
              className="rounded px-1.5 py-0.5 hover:bg-neutral-200"
              onClick={() => commit(setWidths(block, undefined))}
            >
              Equal column widths
            </button>
          )}
        </div>
      )}
      <Numbering attrs={block.attrs} set={set} disabled={readOnly} />
    </Card>
  );
}
