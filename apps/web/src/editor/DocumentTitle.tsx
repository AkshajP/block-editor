"use client";

import { useEffect, useRef, useState } from "react";

export interface DocumentTitleProps {
  title: string;
  /** Omitted when the title can't be changed (no document, or no permission). */
  documentId?: string;
  onRenamed: (title: string) => void;
}

/** The document name in the header; click it to rename (Enter saves, Escape cancels). */
export function DocumentTitle({ title, documentId, onRenamed }: DocumentTitleProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);

  if (!documentId) return <h1 className="text-sm font-medium">{title}</h1>;

  const cancel = () => {
    setDraft(title);
    setError(null);
    setEditing(false);
  };

  const commit = async () => {
    const next = draft.trim();
    if (!next) return setError("The name can't be empty");
    if (next === title) return cancel();
    setSaving(true);
    try {
      const res = await fetch(`/api/documents/${documentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: next }),
      });
      if (!res.ok) {
        const detail = (await res.json().catch(() => null))?.error;
        return setError(detail ?? "Couldn't rename");
      }
      onRenamed((await res.json()).title ?? next);
      setError(null);
      setEditing(false);
    } catch {
      setError("Couldn't rename");
    } finally {
      setSaving(false);
    }
  };

  if (!editing)
    return (
      <h1 className="text-sm font-medium">
        <button
          type="button"
          className="rounded px-1 py-0.5 text-left hover:bg-neutral-100"
          title="Rename"
          onClick={() => {
            setDraft(title);
            setEditing(true);
          }}
        >
          {title}
        </button>
      </h1>
    );

  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void commit();
      }}
    >
      <input
        ref={input}
        className="h-7 w-64 rounded border border-neutral-300 px-1 text-sm font-medium"
        value={draft}
        disabled={saving}
        aria-label="Document name"
        aria-invalid={!!error}
        onChange={(e) => {
          setDraft(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") cancel();
        }}
      />
      <button type="submit" className="rounded border px-2 py-0.5 text-xs disabled:opacity-40" disabled={saving}>
        {saving ? "Saving…" : "Save"}
      </button>
      <button type="button" className="rounded border px-2 py-0.5 text-xs" disabled={saving} onClick={cancel}>
        Cancel
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </form>
  );
}
