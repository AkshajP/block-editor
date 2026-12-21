"use client";

import type { JsonSchema, TemplateSpec } from "@block-editor/template";
import { autocompletion, closeBrackets, closeBracketsKeymap, type CompletionContext, completionKeymap,type CompletionResult } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { jsonLanguage } from "@codemirror/lang-json";
import { bracketMatching, defaultHighlightStyle, foldGutter, foldKeymap, indentOnInput, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { type Diagnostic, forceLinting, linter, lintGutter, lintKeymap } from "@codemirror/lint";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { jsonPointerForPosition, jsonSchema, parseJSONDocumentState, updateSchema } from "codemirror-json-schema";
import { type RefObject, useEffect, useImperativeHandle, useRef } from "react";

import { formatSpec } from "./format";
import { type Issue, issuePointer } from "./model";
import { pointerSegments } from "./pick";

type EditorSchema = Parameters<typeof updateSchema>[1];

export interface SpecEditorHandle {
  /** Select and scroll to what a JSON Pointer names. "parent" when only an
   * enclosing value is in the text (e.g. an inherited style). */
  reveal(pointer: string): "exact" | "parent" | "missing";
  /** Reformat the text (key order, line breaks). */
  format(): void;
}

type Range = { from: number; to: number };

function parentOf(p: string): string | null {
  if (!p) return null;
  return p.slice(0, p.lastIndexOf("/"));
}

/** The text range of a pointer's value (or of its nearest ancestor). */
function rangeOf(state: EditorState, p: string): (Range & { exact: boolean }) | null {
  const { pointers } = parseJSONDocumentState(state);
  for (let at: string | null = p, exact = true; at !== null; at = parentOf(at), exact = false) {
    const data = pointers.get(at);
    if (data) {
      // Array items are recorded as the item itself (its "key" range); for
      // properties the key is the name and the value follows.
      const isItem = /[{[]/.test(state.doc.sliceString(data.keyFrom, data.keyFrom + 1));
      return { from: data.keyFrom, to: !isItem && "valueTo" in data ? data.valueTo : data.keyTo, exact };
    }
    if (at === "") break;
  }
  return null;
}

/** Where a publish issue is in the text: by pointer, else by the first
 * quoted name in its message that appears as a string value. */
function locate(state: EditorState, issue: Issue, spec: TemplateSpec): Range | null {
  const p = issuePointer(issue, spec);
  if (p !== null) {
    const { pointers } = parseJSONDocumentState(state);
    for (let at: string | null = p; at !== null && at !== ""; at = parentOf(at)) {
      const data = pointers.get(at);
      if (data) return { from: data.keyFrom, to: data.keyTo };
    }
  }
  const text = state.doc.toString();
  for (const [, name] of issue.message.matchAll(/"([^"]+)"/g)) {
    const at = text.indexOf(`: ${JSON.stringify(name)}`);
    if (at >= 0) return { from: at + 2, to: at + 2 + JSON.stringify(name).length };
  }
  return null;
}

/** Names a reference property can take, by property name. */
export type RefNames = Partial<Record<"style" | "counter" | "field" | "region" | "macro" | "palette", string[]>>;

const REF_PROPS: Record<string, keyof RefNames> = {
  style: "style",
  frameStyle: "style",
  labelStyle: "style",
  valueStyle: "style",
  inherit: "style",
  counter: "counter",
  resetBy: "counter",
  field: "field",
  region: "region",
  macro: "macro",
  palette: "palette",
};

/**
 * Completes declared names in reference values ("style": "|"). The schema
 * completion covers most of the spec, but not values inside unions (label
 * runs, template lines), which is where names are typed most.
 */
function refCompletion(names: () => RefNames) {
  return (ctx: CompletionContext): CompletionResult | null => {
    const node = syntaxTree(ctx.state).resolveInner(ctx.pos, -1);
    if (node.name !== "String" || node.parent?.name !== "Property") return null;
    const key = node.parent.firstChild;
    if (!key || key.name !== "PropertyName" || key.to >= node.from) return null;
    const prop = JSON.parse(ctx.state.sliceDoc(key.from, key.to)) as string;
    const kind = REF_PROPS[prop];
    const options = kind ? names()[kind] : undefined;
    if (!options?.length) return null;
    return {
      from: node.from + 1,
      to: Math.max(node.from + 1, node.to - 1),
      options: options.map((label) => ({ label, type: "variable", detail: kind })),
      validFor: /^[\w.-]*$/,
    };
  };
}

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "12.5px", backgroundColor: "#fff" },
  ".cm-scroller": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", lineHeight: "1.55" },
  ".cm-gutters": { backgroundColor: "#fafafa", borderRight: "1px solid #eee", color: "#a3a3a3" },
  ".cm-activeLine": { backgroundColor: "#f5f8ff" },
  ".cm-activeLineGutter": { backgroundColor: "#eef3ff" },
  ".cm-tooltip": { maxWidth: "28rem", fontSize: "12px" },
  ".cm-tooltip-hover": { padding: "4px 8px" },
});

/**
 * The spec as JSON in a code editor: completion and hover help from the
 * spec's JSON Schema (with the declared style, field, counter … names),
 * shape errors as you type, and publish-validation issues at their place.
 * Edits that parse are applied as you type; text that doesn't parse is
 * kept until it does.
 */
export function SpecEditor({
  value,
  flat,
  schema,
  issues,
  names,
  readOnly,
  onChange,
  onCursor,
  onParseError,
  handle,
}: {
  /** Declared names, completed in reference values. */
  names?: RefNames;
  value: TemplateSpec;
  /** The effective spec issues are reported against. */
  flat: TemplateSpec;
  schema: JsonSchema;
  issues: Issue[];
  readOnly: boolean;
  onChange: (spec: TemplateSpec) => void;
  /** The JSON Pointer at the cursor. */
  onCursor?: (pointer: string) => void;
  onParseError?: (error: string | null) => void;
  handle?: RefObject<SpecEditorHandle | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const editable = useRef(new Compartment());
  // The spec the text last parsed to, so the editor's own edits coming back
  // through `value` don't rewrite the text under the cursor.
  const emitted = useRef<TemplateSpec | null>(null);
  const latest = useRef({ onChange, onCursor, onParseError, issues, flat, names });
  useEffect(() => {
    latest.current = { onChange, onCursor, onParseError, issues, flat, names };
  });

  useEffect(() => {
    if (!host.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const parse = (state: EditorState) => {
      try {
        const parsed = JSON.parse(state.doc.toString());
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || parsed.specVersion !== 1) {
          latest.current.onParseError?.("The spec must be an object with \"specVersion\": 1");
          return;
        }
        latest.current.onParseError?.(null);
        emitted.current = parsed;
        latest.current.onChange(parsed);
      } catch (e) {
        latest.current.onParseError?.((e as Error).message);
      }
    };
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: formatSpec(value),
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          foldGutter(),
          lintGutter(),
          drawSelection(),
          history(),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          autocompletion(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, ...lintKeymap, indentWithTab]),
          jsonSchema(schema as EditorSchema),
          jsonLanguage.data.of({ autocomplete: refCompletion(() => latest.current.names ?? {}) }),
          linter(
            (ev) => {
              const out: Diagnostic[] = [];
              for (const issue of latest.current.issues) {
                if (issue.source !== "publish") continue;
                const at = locate(ev.state, issue, latest.current.flat);
                if (at) out.push({ ...at, severity: "error", source: "publish", message: issue.message });
              }
              return out;
            },
            { delay: 300 }
          ),
          editable.current.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
          theme,
          EditorView.updateListener.of((u) => {
            if (u.docChanged) {
              clearTimeout(timer);
              timer = setTimeout(() => parse(u.state), 250);
            }
            if (u.selectionSet || u.docChanged) {
              try {
                latest.current.onCursor?.(jsonPointerForPosition(u.state, u.state.selection.main.head, 1, "json4"));
              } catch {
                // Mid-edit text can fail to resolve; the next update will.
              }
            }
          }),
        ],
      }),
    });
    view.current = v;
    emitted.current = value;
    return () => {
      clearTimeout(timer);
      v.destroy();
      view.current = null;
    };
    // The editor is created once; later props flow in through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Outside changes (forms, undo, override buttons) replace the text.
  useEffect(() => {
    const v = view.current;
    if (!v || value === emitted.current) return;
    emitted.current = value;
    const text = formatSpec(value);
    if (text === v.state.doc.toString()) return;
    const head = Math.min(v.state.selection.main.head, text.length);
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text }, selection: { anchor: head } });
  }, [value]);

  useEffect(() => {
    const v = view.current;
    if (v) v.dispatch({ effects: editable.current.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]) });
  }, [readOnly]);

  useEffect(() => {
    if (view.current) updateSchema(view.current, schema as EditorSchema);
  }, [schema]);

  useEffect(() => {
    if (view.current) forceLinting(view.current);
  }, [issues]);

  useImperativeHandle(handle, () => ({
    reveal(p: string) {
      const v = view.current;
      if (!v) return "missing";
      const at = rangeOf(v.state, p);
      if (!at) return "missing";
      v.dispatch({ selection: { anchor: at.to, head: at.from }, effects: EditorView.scrollIntoView(at.from, { y: "center" }) });
      v.focus();
      return at.exact ? "exact" : "parent";
    },
    format() {
      const v = view.current;
      if (!v) return;
      try {
        const text = formatSpec(JSON.parse(v.state.doc.toString()));
        v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text } });
      } catch {
        // Unparseable text stays as typed; the linter shows why.
      }
    },
  }));

  return <div ref={host} className="h-full min-h-0 overflow-hidden" data-spec-editor="" />;
}

/** "regions › 0 › lines › 3" for a pointer, with region ids. */
export function breadcrumb(p: string, spec: TemplateSpec): string {
  const segs = pointerSegments(p);
  return segs
    .map((s, i) => {
      if (segs[i - 1] === "regions" && i === 1) return spec.regions[Number(s)]?.id ?? s;
      if (segs[i - 1] === "generated" && i === 1) return spec.generated[Number(s)]?.id ?? s;
      return s;
    })
    .join(" › ");
}
