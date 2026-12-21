import { prisma } from "@block-editor/db";
import type { TemplateSpec } from "@block-editor/template";
import { NextResponse } from "next/server";

import { currentUser, derivedColumns, loadVersion } from "@/lib/templateStudio";
import { specIssues } from "@/templates/model";

/** Publish a draft: the flattened spec must pass schema and publish
 * validation. Published versions are immutable (DB trigger). */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string; version: string }> }) {
  const { id, version } = await params;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not authenticated" }, { status: 401 });
  const found = await loadVersion(id, Number(version), user.id);
  if (!found) return NextResponse.json({ error: "template version not found" }, { status: 404 });
  if (!found.access.canEdit) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (found.row.status !== "DRAFT") return NextResponse.json({ error: "only drafts can be published" }, { status: 409 });

  // Re-derive: the parent is published, so this is what documents will get.
  const derived = await derivedColumns(found.row.spec as unknown as TemplateSpec, found.row.template.workspaceId);
  if (!derived.ok) return NextResponse.json({ error: derived.error }, { status: 400 });
  const issues = specIssues(derived.flatSpec);
  if (issues.length) return NextResponse.json({ error: "the template isn't valid", details: issues.map((i) => i.message) }, { status: 400 });

  const published = await prisma.templateVersion.update({
    where: { templateId_version: { templateId: id, version: found.row.version } },
    data: { ...derived.data, status: "PUBLISHED", publishedAt: new Date() },
  });
  return NextResponse.json({ version: published.version, status: published.status, specHash: published.specHash });
}
