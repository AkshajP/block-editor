"use client";

import type { Block } from "@block-editor/doc-model";
import type { ReactNode } from "react";

import { useBlockDiagnostics, useEditorEnv } from "./context";

/** Shared pieces of the block cards (figure, table, equation, …). */

export const input =
  "w-full rounded border border-neutral-300 bg-white px-2 py-1 text-sm outline-none focus:border-neutral-500 disabled:bg-neutral-50";

export type AttrsOf<T extends Block["type"]> = Extract<Block, { type: T }>["attrs"];

export interface CardProps<T extends Block["type"]> {
  block: Extract<Block, { type: T }>;
  update: (block: Block) => void;
  readOnly: boolean;
}

/** The template's skeleton entry for a locked block, if this is one. */
export function useSkeletonEntry(block: Block) {
  const { spec } = useEditorEnv();
  const slot = (block.attrs as { slot?: unknown }).slot;
  return typeof slot === "string" ? spec.skeleton?.find((e) => e.slot === slot) : undefined;
}

/** A caption the template fixes can't be edited. */
export function useTitleLocked(block: Block): boolean {
  return useSkeletonEntry(block)?.title !== undefined;
}

export function Card({ block, title, children }: { block: Block; title: string; children?: ReactNode }) {
  const diagnostics = useBlockDiagnostics(block.id);
  const locked = useSkeletonEntry(block);
  return (
    <div
      className="rounded-md border border-neutral-200 bg-neutral-50 p-3 text-sm"
      contentEditable={false}
      data-block-card={block.type}
      data-block-id={block.id}
      {...(locked ? { "data-card-locked": "" } : {})}
    >
      <div className="mb-2 text-xs font-medium uppercase tracking-wide text-neutral-500">
        {title}
        {locked && (
          <span className="ml-2 normal-case tracking-normal" title="Provisioned by the template; it can't be removed">
            🔒 Required by the template
          </span>
        )}
      </div>
      {children}
      {diagnostics.length > 0 && (
        <ul className="mt-2 space-y-1" data-diagnostics="">
          {diagnostics.map((d, i) => (
            <li key={i} className={d.severity === "error" ? "text-red-600" : "text-amber-600"}>
              {d.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="mb-2 flex items-center gap-2">
      <span className="w-24 shrink-0 text-xs text-neutral-500">{label}</span>
      {children}
    </label>
  );
}

/** Number / label key controls shared by numbered blocks. */
export function Numbering({
  attrs,
  set,
  disabled,
}: {
  attrs: { numbered: boolean; labelKey?: string };
  set: (a: object) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center gap-4">
      <label className="flex items-center gap-1 text-xs text-neutral-600">
        <input type="checkbox" checked={attrs.numbered} disabled={disabled} onChange={(e) => set({ numbered: e.target.checked })} />
        Numbered
      </label>
      <label className="flex flex-1 items-center gap-2 whitespace-nowrap text-xs text-neutral-500">
        Label
        <input
          className={input}
          placeholder="e.g. fig:architecture"
          value={attrs.labelKey ?? ""}
          disabled={disabled}
          onChange={(e) => set({ labelKey: e.target.value || undefined })}
        />
      </label>
    </div>
  );
}
