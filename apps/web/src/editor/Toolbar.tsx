"use client";

import type { Inline } from "@block-editor/doc-model";
import type { ElementMeta } from "@block-editor/lexical-adapter";
import { INLINE_DECORATORS } from "@block-editor/lexical-adapter";
import type { TemplateSpec } from "@block-editor/template";
import { $isLinkNode, TOGGLE_LINK_COMMAND } from "@lexical/link";
import { INSERT_ORDERED_LIST_COMMAND, INSERT_UNORDERED_LIST_COMMAND, REMOVE_LIST_COMMAND } from "@lexical/list";
import { $createHeadingNode, $isHeadingNode, type HeadingTagType } from "@lexical/rich-text";
import {
  $createParagraphNode,
  $getSelection,
  $getState,
  $isElementNode,
  $isRangeSelection,
  $parseSerializedNode,
  $setState,
  CAN_REDO_COMMAND,
  CAN_UNDO_COMMAND,
  COMMAND_PRIORITY_LOW,
  type ElementNode,
  FORMAT_TEXT_COMMAND,
  type LexicalEditor,
  REDO_COMMAND,
  UNDO_COMMAND,
} from "lexical";
import { useEffect, useMemo, useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { $blockKind, $insertPaletteBlock, $selectedEntry, $selectedTopNode, editorPalette, MARK_FORMATS, markAllowed,type MarkName } from "./blocks";
import { AbbrEditor, FootnoteEditor, RefEditor } from "./InlineAtoms";
import { metaState } from "./state";

interface ToolbarState {
  kind: { type: string; variant?: string } | null;
  level: number | null;
  meta: ElementMeta | null;
  formats: Set<MarkName>;
  allowed: Set<MarkName>;
  canUndo: boolean;
  canRedo: boolean;
}

const MARK_BUTTONS: { mark: MarkName; label: string; title: string; className?: string }[] = [
  { mark: "bold", label: "B", title: "Bold", className: "font-bold" },
  { mark: "italic", label: "I", title: "Italic", className: "italic" },
  { mark: "underline", label: "U", title: "Underline", className: "underline" },
  { mark: "strike", label: "S", title: "Strikethrough", className: "line-through" },
  { mark: "code", label: "</>", title: "Code", className: "font-mono text-xs" },
  { mark: "sup", label: "x²", title: "Superscript" },
  { mark: "sub", label: "x₂", title: "Subscript" },
];

const ALL_MARKS: MarkName[] = ["bold", "italic", "underline", "strike", "code", "sup", "sub", "link"];

const btn =
  "inline-flex h-7 min-w-7 items-center justify-center rounded px-1.5 text-sm text-neutral-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-35 data-[on=true]:bg-neutral-200";

function useToolbarState(editor: LexicalEditor | null, spec: TemplateSpec): ToolbarState {
  const palette = useMemo(() => editorPalette(spec), [spec]);
  const [state, setState] = useState<ToolbarState>({
    kind: null,
    level: null,
    meta: null,
    formats: new Set(),
    allowed: new Set(ALL_MARKS),
    canUndo: false,
    canRedo: false,
  });
  useEffect(() => {
    if (!editor) return;
    const read = () =>
      editor.getEditorState().read(() => {
        const selection = $getSelection();
        const top = $selectedTopNode();
        const entry = $selectedEntry(palette);
        const formats = new Set<MarkName>();
        if ($isRangeSelection(selection)) {
          for (const [mark, format] of Object.entries(MARK_FORMATS)) if (selection.hasFormat(format)) formats.add(mark as MarkName);
          if (selection.getNodes().some((n) => $isLinkNode(n) || $isLinkNode(n.getParent()))) formats.add("link");
        }
        // Computed here: a state updater would run after the read ends.
        const next = {
          kind: top ? $blockKind(top) : null,
          level: top && $isHeadingNode(top) ? Number(top.getTag().slice(1)) : null,
          meta: top && $isElementNode(top) ? $getState(top, metaState) : null,
          formats,
          allowed: new Set(ALL_MARKS.filter((m) => markAllowed(entry, m))),
        };
        setState((s) => ({ ...s, ...next }));
      });
    read();
    return editor.registerUpdateListener(read);
  }, [editor, palette]);
  useEffect(() => {
    if (!editor) return;
    const unUndo = editor.registerCommand(CAN_UNDO_COMMAND, (canUndo) => (setState((s) => ({ ...s, canUndo })), false), COMMAND_PRIORITY_LOW);
    const unRedo = editor.registerCommand(CAN_REDO_COMMAND, (canRedo) => (setState((s) => ({ ...s, canRedo })), false), COMMAND_PRIORITY_LOW);
    return () => {
      unUndo();
      unRedo();
    };
  }, [editor]);
  return state;
}

/** Turn the selection's block into a paragraph or a heading of a palette
 * entry, keeping its id. */
function $convertTop(to: { base: "paragraph" | "section"; variant?: string }, level = 1) {
  const top = $selectedTopNode();
  if (!top || !$isElementNode(top)) return;
  const meta = $getState(top, metaState);
  const attrs: Record<string, unknown> = to.base === "section" ? { numbered: true } : {};
  if (meta && to.base === "section" && $isHeadingNode(top)) Object.assign(attrs, meta.attrs);
  if (to.variant) attrs.variant = to.variant;
  else delete attrs.variant;
  const next: ElementNode = to.base === "section" ? $createHeadingNode(`h${Math.min(level, 6)}` as HeadingTagType) : $createParagraphNode();
  if (meta) $setState(next, metaState, { id: meta.id, attrs });
  top.replace(next, true);
  next.selectEnd();
}

function $setMeta(patch: Record<string, unknown>) {
  const top = $selectedTopNode();
  if (!top || !$isElementNode(top)) return;
  const meta = $getState(top, metaState);
  if (!meta) return;
  const attrs = { ...meta.attrs, ...patch };
  for (const [k, v] of Object.entries(attrs)) if (v === undefined) delete attrs[k];
  $setState(top, metaState, { ...meta, attrs });
}

function insertAtom(editor: LexicalEditor, atom: Inline) {
  if ("text" in atom || atom.type === "break") return;
  editor.update(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) return;
    selection.insertNodes([$parseSerializedNode({ type: INLINE_DECORATORS[atom.type], version: 1, $: { inline: atom } } as never)]);
  });
}

function AtomButton<T extends Inline>({
  label,
  title,
  initial,
  disabled,
  render,
  onInsert,
}: {
  label: string;
  title: string;
  initial: () => T;
  disabled: boolean;
  render: (value: T, set: (v: T) => void) => React.ReactNode;
  onInsert: (value: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<T>(initial);
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setValue(initial());
      }}
    >
      <PopoverTrigger asChild>
        <button type="button" className={btn} title={title} disabled={disabled}>
          {label}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 space-y-2">
        {render(value, setValue)}
        <button
          type="button"
          className="w-full rounded bg-neutral-900 px-2 py-1 text-sm text-white"
          onClick={() => {
            onInsert(value);
            setOpen(false);
          }}
        >
          Insert
        </button>
      </PopoverContent>
    </Popover>
  );
}

export function Toolbar({ editor, spec, readOnly }: { editor: LexicalEditor | null; spec: TemplateSpec; readOnly: boolean }) {
  const state = useToolbarState(editor, spec);
  const palette = useMemo(() => editorPalette(spec), [spec]);
  const textEntries = palette.filter((p) => p.entry.base === "paragraph" || p.entry.base === "section");
  const hasList = palette.some((p) => p.entry.base === "list");
  const disabled = readOnly || !editor;
  const inText = state.kind !== null && ["paragraph", "section", "quote", "list"].includes(state.kind.type);

  const currentKey =
    state.kind && (state.kind.type === "paragraph" || state.kind.type === "section")
      ? textEntries.find((p) => p.entry.base === state.kind!.type && p.entry.variant === state.kind!.variant)?.key ?? ""
      : "";

  const update = (fn: () => void) => editor?.update(fn);

  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b bg-white px-3 py-1.5" data-toolbar="">
      <button type="button" className={btn} title="Undo" disabled={disabled || !state.canUndo} onClick={() => editor?.dispatchCommand(UNDO_COMMAND, undefined)}>
        ↶
      </button>
      <button type="button" className={btn} title="Redo" disabled={disabled || !state.canRedo} onClick={() => editor?.dispatchCommand(REDO_COMMAND, undefined)}>
        ↷
      </button>
      <span className="mx-1 h-5 w-px bg-neutral-200" />

      <select
        className="h-7 rounded border border-neutral-200 bg-white px-1 text-sm disabled:opacity-40"
        aria-label="Block type"
        value={currentKey}
        disabled={disabled || !(state.kind?.type === "paragraph" || state.kind?.type === "section")}
        onChange={(e) => {
          const item = textEntries.find((p) => p.key === e.target.value);
          if (item) update(() => $convertTop({ base: item.entry.base as "paragraph" | "section", variant: item.entry.variant }, state.level ?? 1));
        }}
      >
        {currentKey === "" && <option value="">—</option>}
        {textEntries.map((p) => (
          <option key={p.key} value={p.key}>
            {p.entry.label}
          </option>
        ))}
      </select>
      {state.kind?.type === "section" && (
        <span className="ml-1 inline-flex" aria-label="Heading level">
          {[1, 2, 3, 4].map((n) => (
            <button
              key={n}
              type="button"
              className={btn}
              data-on={state.level === n}
              disabled={disabled}
              title={`Level ${n}`}
              onClick={() => update(() => $convertTop({ base: "section", variant: state.kind?.variant }, n))}
            >
              H{n}
            </button>
          ))}
        </span>
      )}
      <span className="mx-1 h-5 w-px bg-neutral-200" />

      {MARK_BUTTONS.map(({ mark, label, title, className }) => (
        <button
          key={mark}
          type="button"
          className={`${btn} ${className ?? ""}`}
          title={state.allowed.has(mark) ? title : `${title} isn't allowed here by the template`}
          data-on={state.formats.has(mark)}
          data-mark={mark}
          disabled={disabled || !inText || !state.allowed.has(mark)}
          onClick={() => editor?.dispatchCommand(FORMAT_TEXT_COMMAND, MARK_FORMATS[mark as Exclude<MarkName, "link">])}
        >
          {label}
        </button>
      ))}
      <button
        type="button"
        className={btn}
        title={state.allowed.has("link") ? "Link" : "Links aren't allowed here by the template"}
        data-on={state.formats.has("link")}
        data-mark="link"
        disabled={disabled || !inText || !state.allowed.has("link")}
        onClick={() => {
          if (state.formats.has("link")) editor?.dispatchCommand(TOGGLE_LINK_COMMAND, null);
          else {
            const url = window.prompt("Link to");
            if (url) editor?.dispatchCommand(TOGGLE_LINK_COMMAND, url);
          }
        }}
      >
        🔗
      </button>
      <span className="mx-1 h-5 w-px bg-neutral-200" />

      {hasList && (
        <>
          <button
            type="button"
            className={btn}
            title="Bulleted list"
            disabled={disabled || !inText}
            onClick={() => editor?.dispatchCommand(state.kind?.type === "list" ? REMOVE_LIST_COMMAND : INSERT_UNORDERED_LIST_COMMAND, undefined)}
          >
            •≡
          </button>
          <button
            type="button"
            className={btn}
            title="Numbered list"
            disabled={disabled || !inText}
            onClick={() => editor?.dispatchCommand(state.kind?.type === "list" ? REMOVE_LIST_COMMAND : INSERT_ORDERED_LIST_COMMAND, undefined)}
          >
            1≡
          </button>
        </>
      )}

      <AtomButton
        label="Ref"
        title="Cross-reference"
        disabled={disabled || !inText}
        initial={() => ({ type: "ref", target: "", display: "full" }) as Extract<Inline, { type: "ref" }>}
        render={(v, set) => <RefEditor value={v} onChange={set} />}
        onInsert={(v) => editor && v.target && insertAtom(editor, v)}
      />
      <AtomButton
        label="Abbr"
        title="Abbreviation"
        disabled={disabled || !inText}
        initial={() => {
          const selected = editor?.getEditorState().read(() => $getSelection()?.getTextContent() ?? "") ?? "";
          return { type: "abbr", short: selected.trim() } as Extract<Inline, { type: "abbr" }>;
        }}
        render={(v, set) => <AbbrEditor value={v} onChange={set} />}
        onInsert={(v) => editor && v.short && insertAtom(editor, v)}
      />
      <AtomButton
        label="Note"
        title="Footnote"
        disabled={disabled || !inText}
        initial={() => ({ type: "footnote", content: [] }) as Extract<Inline, { type: "footnote" }>}
        render={(v, set) => <FootnoteEditor value={v} onChange={set} />}
        onInsert={(v) => editor && v.content.length && insertAtom(editor, v)}
      />
      <span className="mx-1 h-5 w-px bg-neutral-200" />

      <select
        className="h-7 rounded border border-neutral-200 bg-white px-1 text-sm disabled:opacity-40"
        aria-label="Insert block"
        value=""
        disabled={disabled}
        onChange={(e) => {
          const key = e.target.value;
          if (key) update(() => $insertPaletteBlock(spec, key));
        }}
      >
        <option value="">+ Insert…</option>
        {palette.map((p) => (
          <option key={p.key} value={p.key}>
            {p.entry.label}
          </option>
        ))}
      </select>

      {state.kind?.type === "section" && state.meta && (
        <span className="ml-auto flex items-center gap-2 text-xs text-neutral-600" data-section-settings="">
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={state.meta.attrs.numbered !== false}
              disabled={disabled}
              onChange={(e) => update(() => $setMeta({ numbered: e.target.checked }))}
            />
            Numbered
          </label>
          <input
            className="h-7 w-32 rounded border border-neutral-200 px-1"
            placeholder="label, e.g. sec:intro"
            value={String(state.meta.attrs.labelKey ?? "")}
            disabled={disabled}
            onChange={(e) => update(() => $setMeta({ labelKey: e.target.value || undefined }))}
          />
        </span>
      )}
    </div>
  );
}
