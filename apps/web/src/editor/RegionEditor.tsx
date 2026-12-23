"use client";

import type { Block } from "@block-editor/doc-model";
import { contentToLexical, lexicalToContent, type SerializedEditorState } from "@block-editor/lexical-adapter";
import type { Diagnostic } from "@block-editor/resolver";
import type { TemplateSpec } from "@block-editor/template";
import { LinkNode } from "@lexical/link";
import { ListItemNode, ListNode } from "@lexical/list";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { LinkPlugin } from "@lexical/react/LexicalLinkPlugin";
import { ListPlugin } from "@lexical/react/LexicalListPlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { TabIndentationPlugin } from "@lexical/react/LexicalTabIndentationPlugin";
import { HeadingNode, QuoteNode } from "@lexical/rich-text";
import type { EditorState, LexicalEditor } from "lexical";
import { useCallback, useMemo, useState } from "react";

import { DECORATOR_NODES } from "./nodes";
import { BlockIdsPlugin, DiagnosticsPlugin, DragHandlePlugin, EditorRefPlugin, MarkGuardPlugin, SkeletonGuardPlugin, SlashMenuPlugin } from "./plugins";
import { newBlockId } from "./state";

/** Neutral chrome: structure is visible, presentation is the preview's. */
const THEME = {
  paragraph: "my-1.5 leading-relaxed",
  heading: {
    h1: "mt-6 mb-2 text-2xl font-semibold",
    h2: "mt-5 mb-2 text-xl font-semibold",
    h3: "mt-4 mb-1.5 text-lg font-semibold",
    h4: "mt-3 mb-1 text-base font-semibold",
    h5: "mt-3 mb-1 text-base font-medium",
    h6: "mt-3 mb-1 text-sm font-medium uppercase",
  },
  quote: "my-2 border-l-4 border-neutral-300 pl-3 text-neutral-700",
  list: {
    ul: "my-1.5 list-disc pl-6",
    ol: "my-1.5 list-decimal pl-6",
    nested: { listitem: "list-none" },
    listitem: "my-0.5",
  },
  link: "text-sky-700 underline",
  text: {
    bold: "font-bold",
    italic: "italic",
    underline: "underline",
    strikethrough: "line-through",
    underlineStrikethrough: "underline line-through",
    code: "rounded bg-neutral-100 px-1 font-mono text-[0.9em]",
    subscript: "align-sub text-[0.75em]",
    superscript: "align-super text-[0.75em]",
  },
};

export interface RegionEditorProps {
  regionId: string;
  initialBlocks: Block[];
  spec: TemplateSpec;
  readOnly: boolean;
  diagnostics: Map<string, Diagnostic[]>;
  /** Block id → node key, kept current by the editor. */
  index: Map<string, string>;
  onChange: (regionId: string, blocks: Block[]) => void;
  onEditor: (regionId: string, editor: LexicalEditor | null) => void;
  onFocus: (regionId: string) => void;
  /** An edit was undone because it broke the template's locked skeleton. */
  onBlocked: (message: string) => void;
}

/** One content region's editor. Uncontrolled: it starts from the region's
 * blocks and reports content back through `onChange`. */
export function RegionEditor(props: RegionEditorProps) {
  const { regionId, initialBlocks, spec, readOnly, diagnostics, index, onChange, onEditor, onFocus, onBlocked } = props;
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  const place = useMemo(() => ({ spec, region: regionId }), [spec, regionId]);
  const initialConfig = useMemo(
    () => ({
      namespace: `region-${regionId}`,
      nodes: [HeadingNode, QuoteNode, ListNode, ListItemNode, LinkNode, ...DECORATOR_NODES],
      editable: !readOnly,
      theme: THEME,
      editorState: JSON.stringify(contentToLexical(initialBlocks)),
      onError: (error: Error) => {
        throw error;
      },
    }),
    // Uncontrolled: the initial state is read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const onReady = useCallback((editor: LexicalEditor | null) => onEditor(regionId, editor), [onEditor, regionId]);
  const handleChange = useCallback(
    (state: EditorState) => onChange(regionId, lexicalToContent(state.toJSON() as unknown as SerializedEditorState, newBlockId)),
    [onChange, regionId]
  );

  return (
    <LexicalComposer initialConfig={initialConfig}>
      <div ref={setAnchor} className="relative" onFocus={() => onFocus(regionId)} data-region-editor={regionId}>
        <RichTextPlugin
          contentEditable={
            <ContentEditable
              className="min-h-24 py-2 pr-8 pl-12 outline-none [&_[data-diagnostic=error]]:bg-red-50 [&_[data-diagnostic=error]]:shadow-[inset_3px_0_0_#dc2626] [&_[data-diagnostic=warning]]:bg-amber-50 [&_[data-diagnostic=warning]]:shadow-[inset_3px_0_0_#d97706] [&_[data-block-selected]]:rounded-sm [&_[data-block-selected]]:bg-sky-50 [&_[data-block-selected]]:outline-2 [&_[data-block-selected]]:outline-offset-2 [&_[data-block-selected]]:outline-sky-300"
              aria-label={`${regionId} content`}
            />
          }
          placeholder={<div className="pointer-events-none absolute left-12 top-3 text-neutral-400">Type, or press “/” to insert a block…</div>}
          ErrorBoundary={LexicalErrorBoundary}
        />
        <HistoryPlugin />
        <ListPlugin />
        <LinkPlugin />
        <TabIndentationPlugin />
        <OnChangePlugin ignoreSelectionChange onChange={handleChange} />
        <BlockIdsPlugin index={index} />
        <MarkGuardPlugin place={place} />
        <SkeletonGuardPlugin place={place} onBlocked={onBlocked} onRestored={handleChange} />
        <DiagnosticsPlugin diagnostics={diagnostics} index={index} />
        <EditorRefPlugin onReady={onReady} />
        {!readOnly && <SlashMenuPlugin place={place} />}
        {!readOnly && <DragHandlePlugin anchor={anchor} place={place} />}
      </div>
    </LexicalComposer>
  );
}
