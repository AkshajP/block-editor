"use client";

import type { ResolvedBlock, ResolvedInline, ResolveResult } from "@block-editor/resolver";
import { useState } from "react";

/** A resolved title as text: refs read as they print ("Section 2"). */
function titleText(inlines: ResolvedInline[] | undefined): string {
  return (inlines ?? [])
    .map((i) => (i.type === "ref" ? (i.resolvedLabel ?? "") : i.type === "abbr" ? (i.short ?? "") : i.type === "footnote" ? "" : (i.text ?? "")))
    .join("");
}

interface OutlineItem {
  id: string;
  text: string;
  children: OutlineItem[];
}

function sections(blocks: ResolvedBlock[]): OutlineItem[] {
  return blocks
    .filter((b) => b.type === "section")
    .map((b) => {
      const title = titleText(b.text);
      const number = b.label && !b.label.includesTitle ? b.label.text.trim() : "";
      return { id: b.id, text: `${number ? `${number} ` : ""}${title || "Untitled"}`, children: sections(b.children ?? []) };
    });
}

function Item({ item, onSelect }: { item: OutlineItem; onSelect: (id: string) => void }) {
  const [open, setOpen] = useState(true);
  return (
    <li>
      <div className="flex items-start gap-1">
        {item.children.length ? (
          <button type="button" className="w-4 shrink-0 text-neutral-400" aria-label={open ? "Collapse" : "Expand"} onClick={() => setOpen(!open)}>
            {open ? "▾" : "▸"}
          </button>
        ) : (
          <span className="w-4 shrink-0" />
        )}
        <button type="button" className="truncate text-left hover:text-neutral-950" title={item.text} onClick={() => onSelect(item.id)}>
          {item.text}
        </button>
      </div>
      {open && item.children.length > 0 && (
        <ul className="ml-3">
          {item.children.map((c) => (
            <Item key={c.id} item={c} onSelect={onSelect} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** The resolved section tree (numbers as the template prints them). */
export function Outline({ result, onSelect }: { result: ResolveResult | null; onSelect: (id: string) => void }) {
  const regions = (result?.regions ?? []).map((r) => ({ id: r.id, label: r.label, items: sections(r.blocks) })).filter((r) => r.items.length);
  return (
    <nav aria-label="Outline" className="text-sm text-neutral-700">
      <div className="mb-2 font-semibold text-neutral-900">Outline</div>
      {regions.length === 0 && <div className="text-neutral-400">No headings yet</div>}
      {regions.map((r) => (
        <div key={r.id} className="mb-3">
          <div className="mb-1 text-xs uppercase tracking-wide text-neutral-400">{r.label}</div>
          <ul className="space-y-1" data-outline-region={r.id}>
            {r.items.map((item) => (
              <Item key={item.id} item={item} onSelect={onSelect} />
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
