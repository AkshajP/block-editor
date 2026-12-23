"use client";

import type { Block } from "@block-editor/doc-model";
import type { NodeKey } from "lexical";
import { useRef, useState } from "react";

import { assetUrl, IMAGE_ACCEPT, uploadAsset } from "@/lib/assetClient";
import { cn } from "@/lib/utils";

import { type AttrsOf, Card, type CardProps, input, Numbering, Row, useTitleLocked } from "./cards";
import { useEditorEnv } from "./context";
import { useUpdateDecorator } from "./nodes";
import { fromPlainText, plainText } from "./plain";
import { TableCard } from "./table/TableCard";

function FigureCard({ block, update, readOnly }: CardProps<"figure">) {
  const titleLocked = useTitleLocked(block);
  const { assetOwner } = useEditorEnv();
  const set = (patch: Partial<AttrsOf<"figure">>) => update({ ...block, attrs: { ...block.attrs, ...patch } });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const src = assetUrl(block.attrs.assetId);
  const upload = async (file: File | undefined) => {
    if (!file || readOnly) return;
    setBusy(true);
    setError(null);
    try {
      set({ assetId: (await uploadAsset(file, assetOwner)) as AttrsOf<"figure">["assetId"] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card block={block} title="Image">
      <div
        className={cn(
          "relative mb-2 flex min-h-24 items-center justify-center overflow-hidden rounded border border-dashed text-xs text-neutral-500",
          over ? "border-blue-500 bg-blue-50" : "border-neutral-300 bg-white"
        )}
        onDragOver={(e) => {
          if (readOnly) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          void upload(e.dataTransfer.files[0]);
        }}
        data-figure-drop=""
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={block.attrs.alt} className="max-h-56 max-w-full object-contain" data-figure-image="" />
        ) : (
          <span className="px-3 py-6 text-center">{busy ? "Uploading…" : readOnly ? "No image" : "Drop an image here, or choose one"}</span>
        )}
        {!readOnly && (
          <button
            type="button"
            className="absolute right-1.5 bottom-1.5 rounded border border-neutral-300 bg-white/90 px-2 py-0.5 text-xs text-neutral-700 hover:bg-white disabled:opacity-50"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
          >
            {busy ? "Uploading…" : src ? "Replace image" : "Choose image"}
          </button>
        )}
        <input
          ref={fileInput}
          type="file"
          accept={IMAGE_ACCEPT}
          className="hidden"
          data-figure-upload=""
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {error && <p className="mb-2 text-xs text-red-600" role="alert">{error}</p>}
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
