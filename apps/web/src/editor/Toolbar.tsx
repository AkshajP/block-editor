"use client";

import type { Inline } from "@block-editor/doc-model";
import type { ElementMeta } from "@block-editor/lexical-adapter";
import { INLINE_DECORATORS } from "@block-editor/lexical-adapter";
import type { PaletteItem, TemplateSpec } from "@block-editor/template";
import { $isLinkNode, TOGGLE_LINK_COMMAND } from "@lexical/link";
import { INSERT_ORDERED_LIST_COMMAND, INSERT_UNORDERED_LIST_COMMAND, REMOVE_LIST_COMMAND } from "@lexical/list";
import { $isHeadingNode } from "@lexical/rich-text";
import {
  $getSelection,
  $getState,
  $isElementNode,
  $isParagraphNode,
  $isRangeSelection,
  $parseSerializedNode,
  $setState,
  CAN_REDO_COMMAND,
  CAN_UNDO_COMMAND,
  COMMAND_PRIORITY_LOW,
  FORMAT_TEXT_COMMAND,
  type LexicalEditor,
  REDO_COMMAND,
  UNDO_COMMAND,
} from "lexical";
import { Link2, Plus, Redo2, Undo2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import {
  $blockKind,
  $canInsert,
  $canRetype,
  $convertNode,
  $entryForNode,
  $insertPaletteBlock,
  $levelsKeepingType,
  $selectedEntry,
  $selectedTopNode,
  $setHeadingLevel,
  editorPalette,
  type EditorPlace,
  MARK_FORMATS,
  markAllowed,
  type MarkName,
  textPalette,
} from "./blocks";
import { BLOCK_ICONS } from "./icons";
import { AbbrEditor, FootnoteEditor, RefEditor } from "./InlineAtoms";
import { metaState } from "./state";
import { TableSizePicker } from "./table/TableSizePicker";

interface ToolbarState {
  kind: { type: string; variant?: string } | null;
  level: number | null;
  meta: ElementMeta | null;
  /** The text entry (paragraph or section) the selection's block is. */
  currentKey: string;
  /** Text entries the selection's block can become here. */
  retypes: Set<string>;
  /** Heading levels the selection's heading can move to and keep its type. */
  levels: Set<number>;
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

function useToolbarState(editor: LexicalEditor | null, place: EditorPlace): ToolbarState {
  const [state, setState] = useState<ToolbarState>({
    kind: null,
    level: null,
    meta: null,
    currentKey: "",
    retypes: new Set(),
    levels: new Set(),
    formats: new Set(),
    allowed: new Set(ALL_MARKS),
    canUndo: false,
    canRedo: false,
  });
  useEffect(() => {
    if (!editor) return;
    const textEntries = textPalette(editorPalette(place.spec));
    const read = () =>
      editor.getEditorState().read(() => {
        const selection = $getSelection();
        const top = $selectedTopNode();
        const entry = $selectedEntry(place);
        const formats = new Set<MarkName>();
        if ($isRangeSelection(selection)) {
          for (const [mark, format] of Object.entries(MARK_FORMATS)) if (selection.hasFormat(format)) formats.add(mark as MarkName);
          if (selection.getNodes().some((n) => $isLinkNode(n) || $isLinkNode(n.getParent()))) formats.add("link");
        }
        const isText = !!top && ($isParagraphNode(top) || $isHeadingNode(top));
        // Computed here: a state updater would run after the read ends.
        const next = {
          kind: top ? $blockKind(place, top) : null,
          level: top && $isHeadingNode(top) ? Number(top.getTag().slice(1)) : null,
          meta: top && $isElementNode(top) ? $getState(top, metaState) : null,
          currentKey: isText ? ($entryForNode(place, top)?.key ?? "") : "",
          retypes: new Set(isText ? textEntries.filter((p) => $canRetype(place, top, p.key)).map((p) => p.key) : []),
          levels: new Set<number>(top && $isHeadingNode(top) ? $levelsKeepingType(place, top) : []),
          formats,
          allowed: new Set(ALL_MARKS.filter((m) => markAllowed(entry, m))),
        };
        setState((s) => ({ ...s, ...next }));
      });
    read();
    return editor.registerUpdateListener(read);
  }, [editor, place]);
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

/** Turn the selection's block into a paragraph or a section of a palette
 * entry, keeping its id (a section goes to the level where it's that entry). */
function $convertTop(place: EditorPlace, key: string) {
  const top = $selectedTopNode();
  if (top) $convertNode(place, top, key);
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

/** "+": the template's palette, searchable by name. Entries that can't go
 * at the caret (a section where no level in reach is that entry) are greyed.
 * A table asks for its size first. */
function InsertMenu({ editor, place, disabled }: { editor: LexicalEditor | null; place: EditorPlace; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [allowed, setAllowed] = useState<Set<string>>(new Set());
  const [sizing, setSizing] = useState<PaletteItem | null>(null);
  const palette = useMemo(() => editorPalette(place.spec), [place]);
  const onOpenChange = (next: boolean) => {
    if (next && editor) setAllowed(new Set(editor.getEditorState().read(() => palette.filter((p) => $canInsert(place, p.key)).map((p) => p.key))));
    if (!next) setSizing(null);
    setOpen(next);
  };
  const insert = (p: PaletteItem, size?: { rows: number; cols: number }) => {
    setOpen(false);
    setSizing(null);
    editor?.update(() => $insertPaletteBlock(place, p.key, size));
    editor?.focus();
  };
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button type="button" className={btn} aria-label="Insert element" title="Insert element" disabled={disabled} data-insert-menu-trigger="">
          <Plus className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start" data-insert-menu="">
        {sizing ? (
          <TableSizePicker
            label={sizing.entry.label}
            initial={{ rows: 3, cols: Number(sizing.entry.defaults?.columns) || 3 }}
            onPick={(size) => insert(sizing, size)}
            onBack={() => setSizing(null)}
          />
        ) : (
          <Command filter={(value, search) => (value.toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0)}>
            <CommandInput placeholder="Search elements…" aria-label="Search elements" />
            <CommandList>
              <CommandEmpty>No matching element</CommandEmpty>
              {palette.map((p) => {
                const Icon = BLOCK_ICONS[p.entry.base];
                return (
                  <CommandItem
                    key={p.key}
                    value={`${p.entry.label} ${p.key}`}
                    data-palette-key={p.key}
                    disabled={!allowed.has(p.key)}
                    title={allowed.has(p.key) ? undefined : `A ${p.entry.label} can't go here`}
                    onSelect={() => (p.entry.base === "table" ? setSizing(p) : insert(p))}
                  >
                    <Icon />
                    {p.entry.label}
                  </CommandItem>
                );
              })}
            </CommandList>
          </Command>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function Toolbar({ editor, spec, region, readOnly }: { editor: LexicalEditor | null; spec: TemplateSpec; region: string; readOnly: boolean }) {
  const place = useMemo(() => ({ spec, region }), [spec, region]);
  const state = useToolbarState(editor, place);
  const palette = useMemo(() => editorPalette(spec), [spec]);
  const textEntries = textPalette(palette);
  const hasList = palette.some((p) => p.entry.base === "list");
  const disabled = readOnly || !editor;
  const inText = state.kind !== null && ["paragraph", "section", "quote", "list"].includes(state.kind.type);
  const { currentKey } = state;

  const update = (fn: () => void) => editor?.update(fn);

  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b bg-white px-3 py-1.5" data-toolbar="">
      <button type="button" className={btn} title="Undo" aria-label="Undo" disabled={disabled || !state.canUndo} onClick={() => editor?.dispatchCommand(UNDO_COMMAND, undefined)}>
        <Undo2 className="size-4" />
      </button>
      <button type="button" className={btn} title="Redo" aria-label="Redo" disabled={disabled || !state.canRedo} onClick={() => editor?.dispatchCommand(REDO_COMMAND, undefined)}>
        <Redo2 className="size-4" />
      </button>
      <span className="mx-1 h-5 w-px bg-neutral-200" />

      <select
        className="h-7 rounded border border-neutral-200 bg-white px-1 text-sm disabled:opacity-40"
        aria-label="Block type"
        value={currentKey}
        disabled={disabled || !(state.kind?.type === "paragraph" || state.kind?.type === "section")}
        onChange={(e) => {
          const key = e.target.value;
          if (key) update(() => $convertTop(place, key));
        }}
      >
        {currentKey === "" && <option value="">—</option>}
        {textEntries.map((p) => (
          <option key={p.key} value={p.key} disabled={p.key !== currentKey && !state.retypes.has(p.key)}>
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
              disabled={disabled || !state.levels.has(n)}
              title={state.levels.has(n) ? `Level ${n}` : `At level ${n} this would no longer be a ${textEntries.find((p) => p.key === currentKey)?.entry.label ?? "heading"}`}
              onClick={() => update(() => $setHeadingLevel($selectedTopNode()!, n))}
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
        aria-label="Link"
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
        <Link2 className="size-4" />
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

      <InsertMenu editor={editor} place={place} disabled={disabled} />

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
