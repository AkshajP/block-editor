"use client";

import { FileStack, GitBranch, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import { Field, Select, TextInput } from "./controls";
import { slugify } from "./model";

export interface TemplateRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  workspaceName: string | null;
  createdBy: string;
  canEdit: boolean;
  extendsSlug: string | null;
  versions: { version: number; status: "DRAFT" | "PUBLISHED" | "DEPRECATED"; documents: number }[];
}

const STATUS: Record<string, string> = {
  DRAFT: "border-violet-200 bg-violet-50 text-violet-700",
  PUBLISHED: "border-emerald-200 bg-emerald-50 text-emerald-700",
  DEPRECATED: "border-red-200 bg-red-50 text-red-700",
};

export function TemplatesList({ templates, workspaces }: { templates: TemplateRow[]; workspaces: { id: string; name: string }[] }) {
  const [creating, setCreating] = useState<{ base?: string } | null>(null);
  const system = templates.filter((t) => !t.workspaceName);
  const mine = templates.filter((t) => t.workspaceName);

  return (
    <main className="min-h-screen bg-neutral-50">
      <header className="flex items-center gap-4 border-b bg-white px-6 py-3">
        <FileStack className="size-5 text-blue-700" />
        <h1 className="text-lg font-semibold">Template Studio</h1>
        <Link href="/" className="ml-auto text-sm text-neutral-500 hover:text-neutral-800">
          ← Documents
        </Link>
      </header>
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-8">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold">Templates</h2>
            <p className="text-sm text-neutral-500">Templates decide how documents look and print. Authors only write content.</p>
          </div>
          {workspaces.length > 0 && (
            <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-600 px-3.5 text-sm font-medium text-white hover:bg-blue-700" onClick={() => setCreating({})} data-new-template="">
              <Plus className="size-4" /> New template
            </button>
          )}
        </div>
        <Grid title="Workspace templates" rows={mine} empty={workspaces.length ? "No workspace templates yet. Start one from a system template." : "No workspace templates."} />
        <Grid title="System templates" rows={system} onDerive={workspaces.length ? (id) => setCreating({ base: id }) : undefined} />
      </div>
      {creating && <NewTemplateDialog templates={templates} workspaces={workspaces} initialBase={creating.base} onClose={() => setCreating(null)} />}
    </main>
  );
}

function Grid({ title, rows, empty, onDerive }: { title: string; rows: TemplateRow[]; empty?: string; onDerive?: (id: string) => void }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-neutral-500 uppercase">{title}</h3>
      {rows.length === 0 && <p className="rounded-lg border border-dashed bg-white p-6 text-center text-sm text-neutral-500">{empty}</p>}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {rows.map((t) => {
          const latest = t.versions[0];
          const docs = t.versions.reduce((n, v) => n + v.documents, 0);
          return (
            <div key={t.id} className="flex flex-col gap-2 rounded-lg border bg-white p-4 hover:border-blue-300" data-template-card={t.slug}>
              <Link href={`/templates/${t.id}`} className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-semibold">{t.name}</span>
                  <Badge variant="outline" className={cn("text-[10px]", STATUS[latest.status])}>
                    v{latest.version} {latest.status.toLowerCase()}
                  </Badge>
                </div>
                <span className="font-mono text-xs text-neutral-500">{t.slug}</span>
                {t.description && <p className="line-clamp-2 text-sm text-neutral-600">{t.description}</p>}
              </Link>
              <div className="mt-auto flex items-center gap-3 pt-1 text-xs text-neutral-500">
                {t.extendsSlug && (
                  <span className="flex items-center gap-1">
                    <GitBranch className="size-3" /> {t.extendsSlug}
                  </span>
                )}
                <span>
                  {t.versions.length} version{t.versions.length === 1 ? "" : "s"}
                </span>
                <span>
                  {docs} document{docs === 1 ? "" : "s"}
                </span>
                {onDerive && (
                  <button type="button" className="ml-auto text-blue-700 hover:underline" onClick={() => onDerive(t.id)}>
                    Customise…
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function NewTemplateDialog({ templates, workspaces, initialBase, onClose }: { templates: TemplateRow[]; workspaces: { id: string; name: string }[]; initialBase?: string; onClose: () => void }) {
  const router = useRouter();
  const bases = templates.flatMap((t) => t.versions.filter((v) => v.status === "PUBLISHED").map((v) => ({ value: `${t.id}@${v.version}`, label: `${t.name} v${v.version}${t.workspaceName ? "" : " (system)"}` })));
  const [base, setBase] = useState<string | undefined>(bases.find((b) => b.value.startsWith(`${initialBase}@`))?.value ?? bases[0]?.value);
  const [mode, setMode] = useState<"extend" | "copy">("extend");
  const [name, setName] = useState("");
  const [slug, setSlug] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [workspaceId, setWorkspaceId] = useState(workspaces[0]?.id);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (!base) return;
    const [templateId, version] = base.split("@");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, slug: slug ?? slugify(name), description, workspaceId, mode, base: { templateId, version: Number(version) } }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) return setError(body?.error ?? "The template couldn't be created.");
      router.push(`/templates/${body.id}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New template</DialogTitle>
          <DialogDescription>Templates start from a published one. You get a draft v1 to edit, preview and publish.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <Field label="Name" required>
            <TextInput value={name} placeholder="Book Report" onChange={setName} aria-label="Template name" />
          </Field>
          <Field label="Slug" hint="Used when other templates extend this one">
            <TextInput value={slug ?? slugify(name)} placeholder="book-report" onChange={(s) => setSlug(s)} aria-label="Slug" />
          </Field>
          <Field label="Description">
            <TextInput value={description} onChange={setDescription} />
          </Field>
          <Field label="Start from" required>
            <Select value={base} options={bases} onChange={setBase} aria-label="Base template" />
          </Field>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="How to start">
            {(
              [
                ["extend", "Extend it", "Inherit its styles, rules and fields; override only what differs. Recommended."],
                ["copy", "Copy it", "Start from a full copy of its own spec."],
              ] as const
            ).map(([value, title, text]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={mode === value}
                className={cn("flex flex-col gap-1 rounded-lg border p-3 text-left", mode === value ? "border-blue-500 bg-blue-50 ring-1 ring-blue-500" : "hover:bg-neutral-50")}
                onClick={() => setMode(value)}
              >
                <span className="text-sm font-medium">{title}</span>
                <span className="text-xs text-neutral-600">{text}</span>
              </button>
            ))}
          </div>
          {workspaces.length > 1 && (
            <Field label="Workspace">
              <Select value={workspaceId} options={workspaces.map((w) => ({ value: w.id, label: w.name }))} onChange={(w) => w && setWorkspaceId(w)} />
            </Field>
          )}
          {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
        </div>
        <DialogFooter>
          <button type="button" className="h-9 rounded-md border px-3 text-sm" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="h-9 rounded-md bg-blue-600 px-3 text-sm font-medium text-white disabled:opacity-50" disabled={!name.trim() || !base || busy} onClick={() => void create()} data-create-template="">
            {busy ? "Creating…" : "Create draft"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
