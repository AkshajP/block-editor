"use client";

import type { ResolvedBlock, ResolvedInline, ResolveResult } from "@block-editor/resolver";
import { useState } from "react";

/** A resolved title as text: refs read as they print ("Section 2"). */
function titleText(inlines: ResolvedInline[] | undefined): string {
  return (inlines ?? [])
    .map((i) => (i.type === "ref" ? (i.resolvedLabel ?? "") : i.type === "abbr" ? (i.short ?? "") : i.type === "footnote" ? "" : (i.text ?? "")))
    .join("");
}

export interface OutlineItem {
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

/** Each region's section tree, by region id. */
export function outlineSections(result: ResolveResult | null): Map<string, OutlineItem[]> {
  return new Map((result?.regions ?? []).map((r) => [r.id, sections(r.blocks)]));
}

/** Section ids in document order (depth first). */
export function flattenOutline(items: OutlineItem[]): string[] {
  return items.flatMap((i) => [i.id, ...flattenOutline(i.children)]);
}

function Item({ item, active, onSelect }: { item: OutlineItem; active: string | null; onSelect: (id: string) => void }) {
  const [open, setOpen] = useState(true);
  const current = item.id === active;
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
        <button
          type="button"
          className={`truncate text-left hover:text-neutral-950 ${current ? "font-semibold text-neutral-950" : ""}`}
          title={item.text}
          aria-current={current ? "location" : undefined}
          onClick={() => onSelect(item.id)}
        >
          {item.text}
        </button>
      </div>
      {open && item.children.length > 0 && (
        <ul className="ml-3">
          {item.children.map((c) => (
            <Item key={c.id} item={c} active={active} onSelect={onSelect} />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * The document's regions in template order with their section trees
 * (numbers as the template prints them). Regions set entirely by the
 * template have nothing to edit, so they're listed but disabled.
 */
export function Outline({
  regions,
  sections,
  active,
  onSelectRegion,
  onSelectSection,
}: {
  regions: { id: string; label: string; editable: boolean }[];
  sections: Map<string, OutlineItem[]>;
  /** The region and section in view in the editor. */
  active: { region: string | null; section: string | null };
  onSelectRegion: (id: string) => void;
  onSelectSection: (id: string) => void;
}) {
  return (
    <nav aria-label="Outline" className="text-sm text-neutral-700">
      {regions.map((r) => {
        const items = sections.get(r.id) ?? [];
        const current = r.editable && r.id === active.region;
        return (
          <div key={r.id} className="mb-3">
            <button
              type="button"
              className={`mb-1 block text-left text-xs uppercase tracking-wide disabled:cursor-default ${
                !r.editable ? "text-neutral-300" : current ? "font-semibold text-neutral-700" : "text-neutral-400 hover:text-neutral-700"
              }`}
              disabled={!r.editable}
              title={r.editable ? undefined : "Set by the template"}
              data-outline-region={r.id}
              onClick={() => onSelectRegion(r.id)}
            >
              {r.label}
            </button>
            {r.editable && items.length > 0 && (
              <ul className="space-y-1">
                {items.map((item) => (
                  <Item key={item.id} item={item} active={active.section} onSelect={onSelectSection} />
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}
