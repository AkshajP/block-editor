"use client";

import type { Inline } from "@block-editor/doc-model";
import type { NodeKey } from "lexical";
import { useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { useEditorEnv } from "./context";
import { useUpdateDecorator } from "./nodes";
import { fromPlainText, plainText } from "./plain";

const input = "w-full rounded border border-neutral-300 px-2 py-1 text-sm outline-none focus:border-neutral-500";
const chip =
  "mx-0.5 inline-flex cursor-pointer items-center rounded px-1 align-baseline text-[0.85em] leading-tight select-none";

type Ref = Extract<Inline, { type: "ref" }>;
type Abbr = Extract<Inline, { type: "abbr" }>;
type Footnote = Extract<Inline, { type: "footnote" }>;

const DISPLAYS: { value: Ref["display"]; label: string }[] = [
  { value: "full", label: "Full (Figure 2)" },
  { value: "numberOnly", label: "Number (2)" },
  { value: "page", label: "Page" },
];

export function RefEditor({ value, onChange }: { value: Ref; onChange: (ref: Ref) => void }) {
  const { labels } = useEditorEnv();
  return (
    <div className="space-y-2">
      <select className={input} value={value.target} onChange={(e) => onChange({ ...value, target: e.target.value })}>
        {!labels.has(value.target) && <option value={value.target}>{value.target || "Choose a label…"}</option>}
        {[...labels].map(([key, text]) => (
          <option key={key} value={key}>
            {text} — {key}
          </option>
        ))}
      </select>
      <select className={input} value={value.display} onChange={(e) => onChange({ ...value, display: e.target.value as Ref["display"] })}>
        {DISPLAYS.map((d) => (
          <option key={d.value} value={d.value}>
            {d.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function AbbrEditor({ value, onChange }: { value: Abbr; onChange: (abbr: Abbr) => void }) {
  return (
    <div className="space-y-2">
      <input className={input} placeholder="Short form, e.g. CNN" value={value.short} onChange={(e) => onChange({ ...value, short: e.target.value })} />
      <input
        className={input}
        placeholder="Expansion (give it at least once)"
        value={value.expansion ?? ""}
        onChange={(e) => onChange({ ...value, ...(e.target.value ? { expansion: e.target.value } : { expansion: undefined }) })}
      />
    </div>
  );
}

export function FootnoteEditor({ value, onChange }: { value: Footnote; onChange: (fn: Footnote) => void }) {
  return (
    <textarea
      className={input}
      rows={3}
      placeholder="Footnote text"
      value={plainText(value.content)}
      onChange={(e) => onChange({ ...value, content: fromPlainText(e.target.value, value.content) })}
    />
  );
}

/** A ref, abbreviation, or footnote inside text: a chip that opens an editor. */
export function InlineAtom({ nodeKey, atom }: { nodeKey: NodeKey; atom: Inline }) {
  const update = useUpdateDecorator(nodeKey);
  const { labels, readOnly } = useEditorEnv();
  const [open, setOpen] = useState(false);
  if ("text" in atom || atom.type === "break") return <></>;

  let face: React.ReactNode;
  let editor: React.ReactNode;
  if (atom.type === "ref") {
    const resolved = labels.get(atom.target);
    face = (
      <span className={`${chip} ${resolved ? "bg-sky-100 text-sky-800" : "bg-red-100 text-red-700"}`} title={atom.target}>
        {atom.display === "page" ? `p. (${resolved ?? "??"})` : (resolved ?? "??")}
      </span>
    );
    editor = <RefEditor value={atom} onChange={update} />;
  } else if (atom.type === "abbr") {
    face = (
      <abbr className={`${chip} bg-violet-50 text-violet-800 underline decoration-dotted`} title={atom.expansion ?? "no expansion here"}>
        {atom.short || "abbr"}
      </abbr>
    );
    editor = <AbbrEditor value={atom} onChange={update} />;
  } else {
    face = (
      <sup className={`${chip} bg-amber-100 text-amber-800`} title={plainText(atom.content)}>
        note
      </sup>
    );
    editor = <FootnoteEditor value={atom} onChange={update} />;
  }

  if (readOnly) return <span data-inline-atom={atom.type}>{face}</span>;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <span data-inline-atom={atom.type} role="button" tabIndex={-1}>
          {face}
        </span>
      </PopoverTrigger>
      <PopoverContent className="w-72" onOpenAutoFocus={(e) => e.preventDefault()}>
        {editor}
      </PopoverContent>
    </Popover>
  );
}
