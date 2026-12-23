"use client";

import type { Diagnostic } from "@block-editor/resolver";
import type { PaletteItem } from "@block-editor/template";
import { TOGGLE_LINK_COMMAND } from "@lexical/link";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { DraggableBlockPlugin_EXPERIMENTAL } from "@lexical/react/LexicalDraggableBlockPlugin";
import { LexicalTypeaheadMenuPlugin, MenuOption, useBasicTypeaheadTriggerMatch } from "@lexical/react/LexicalTypeaheadMenuPlugin";
import { mergeRegister } from "@lexical/utils";
import {
  $createParagraphNode,
  $createTextNode,
  $getNearestNodeFromDOMNode,
  $getNodeByKey,
  $isParagraphNode,
  $isRootNode,
  COMMAND_PRIORITY_CRITICAL,
  type EditorState,
  FORMAT_TEXT_COMMAND,
  HISTORY_MERGE_TAG,
  type LexicalEditor,
  type LexicalNode,
  TextNode,
} from "lexical";
import { ArrowDown, ArrowUp, Check, GripVertical, Plus, Repeat2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import {
  $blockKind,
  $canInsert,
  $canRetype,
  $convertNode,
  $deleteBlock,
  $ensureBlockIds,
  $entryForNode,
  $insertPaletteBlock,
  $lockedBlocks,
  $moveBlock,
  $selectedEntry,
  $slotOf,
  editorPalette,
  type EditorPlace,
  MARK_FORMATS,
  markAllowed,
  type MarkName,
  skeletonViolation,
  textPalette,
} from "./blocks";
import { BLOCK_ICONS } from "./icons";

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
export function MarkGuardPlugin({ place }: { place: EditorPlace }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    const formatToMark = Object.fromEntries(Object.entries(MARK_FORMATS).map(([m, f]) => [f, m as MarkName]));
    return mergeRegister(
      editor.registerCommand(
        FORMAT_TEXT_COMMAND,
        (format) => {
          const mark = formatToMark[format];
          return mark !== undefined && !markAllowed($selectedEntry(place), mark);
        },
        COMMAND_PRIORITY_CRITICAL
      ),
      editor.registerCommand(TOGGLE_LINK_COMMAND, () => !markAllowed($selectedEntry(place), "link"), COMMAND_PRIORITY_CRITICAL),
      editor.registerNodeTransform(TextNode, (node) => {
        const entry = $entryForNode(place, node.getTopLevelElement())?.entry;
        if (!entry) return;
        for (const [mark, format] of Object.entries(MARK_FORMATS)) {
          if (node.hasFormat(format) && !markAllowed(entry, mark as MarkName)) node.toggleFormat(format);
        }
      })
    );
  }, [editor, place]);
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

/** "/" opens the template's palette at the caret: what can go there (a
 * section only at a level where it's that entry). */
export function SlashMenuPlugin({ place }: { place: EditorPlace }) {
  const [editor] = useLexicalComposerContext();
  const [query, setQuery] = useState<string | null>(null);
  const trigger = useBasicTypeaheadTriggerMatch("/", { minLength: 0 });
  const options = useMemo(
    () =>
      query === null
        ? []
        : editor.getEditorState().read(() =>
            editorPalette(place.spec)
              .filter((p) => !query || p.entry.label.toLowerCase().includes(query.toLowerCase()))
              .filter((p) => $canInsert(place, p.key))
              .map((p) => new PaletteOption(p.key, p.entry.label))
          ),
    [editor, place, query]
  );
  return (
    <LexicalTypeaheadMenuPlugin<PaletteOption>
      options={options}
      onQueryChange={setQuery}
      triggerFn={trigger}
      onSelectOption={(option, textNode, close) => {
        editor.update(() => {
          textNode?.remove();
          $insertPaletteBlock(place, option.paletteKey);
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

/** The block a DOM node is in: its node at the root's level. */
function $topNodeAt(dom: HTMLElement): LexicalNode | null {
  let node = $getNearestNodeFromDOMNode(dom);
  while (node && !$isRootNode(node.getParent())) node = node.getParent();
  return node;
}

/** Beside each block: "+" starts a new block after it (Alt: before it) with
 * "/" typed, so the insert menu opens at the caret; the grip drags the block
 * and, clicked, opens the block menu. */
export function DragHandlePlugin({ anchor, place }: { anchor: HTMLElement | null; place: EditorPlace }) {
  const [editor] = useLexicalComposerContext();
  const menuRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const hovered = useRef<HTMLElement | null>(null);
  const [target, setTarget] = useState<BlockMenuTarget | null>(null);
  const onElementChanged = useCallback((el: HTMLElement | null) => (hovered.current = el), []);

  // The block the menu acts on stays highlighted while the menu is open.
  useEffect(() => {
    if (!target) return;
    const el = editor.getElementByKey(target.key);
    el?.setAttribute("data-block-selected", "");
    return () => el?.removeAttribute("data-block-selected");
  }, [editor, target]);

  const openMenu = () => {
    const el = hovered.current;
    const handle = menuRef.current;
    if (!el || !handle) return;
    const next = editor.read((): BlockMenuTarget | null => {
      const node = $getNearestNodeFromDOMNode(el)?.getTopLevelElement() ?? $getNearestNodeFromDOMNode(el);
      if (!node) return null;
      const kind = $blockKind(place, node);
      const isText = kind?.type === "paragraph" || kind?.type === "section";
      return {
        key: node.getKey(),
        rect: { left: handle.getBoundingClientRect().left, top: el.getBoundingClientRect().bottom, width: handle.offsetWidth, height: 0 },
        canMoveUp: !!node.getPreviousSibling(),
        canMoveDown: !!node.getNextSibling(),
        isText,
        current: isText ? $entryForNode(place, node)?.key : undefined,
        retypes: isText ? textPalette(editorPalette(place.spec)).filter((p) => $canRetype(place, node, p.key)).map((p) => p.key) : [],
        locked: !!$slotOf(node, place.spec),
      };
    });
    setTarget(next);
  };

  const addBlock = (before: boolean) => {
    const el = hovered.current;
    if (!el) return;
    editor.update(() => {
      const node = $topNodeAt(el);
      if (!node) return;
      let paragraph = $isParagraphNode(node) && node.getTextContentSize() === 0 ? node : null;
      if (!paragraph) {
        paragraph = $createParagraphNode();
        if (before) node.insertBefore(paragraph);
        else node.insertAfter(paragraph);
      }
      paragraph.append($createTextNode("/"));
      paragraph.selectEnd();
    });
    editor.focus();
  };

  if (!anchor) return null;
  return (
    <>
      <DraggableBlockPlugin_EXPERIMENTAL
        anchorElem={anchor}
        menuRef={menuRef}
        targetLineRef={lineRef}
        onElementChanged={onElementChanged}
        menuComponent={
          <div ref={menuRef} className="absolute left-0 top-0 flex items-center gap-0.5 opacity-0 will-change-transform">
            <button
              type="button"
              className="rounded p-0.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
              title="Add a block below (Alt: above)"
              aria-label="Add a block"
              data-block-add=""
              draggable={false}
              onMouseDown={(e) => e.preventDefault()}
              onDragStart={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => addBlock(e.altKey)}
            >
              <Plus className="pointer-events-none size-4" />
            </button>
            <div
              className="flex cursor-grab items-center rounded p-0.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
              title="Drag to move, click for options"
              data-drag-handle=""
              onClick={openMenu}
            >
              <GripVertical className="pointer-events-none size-4" />
            </div>
          </div>
        }
        targetLineComponent={<div ref={lineRef} className="pointer-events-none absolute left-0 top-0 h-0.5 bg-sky-500 opacity-0" />}
        isOnMenu={(el) => !!el.closest("[data-drag-handle], [data-block-add]")}
      />
      <BlockMenu editor={editor} place={place} target={target} onClose={() => setTarget(null)} />
    </>
  );
}

interface BlockMenuTarget {
  key: string;
  /** Where the menu opens: under the block, lined up with the handle. */
  rect: { left: number; top: number; width: number; height: number };
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** A paragraph or heading, which can change type. */
  isText: boolean;
  /** The palette entry it is now. */
  current?: string;
  /** Text entries it can become here (a section only at a level where it's that entry). */
  retypes: string[];
  /** One of the template's locked blocks. */
  locked: boolean;
}

/** Move, retype, or delete one block. */
function BlockMenu({ editor, place, target, onClose }: { editor: LexicalEditor; place: EditorPlace; target: BlockMenuTarget | null; onClose: () => void }) {
  const textEntries = useMemo(() => textPalette(editorPalette(place.spec)), [place]);
  if (!target) return null;
  const update = (fn: () => void) => editor.update(fn);
  const current = (p: PaletteItem) => p.key === target.current;
  return (
    <DropdownMenu open onOpenChange={(open) => !open && onClose()}>
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden
          className="pointer-events-none fixed"
          style={{ left: target.rect.left, top: target.rect.top, width: target.rect.width, height: target.rect.height }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="bottom" sideOffset={6} className="w-52" data-block-menu="" onCloseAutoFocus={(e) => e.preventDefault()}>
        <DropdownMenuItem disabled={!target.canMoveUp} onSelect={() => update(() => $moveBlock(target.key, "up"))}>
          <ArrowUp /> Move up
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!target.canMoveDown} onSelect={() => update(() => $moveBlock(target.key, "down"))}>
          <ArrowDown /> Move down
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={!target.isText || target.locked || textEntries.length < 2}>
            <Repeat2 /> Change block type
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-48">
            {textEntries.map((p) => {
              const Icon = BLOCK_ICONS[p.entry.base];
              return (
                <DropdownMenuItem
                  key={p.key}
                  disabled={current(p) || !target.retypes.includes(p.key)}
                  title={!current(p) && !target.retypes.includes(p.key) ? `A ${p.entry.label} can't go here` : undefined}
                  data-palette-key={p.key}
                  onSelect={() =>
                    update(() => {
                      const node = $getNodeByKey(target.key);
                      if (node) $convertNode(place, node, p.key);
                    })
                  }
                >
                  <Icon /> {p.entry.label}
                  {current(p) && <Check className="ml-auto" />}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={target.locked}
          title={target.locked ? "The template requires this block" : undefined}
          onSelect={() => update(() => $deleteBlock(target.key))}
        >
          <Trash2 /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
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
  place,
  onBlocked,
  onRestored,
}: {
  place: EditorPlace;
  onBlocked: (message: string) => void;
  onRestored: (state: EditorState) => void;
}) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    const { spec } = place;
    if (!spec.skeleton?.length) return;
    const mark = () => {
      const root = editor.getRootElement();
      root?.querySelectorAll("[data-locked]").forEach((el) => el.removeAttribute("data-locked"));
      for (const locked of editor.getEditorState().read(() => $lockedBlocks(place))) {
        const el = editor.getElementByKey(locked.nodeKey);
        el?.setAttribute("data-locked", locked.entry.title !== undefined ? "title" : "block");
      }
    };
    mark();
    return editor.registerUpdateListener(({ editorState, prevEditorState, dirtyElements, dirtyLeaves }) => {
      if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;
      const before = prevEditorState.read(() => $lockedBlocks(place));
      const after = editorState.read(() => $lockedBlocks(place));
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
  }, [editor, place, onBlocked, onRestored]);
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
  return editor.read(() => {
    const node = $getNearestNodeFromDOMNode(dom);
    const key = node?.getTopLevelElement()?.getKey() ?? node?.getKey();
    return [...index].find(([, k]) => k === key)?.[0];
  });
}
