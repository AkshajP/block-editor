"use client";

import type { Diagnostic } from "@block-editor/resolver";
import type { TemplateSpec } from "@block-editor/template";
import { TOGGLE_LINK_COMMAND } from "@lexical/link";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { DraggableBlockPlugin_EXPERIMENTAL } from "@lexical/react/LexicalDraggableBlockPlugin";
import { LexicalTypeaheadMenuPlugin, MenuOption, useBasicTypeaheadTriggerMatch } from "@lexical/react/LexicalTypeaheadMenuPlugin";
import { mergeRegister } from "@lexical/utils";
import {
  $getNearestNodeFromDOMNode,
  COMMAND_PRIORITY_CRITICAL,
  type EditorState,
  FORMAT_TEXT_COMMAND,
  HISTORY_MERGE_TAG,
  type LexicalEditor,
  TextNode,
} from "lexical";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  $ensureBlockIds,
  $entryForNode,
  $insertPaletteBlock,
  $lockedBlocks,
  $selectedEntry,
  editorPalette,
  MARK_FORMATS,
  markAllowed,
  type MarkName,
  skeletonViolation,
} from "./blocks";

/** Keeps block ids unique and present, and the id → node key index fresh. */
export function BlockIdsPlugin({ index }: { index: Map<string, string> }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    const sync = () => {
      const needed = editor.getEditorState().read(() => $ensureBlockIds(index, false));
      if (needed) editor.update(() => void $ensureBlockIds(index, true), { tag: "history-merge" });
    };
    sync();
    return editor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
      if (dirtyElements.size > 0 || dirtyLeaves.size > 0) sync();
    });
  }, [editor, index]);
  return null;
}

/** Marks the template doesn't allow on a block: the buttons are disabled,
 * the shortcuts do nothing, and pasted formatting is removed. */
export function MarkGuardPlugin({ spec }: { spec: TemplateSpec }) {
  const [editor] = useLexicalComposerContext();
  const palette = useMemo(() => editorPalette(spec), [spec]);
  useEffect(() => {
    const formatToMark = Object.fromEntries(Object.entries(MARK_FORMATS).map(([m, f]) => [f, m as MarkName]));
    return mergeRegister(
      editor.registerCommand(
        FORMAT_TEXT_COMMAND,
        (format) => {
          const mark = formatToMark[format];
          return mark !== undefined && !markAllowed($selectedEntry(palette), mark);
        },
        COMMAND_PRIORITY_CRITICAL
      ),
      editor.registerCommand(TOGGLE_LINK_COMMAND, () => !markAllowed($selectedEntry(palette), "link"), COMMAND_PRIORITY_CRITICAL),
      editor.registerNodeTransform(TextNode, (node) => {
        const entry = $entryForNode(palette, node.getTopLevelElement());
        if (!entry) return;
        for (const [mark, format] of Object.entries(MARK_FORMATS)) {
          if (node.hasFormat(format) && !markAllowed(entry, mark as MarkName)) node.toggleFormat(format);
        }
      })
    );
  }, [editor, palette]);
  return null;
}

class PaletteOption extends MenuOption {
  constructor(
    readonly paletteKey: string,
    readonly label: string
  ) {
    super(paletteKey);
  }
}

/** "/" opens the template's palette at the caret. */
export function SlashMenuPlugin({ spec }: { spec: TemplateSpec }) {
  const [editor] = useLexicalComposerContext();
  const [query, setQuery] = useState<string | null>(null);
  const trigger = useBasicTypeaheadTriggerMatch("/", { minLength: 0 });
  const options = useMemo(
    () =>
      editorPalette(spec)
        .filter((p) => !query || p.entry.label.toLowerCase().includes(query.toLowerCase()))
        .map((p) => new PaletteOption(p.key, p.entry.label)),
    [spec, query]
  );
  return (
    <LexicalTypeaheadMenuPlugin<PaletteOption>
      options={options}
      onQueryChange={setQuery}
      triggerFn={trigger}
      onSelectOption={(option, textNode, close) => {
        editor.update(() => {
          textNode?.remove();
          $insertPaletteBlock(spec, option.paletteKey);
        });
        close();
      }}
      menuRenderFn={(anchor, { selectedIndex, selectOptionAndCleanUp, setHighlightedIndex }) =>
        anchor.current && options.length
          ? createPortal(
              <ul className="z-50 mt-6 w-56 rounded-md border bg-white py-1 text-sm shadow-lg" data-slash-menu="">
                {options.map((option, i) => (
                  <li
                    key={option.key}
                    ref={(el) => option.setRefElement(el)}
                    role="option"
                    aria-selected={selectedIndex === i}
                    className={`cursor-pointer px-3 py-1.5 ${selectedIndex === i ? "bg-neutral-100" : ""}`}
                    onMouseEnter={() => setHighlightedIndex(i)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectOptionAndCleanUp(option);
                    }}
                  >
                    {option.label}
                  </li>
                ))}
              </ul>,
              anchor.current
            )
          : null
      }
    />
  );
}

/** Drag handles to reorder blocks. */
export function DragHandlePlugin({ anchor }: { anchor: HTMLElement | null }) {
  const menuRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  if (!anchor) return null;
  return (
    <DraggableBlockPlugin_EXPERIMENTAL
      anchorElem={anchor}
      menuRef={menuRef}
      targetLineRef={lineRef}
      menuComponent={
        <div ref={menuRef} className="absolute left-0 top-0 cursor-grab rounded px-1 text-neutral-400 opacity-0 will-change-transform hover:bg-neutral-100" data-drag-handle="">
          ⋮⋮
        </div>
      }
      targetLineComponent={<div ref={lineRef} className="pointer-events-none absolute left-0 top-0 h-0.5 bg-sky-500 opacity-0" />}
      isOnMenu={(el) => !!el.closest("[data-drag-handle]")}
    />
  );
}

/** Marks block elements that have diagnostics (attribute + tooltip). */
export function DiagnosticsPlugin({ diagnostics, index }: { diagnostics: Map<string, Diagnostic[]>; index: Map<string, string> }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    const apply = () => {
      const root = editor.getRootElement();
      root?.querySelectorAll("[data-diagnostic]").forEach((el) => {
        el.removeAttribute("data-diagnostic");
        el.removeAttribute("title");
      });
      for (const [id, list] of diagnostics) {
        const key = index.get(id);
        const el = key && editor.getElementByKey(key);
        if (!el || el.hasAttribute("data-block-card")) continue;
        el.setAttribute("data-diagnostic", list.some((d) => d.severity === "error") ? "error" : "warning");
        el.setAttribute("title", list.map((d) => d.message).join("\n"));
      }
    };
    apply();
    return editor.registerUpdateListener(apply);
  }, [editor, diagnostics, index]);
  return null;
}

/** The template's locked skeleton: an edit that deletes a locked block,
 * changes its kind, or changes a title the template fixes is undone (the
 * previous state comes back, merged into the same undo step), and
 * `onBlocked` says why. Locked blocks are marked for the chrome
 * (`data-locked`: "title" when the title is fixed too). The restore is a
 * history merge, which change listeners skip, so it's reported through
 * `onRestored`. */
export function SkeletonGuardPlugin({
  spec,
  onBlocked,
  onRestored,
}: {
  spec: TemplateSpec;
  onBlocked: (message: string) => void;
  onRestored: (state: EditorState) => void;
}) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    if (!spec.skeleton?.length) return;
    const mark = () => {
      const root = editor.getRootElement();
      root?.querySelectorAll("[data-locked]").forEach((el) => el.removeAttribute("data-locked"));
      for (const locked of editor.getEditorState().read(() => $lockedBlocks(spec))) {
        const el = editor.getElementByKey(locked.nodeKey);
        el?.setAttribute("data-locked", locked.entry.title !== undefined ? "title" : "block");
      }
    };
    mark();
    return editor.registerUpdateListener(({ editorState, prevEditorState, dirtyElements, dirtyLeaves }) => {
      if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;
      const before = prevEditorState.read(() => $lockedBlocks(spec));
      const after = editorState.read(() => $lockedBlocks(spec));
      const problem = skeletonViolation(spec, before, after);
      if (problem) {
        // Not inside the commit that's being rejected: Lexical is still
        // finishing it when update listeners run.
        queueMicrotask(() => {
          editor.setEditorState(prevEditorState, { tag: HISTORY_MERGE_TAG });
          onRestored(prevEditorState);
        });
        onBlocked(problem);
        return;
      }
      mark();
    });
  }, [editor, spec, onBlocked, onRestored]);
  return null;
}

/** Hands the editor to the document, which drives the shared toolbar. */
export function EditorRefPlugin({ onReady }: { onReady: (editor: LexicalEditor | null) => void }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    onReady(editor);
    return () => onReady(null);
  }, [editor, onReady]);
  return null;
}

/** The block id of the element under a DOM node, if any. */
export function blockIdAt(editor: LexicalEditor, index: Map<string, string>, dom: Node): string | undefined {
  return editor.getEditorState().read(() => {
    const node = $getNearestNodeFromDOMNode(dom);
    const key = node?.getTopLevelElement()?.getKey() ?? node?.getKey();
    return [...index].find(([, k]) => k === key)?.[0];
  });
}
