"use client";

import type { Block, BlockId } from "@block-editor/doc-model";
import type { NodeKey } from "lexical";
import type { ReactNode } from "react";

import { useBlockDiagnostics, useEditorEnv } from "./context";
import { useUpdateDecorator } from "./nodes";
import { fromPlainText, plainText } from "./plain";
import { newBlockId } from "./state";

const input =
  "w-full rounded border border-neutral-300 bg-white px-2 py-1 text-sm outline-none focus:border-neutral-500 disabled:bg-neutral-50";

type AttrsOf<T extends Block["type"]> = Extract<Block, { type: T }>["attrs"];

/** The template's skeleton entry for a locked block, if this is one. */
function useSkeletonEntry(block: Block) {
  const { spec } = useEditorEnv();
  const slot = (block.attrs as { slot?: unknown }).slot;
  return typeof slot === "string" ? spec.skeleton?.find((e) => e.slot === slot) : undefined;
}

/** A caption the template fixes can't be edited. */
function useTitleLocked(block: Block): boolean {
  return useSkeletonEntry(block)?.title !== undefined;
}

function Card({ block, title, children }: { block: Block; title: string; children?: ReactNode }) {
  const diagnostics = useBlockDiagnostics(block.id);
  const locked = useSkeletonEntry(block);
  return (
    <div
      className="rounded-md border border-neutral-200 bg-neutral-50 p-3 text-sm"
      contentEditable={false}
      data-block-card={block.type}
      data-block-id={block.id}
      {...(locked ? { "data-card-locked": "" } : {})}
    >
      <div className="mb-2 text-xs font-medium uppercase tracking-wide text-neutral-500">
        {title}
        {locked && <span className="ml-2 normal-case tracking-normal" title="Provisioned by the template; it can't be removed">🔒 Required by the template</span>}
      </div>
      {children}
      {diagnostics.length > 0 && (
        <ul className="mt-2 space-y-1" data-diagnostics="">
          {diagnostics.map((d, i) => (
            <li key={i} className={d.severity === "error" ? "text-red-600" : "text-amber-600"}>
              {d.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="mb-2 flex items-center gap-2">
      <span className="w-24 shrink-0 text-xs text-neutral-500">{label}</span>
      {children}
    </label>
  );
}

/** Number / label key controls shared by numbered blocks. */
function Numbering({ attrs, set, disabled }: { attrs: { numbered: boolean; labelKey?: string }; set: (a: object) => void; disabled: boolean }) {
  return (
    <div className="flex items-center gap-4">
      <label className="flex items-center gap-1 text-xs text-neutral-600">
        <input type="checkbox" checked={attrs.numbered} disabled={disabled} onChange={(e) => set({ numbered: e.target.checked })} />
        Numbered
      </label>
      <label className="flex flex-1 items-center gap-2 whitespace-nowrap text-xs text-neutral-500">
        Label
        <input
          className={input}
          placeholder="e.g. fig:architecture"
          value={attrs.labelKey ?? ""}
          disabled={disabled}
          onChange={(e) => set({ labelKey: e.target.value || undefined })}
        />
      </label>
    </div>
  );
}

function FigureCard({ block, update, readOnly }: CardProps<"figure">) {
  const titleLocked = useTitleLocked(block);
  const set = (patch: Partial<AttrsOf<"figure">>) => update({ ...block, attrs: { ...block.attrs, ...patch } });
  return (
    <Card block={block} title="Image">
      <div className="mb-2 flex h-24 items-center justify-center rounded border border-dashed border-neutral-300 text-xs text-neutral-400">
        {block.attrs.assetId === "ast_pending" ? "No image yet (upload comes later)" : block.attrs.assetId}
      </div>
      <Row label="Caption">
        <input
          className={input}
          value={plainText(block.attrs.title)}
          disabled={readOnly || titleLocked}
          onChange={(e) => set({ title: fromPlainText(e.target.value, block.attrs.title) })}
        />
      </Row>
      <Row label="Alt text">
        <input className={input} value={block.attrs.alt} disabled={readOnly} onChange={(e) => set({ alt: e.target.value })} />
      </Row>
      <Numbering attrs={block.attrs} set={set} disabled={readOnly} />
    </Card>
  );
}

function cellText(cell: Block): string {
  const p = (cell as { children?: Block[] }).children?.[0];
  return p && p.type === "paragraph" ? plainText(p.text) : "";
}

function withCellText(cell: Block, text: string): Block {
  const children = (cell as { children?: Block[] }).children ?? [];
  const first = children[0];
  const paragraph =
    first && first.type === "paragraph"
      ? { ...first, text: fromPlainText(text, first.text) }
      : ({ id: newBlockId(), type: "paragraph", attrs: {}, text: fromPlainText(text, undefined) } as Block);
  return { ...cell, children: [paragraph, ...children.slice(first?.type === "paragraph" ? 1 : 0)] } as Block;
}

const emptyCell = (): Block =>
  ({ id: newBlockId(), type: "tableCell", attrs: {}, children: [{ id: newBlockId(), type: "paragraph", attrs: {}, text: [] }] }) as Block;

function TableCard({ block, update, readOnly }: CardProps<"table">) {
  const titleLocked = useTitleLocked(block);
  const rows = block.children as (Block & { children: Block[] })[];
  const columns = Math.max(block.attrs.columns, ...rows.map((r) => r.children.length), 1);
  const set = (patch: Partial<AttrsOf<"table">>, children: Block[] = rows) =>
    update({ ...block, attrs: { ...block.attrs, ...patch }, children } as Block);
  const setCell = (r: number, c: number, text: string) =>
    set(
      {},
      rows.map((row, i) =>
        i !== r ? row : ({ ...row, children: row.children.map((cell, j) => (j === c ? withCellText(cell, text) : cell)) } as Block)
      )
    );
  const addRow = () =>
    set({}, [...rows, { id: newBlockId() as BlockId, type: "tableRow", attrs: {}, children: Array.from({ length: columns }, emptyCell) } as Block]);
  const addColumn = () =>
    set({ columns: columns + 1 }, rows.map((row) => ({ ...row, children: [...row.children, emptyCell()] }) as Block));
  const removeRow = () => rows.length > 1 && set({}, rows.slice(0, -1));
  const removeColumn = () =>
    columns > 1 && set({ columns: columns - 1 }, rows.map((row) => ({ ...row, children: row.children.slice(0, columns - 1) }) as Block));

  return (
    <Card block={block} title="Table">
      <Row label="Caption">
        <input
          className={input}
          value={plainText(block.attrs.title)}
          disabled={readOnly || titleLocked}
          onChange={(e) => set({ title: fromPlainText(e.target.value, block.attrs.title) })}
        />
      </Row>
      <table className="mb-2 w-full border-collapse">
        <tbody>
          {rows.map((row, r) => (
            <tr key={row.id}>
              {Array.from({ length: columns }, (_, c) => {
                const cell = row.children[c];
                return (
                  <td key={c} className="border border-neutral-200 p-0">
                    <input
                      className={`w-full px-2 py-1 text-sm outline-none ${r === 0 && block.attrs.header === "firstRow" ? "font-semibold" : ""}`}
                      value={cell ? cellText(cell) : ""}
                      disabled={readOnly || !cell}
                      onChange={(e) => setCell(r, c, e.target.value)}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {!readOnly && (
        <div className="mb-2 flex flex-wrap gap-2 text-xs">
          <button type="button" className="rounded border px-2 py-0.5" onClick={addRow}>+ Row</button>
          <button type="button" className="rounded border px-2 py-0.5" onClick={removeRow}>− Row</button>
          <button type="button" className="rounded border px-2 py-0.5" onClick={addColumn}>+ Column</button>
          <button type="button" className="rounded border px-2 py-0.5" onClick={removeColumn}>− Column</button>
          <label className="ml-auto flex items-center gap-1 text-neutral-600">
            <input
              type="checkbox"
              checked={block.attrs.header === "firstRow"}
              onChange={(e) => set({ header: e.target.checked ? "firstRow" : "none" })}
            />
            Header row
          </label>
        </div>
      )}
      <Numbering attrs={block.attrs} set={set} disabled={readOnly} />
    </Card>
  );
}

function EquationCard({ block, update, readOnly }: CardProps<"equation">) {
  const set = (patch: Partial<AttrsOf<"equation">>) => update({ ...block, attrs: { ...block.attrs, ...patch } });
  return (
    <Card block={block} title="Equation (LaTeX)">
      <textarea
        className={`${input} mb-2 font-mono`}
        rows={2}
        value={block.attrs.latex}
        disabled={readOnly}
        onChange={(e) => set({ latex: e.target.value })}
      />
      <Numbering attrs={block.attrs} set={set} disabled={readOnly} />
    </Card>
  );
}

function CodeCard({ block, update, readOnly }: CardProps<"code">) {
  const set = (patch: Partial<AttrsOf<"code">>) => update({ ...block, attrs: { ...block.attrs, ...patch } });
  return (
    <Card block={block} title="Code">
      <textarea
        className={`${input} mb-2 font-mono`}
        rows={Math.min(12, Math.max(3, block.attrs.code.split("\n").length))}
        value={block.attrs.code}
        disabled={readOnly}
        spellCheck={false}
        onChange={(e) => set({ code: e.target.value })}
      />
      <Row label="Language">
        <input className={input} value={block.attrs.language ?? ""} disabled={readOnly} onChange={(e) => set({ language: e.target.value || undefined })} />
      </Row>
    </Card>
  );
}

function FieldCard({ block, update, readOnly }: CardProps<"field">) {
  const { spec, result } = useEditorEnv();
  const value = result?.fields[block.attrs.fieldKey];
  return (
    <Card block={block} title="Field">
      <Row label="Shows">
        <select
          className={input}
          value={block.attrs.fieldKey}
          disabled={readOnly}
          onChange={(e) => update({ ...block, attrs: { fieldKey: e.target.value } })}
        >
          <option value="">Choose a field…</option>
          {Object.entries(spec.fields).map(([key, f]) => (
            <option key={key} value={key}>
              {f.label}
            </option>
          ))}
        </select>
      </Row>
      <div className="text-xs text-neutral-500">
        Value: {Array.isArray(value) ? plainText(value) : value === undefined || value === "" ? "—" : String(value)} (edit it in Fields)
      </div>
    </Card>
  );
}

function GeneratedCard({ block }: CardProps<"generated">) {
  const { spec } = useEditorEnv();
  const page = spec.generated.find((g) => g.id === block.attrs.generatedId);
  return (
    <Card block={block} title="Generated page">
      <div className="text-neutral-600">{page ? `${page.title} — built from the document; not editable` : block.attrs.generatedId}</div>
    </Card>
  );
}

interface CardProps<T extends Block["type"]> {
  block: Extract<Block, { type: T }>;
  update: (block: Block) => void;
  readOnly: boolean;
}

export function BlockCard({ nodeKey, block }: { nodeKey: NodeKey; block: Block }) {
  const update = useUpdateDecorator(nodeKey);
  const { readOnly } = useEditorEnv();
  const props = { update, readOnly };
  switch (block.type) {
    case "figure":
      return <FigureCard block={block} {...props} />;
    case "table":
      return <TableCard block={block} {...props} />;
    case "equation":
      return <EquationCard block={block} {...props} />;
    case "code":
      return <CodeCard block={block} {...props} />;
    case "field":
      return <FieldCard block={block} {...props} />;
    case "generated":
      return <GeneratedCard block={block} {...props} />;
    default:
      return <Card block={block} title={block.type} />;
  }
}
