"use client";

import type { Block, Inline } from "@block-editor/doc-model";
import { BLOCK_DECORATORS, INLINE_DECORATORS } from "@block-editor/lexical-adapter";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $getNodeByKey, $getState, $setState, DecoratorNode, type LexicalEditor, type LexicalNode, type NodeKey } from "lexical";
import { type JSX, useEffect, useState } from "react";

import { BlockCard } from "./BlockCards";
import { InlineAtom } from "./InlineAtoms";
import { blockState, inlineState } from "./state";

/** Replace a decorator's block or atom (its whole NodeState value). */
export function updateDecorator(editor: LexicalEditor, key: NodeKey, value: Block | Inline) {
  editor.update(() => {
    const node = $getNodeByKey(key);
    if (!node) return;
    if (node instanceof BlockDecorator) $setState(node, blockState, value as Block);
    else $setState(node, inlineState, value as Inline);
  });
}

/** A decorator's NodeState value, read inside the editor state and kept
 * current as the node changes. */
function useNodeValue<T>(key: NodeKey, read: (node: LexicalNode) => T | null): T | null {
  const [editor] = useLexicalComposerContext();
  const get = () => editor.getEditorState().read(() => {
    const node = $getNodeByKey(key);
    return node ? read(node) : null;
  });
  const [value, setValue] = useState<T | null>(get);
  useEffect(() => {
    setValue(get);
    return editor.registerUpdateListener(({ dirtyLeaves, dirtyElements }) => {
      if (dirtyLeaves.has(key) || dirtyElements.has(key)) setValue(get);
    });
    // get closes over editor and key only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, key]);
  return value;
}

function BlockHost({ nodeKey }: { nodeKey: NodeKey }) {
  const block = useNodeValue(nodeKey, (n) => $getState(n, blockState));
  return block ? <BlockCard nodeKey={nodeKey} block={block} /> : null;
}

function InlineHost({ nodeKey }: { nodeKey: NodeKey }) {
  const atom = useNodeValue(nodeKey, (n) => $getState(n, inlineState));
  return atom ? <InlineAtom nodeKey={nodeKey} atom={atom} /> : null;
}

export function useUpdateDecorator(key: NodeKey) {
  const [editor] = useLexicalComposerContext();
  return (value: Block | Inline) => updateDecorator(editor, key, value);
}

/** Blocks the editor shows as a card (figure, table, equation, code, field,
 * generated page): the whole block lives in NodeState and the card edits it. */
abstract class BlockDecorator extends DecoratorNode<JSX.Element> {
  createDOM(): HTMLElement {
    const div = document.createElement("div");
    div.className = "my-2";
    return div;
  }
  updateDOM(): false {
    return false;
  }
  isInline(): false {
    return false;
  }
  decorate(): JSX.Element {
    return <BlockHost nodeKey={this.getKey()} />;
  }
}

const blockConfig = { extends: DecoratorNode, stateConfigs: [{ stateConfig: blockState }] } as const;

export class FigureNode extends BlockDecorator {
  $config() {
    return this.config(BLOCK_DECORATORS.figure, blockConfig);
  }
}
export class TableNode extends BlockDecorator {
  $config() {
    return this.config(BLOCK_DECORATORS.table, blockConfig);
  }
}
export class EquationNode extends BlockDecorator {
  $config() {
    return this.config(BLOCK_DECORATORS.equation, blockConfig);
  }
}
export class CodeNode extends BlockDecorator {
  $config() {
    return this.config(BLOCK_DECORATORS.code, blockConfig);
  }
}
export class FieldNode extends BlockDecorator {
  $config() {
    return this.config(BLOCK_DECORATORS.field, blockConfig);
  }
}
export class GeneratedNode extends BlockDecorator {
  $config() {
    return this.config(BLOCK_DECORATORS.generated, blockConfig);
  }
}

/** Atoms inside text (ref, abbreviation, footnote): a chip the author can
 * edit, never free text. */
abstract class InlineDecorator extends DecoratorNode<JSX.Element> {
  createDOM(): HTMLElement {
    return document.createElement("span");
  }
  updateDOM(): false {
    return false;
  }
  isInline(): true {
    return true;
  }
  decorate(): JSX.Element {
    return <InlineHost nodeKey={this.getKey()} />;
  }
}

const inlineConfig = { extends: DecoratorNode, stateConfigs: [{ stateConfig: inlineState }] } as const;

export class RefNode extends InlineDecorator {
  $config() {
    return this.config(INLINE_DECORATORS.ref, inlineConfig);
  }
}
export class AbbrNode extends InlineDecorator {
  $config() {
    return this.config(INLINE_DECORATORS.abbr, inlineConfig);
  }
}
export class FootnoteNode extends InlineDecorator {
  $config() {
    return this.config(INLINE_DECORATORS.footnote, inlineConfig);
  }
}

export const DECORATOR_NODES = [
  FigureNode,
  TableNode,
  EquationNode,
  CodeNode,
  FieldNode,
  GeneratedNode,
  RefNode,
  AbbrNode,
  FootnoteNode,
];

export function isBlockDecorator(node: unknown): node is BlockDecorator {
  return node instanceof BlockDecorator;
}
