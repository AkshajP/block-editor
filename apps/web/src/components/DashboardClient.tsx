"use client";

import { formatDistanceToNow } from "date-fns";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { signOutAction } from "@/app/actions/auth";
import { type TemplateChoice, TemplatePicker, useTemplates } from "@/components/TemplatePicker";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Document {
  id: string;
  title: string;
  status: string;
  updatedAt: string;
  createdByName: string;
}

interface Props {
  user: { displayName: string; email: string };
  documents: Document[];
}

export default function DashboardClient({
  user,
  documents: initialDocs,
}: Props) {
  const router = useRouter();
  const [documents, setDocuments] = useState(initialDocs);
  const [creating, setCreating] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [choice, setChoice] = useState<TemplateChoice | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const { templates, error: templatesError } = useTemplates(dialogOpen);
  const selected = choice ?? (templates?.[0] ? { templateId: templates[0].templateId, version: templates[0].versions[0] } : null);

  async function createDocument() {
    if (!selected) return;
    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch("/api/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...selected, ...(title.trim() ? { title: title.trim() } : {}) }),
      });
      if (!res.ok) {
        setCreateError((await res.json().catch(() => null))?.error ?? "The document couldn't be created.");
        return;
      }
      const doc = await res.json();
      router.push(`/documents/${doc.id}`);
    } finally {
      setCreating(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50">
      <header className="border-b bg-white px-6 py-4 flex justify-between items-center">
        <h1 className="text-xl font-semibold text-slate-900">Block Editor</h1>
        <div className="flex items-center gap-4">
          <Link href="/templates" className="text-sm text-slate-600 hover:text-slate-900">
            Templates
          </Link>
          <span className="text-sm text-slate-600">{user.displayName}</span>
          <form action={signOutAction}>
            <button
              type="submit"
              className="text-sm text-slate-500 hover:text-slate-700"
            >
              Sign out
            </button>
          </form>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-6 py-10">
        <div className="flex items-center justify-between mb-8">
          <h2 className="text-2xl font-bold text-slate-900">My Documents</h2>
          <button
            onClick={() => setDialogOpen(true)}
            className="bg-slate-900 text-white px-4 py-2 rounded-md text-sm hover:bg-slate-700 disabled:opacity-50"
          >
            New Document
          </button>
        </div>

        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent className="max-h-[85vh] overflow-y-auto" data-new-document-dialog="">
            <DialogHeader>
              <DialogTitle>New document</DialogTitle>
              <DialogDescription>The template decides how the document looks, numbers and prints. You can change it later.</DialogDescription>
            </DialogHeader>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-slate-600">Name</span>
              <input
                className="rounded-md border border-slate-300 px-2 py-1.5"
                placeholder="Untitled Document"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            {templatesError ? (
              <p className="text-sm text-red-600">{templatesError}</p>
            ) : templates ? (
              <TemplatePicker templates={templates} value={selected} onChange={setChoice} />
            ) : (
              <p className="text-sm text-slate-500">Loading templates…</p>
            )}
            {createError && <p className="text-sm text-red-600" role="alert">{createError}</p>}
            <DialogFooter>
              <button type="button" className="rounded-md border px-4 py-2 text-sm" onClick={() => setDialogOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                onClick={createDocument}
                disabled={creating || !selected}
                className="bg-slate-900 text-white px-4 py-2 rounded-md text-sm hover:bg-slate-700 disabled:opacity-50"
              >
                {creating ? "Creating…" : "Create"}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {documents.length === 0 ? (
          <div className="text-center py-20 text-slate-400">
            <p>No documents yet. Create one to get started.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {documents.map((doc) => (
              <div
                key={doc.id}
                onClick={() => router.push(`/documents/${doc.id}`)}
                className="cursor-pointer bg-white rounded-lg border p-5 hover:shadow-md transition-shadow"
              >
                <h3 className="font-semibold text-slate-900 truncate">
                  {doc.title}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  by {doc.createdByName}
                </p>
                <div className="flex items-center justify-between mt-4">
                  <span
                    className={`text-xs px-2 py-0.5 rounded-full ${
                      doc.status === "PUBLISHED"
                        ? "bg-green-100 text-green-700"
                        : doc.status === "ARCHIVED"
                          ? "bg-slate-100 text-slate-500"
                          : "bg-yellow-100 text-yellow-700"
                    }`}
                  >
                    {doc.status}
                  </span>
                  <span className="text-xs text-slate-400">
                    {formatDistanceToNow(new Date(doc.updatedAt), {
                      addSuffix: true,
                    })}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
