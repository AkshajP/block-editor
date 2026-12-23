"use client";

import { useState } from "react";

import { type TemplateChoice, TemplatePicker, useTemplates } from "@/components/TemplatePicker";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface SwitchSummary {
  templateName: string;
  templateVersion: number;
  movedRegions: { from: string; to: string; blocks: number }[];
  skeletonAdded: string[];
  skeletonAdopted: string[];
  droppedFields: string[];
  /** Sections whose level means another type under the new template. */
  retypedSections?: { from: string; to: string; count: number }[];
}

/** "Chapter" → "Chapters" for a count other than one. */
function plural(label: string, count: number): string {
  return count === 1 ? label : `${label}s`;
}

/**
 * Switch the document's template: pick one, review what the switch does
 * (a dry run on the server), then apply it and reload. Pending edits are
 * saved first, so the switch works on the latest content.
 */
export function ChangeTemplateDialog({
  open,
  onOpenChange,
  documentId,
  current,
  prepare,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  documentId: string;
  current: TemplateChoice;
  /** Save pending edits; the content version to switch from, or null if
   * the document changed elsewhere. */
  prepare: () => Promise<string | null>;
}) {
  const { templates, error: loadError } = useTemplates(open);
  const [choice, setChoice] = useState<TemplateChoice | null>(null);
  const [summary, setSummary] = useState<SwitchSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unchanged = !choice || (choice.templateId === current.templateId && choice.version === current.version);

  const close = (next: boolean) => {
    if (!next) {
      setChoice(null);
      setSummary(null);
      setError(null);
    }
    onOpenChange(next);
  };

  const run = async (dryRun: boolean) => {
    if (!choice) return;
    setBusy(true);
    setError(null);
    try {
      const expectedContentVersion = await prepare();
      if (expectedContentVersion === null) return setError("This document was changed somewhere else. Reload before switching.");
      const res = await fetch(`/api/documents/${documentId}/template`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...choice, expectedContentVersion, dryRun }),
      });
      const body = await res.json().catch(() => null);
      if (res.status === 409) return setError("This document was changed somewhere else. Reload before switching.");
      if (!res.ok) return setError(body?.error ?? "The template couldn't be changed.");
      if (dryRun) setSummary(body);
      else window.location.reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[85vh] overflow-y-auto" data-change-template-dialog="">
        <DialogHeader>
          <DialogTitle>Change template</DialogTitle>
          <DialogDescription>
            Your content stays; the new template decides how it looks, numbers and prints. Content moves to the new template’s matching
            sections.
          </DialogDescription>
        </DialogHeader>

        {summary ? (
          <div className="flex flex-col gap-2 text-sm" data-switch-summary="">
            <p>
              Switch to <strong>{summary.templateName}</strong> v{summary.templateVersion}:
            </p>
            <ul className="list-disc space-y-1 pl-5 text-neutral-700">
              {summary.movedRegions.map((m) => (
                <li key={m.from}>
                  {m.blocks} block{m.blocks === 1 ? "" : "s"} from “{m.from}” move to “{m.to}”.
                </li>
              ))}
              {summary.skeletonAdded.length > 0 && <li>Adds the template’s required sections: {summary.skeletonAdded.join(", ")}.</li>}
              {summary.skeletonAdopted.length > 0 && <li>Locks your existing sections: {summary.skeletonAdopted.join(", ")}.</li>}
              {summary.retypedSections?.map((r) => (
                <li key={`${r.from}>${r.to}`} className="text-amber-800" data-retyped-sections="">
                  {r.count} {plural(r.from, r.count)} become {plural(r.to, r.count)}: this template reads heading levels differently.
                </li>
              ))}
              {summary.droppedFields.length > 0 ? (
                <li className="text-amber-800" data-dropped-fields="">
                  Clears fields the new template doesn’t have: {summary.droppedFields.join(", ")}.
                </li>
              ) : (
                <li>Keeps all field values.</li>
              )}
            </ul>
          </div>
        ) : loadError ? (
          <p className="text-sm text-red-600">{loadError}</p>
        ) : templates ? (
          <TemplatePicker templates={templates} value={choice ?? current} current={current} onChange={setChoice} />
        ) : (
          <p className="text-sm text-neutral-500">Loading templates…</p>
        )}

        {error && (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          {summary ? (
            <>
              <button type="button" className="rounded-md border px-4 py-2 text-sm" disabled={busy} onClick={() => setSummary(null)}>
                Back
              </button>
              <button
                type="button"
                className="rounded-md bg-neutral-900 px-4 py-2 text-sm text-white disabled:opacity-50"
                disabled={busy}
                onClick={() => run(false)}
              >
                {busy ? "Switching…" : "Switch template"}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="rounded-md border px-4 py-2 text-sm" onClick={() => close(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="rounded-md bg-neutral-900 px-4 py-2 text-sm text-white disabled:opacity-50"
                disabled={busy || unchanged}
                onClick={() => run(true)}
              >
                {busy ? "Checking…" : "Review"}
              </button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
