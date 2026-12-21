import { prisma } from "@block-editor/db";
import type { TemplateSpec } from "@block-editor/template";
import { NextResponse } from "next/server";

import { currentUser, derivedColumns, templateAccess } from "@/lib/templateStudio";

/**
 * Start a new draft version, copied from an existing version (default: the
 * latest). A template has at most one draft at a time.
 *
 * Body: { from?: number }.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not authenticated" }, { status: 401 });
  const template = await prisma.template.findUnique({ where: { id }, include: { versions: { orderBy: { version: "desc" } } } });
  if (!template) return NextResponse.json({ error: "template not found" }, { status: 404 });
  const access = await templateAccess(user.id, template);
  if (!access.canView) return NextResponse.json({ error: "template not found" }, { status: 404 });
  if (!access.canEdit) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const draft = template.versions.find((v) => v.status === "DRAFT");
  if (draft) return NextResponse.json({ error: `v${draft.version} is already a draft`, version: draft.version }, { status: 409 });

  const body = await request.json().catch(() => ({}));
  const from = Number.isInteger(body?.from) ? template.versions.find((v) => v.version === body.from) : template.versions[0];
  if (!from) return NextResponse.json({ error: "version to copy not found" }, { status: 404 });

  const derived = await derivedColumns(from.spec as unknown as TemplateSpec, template.workspaceId);
  if (!derived.ok) return NextResponse.json({ error: derived.error }, { status: 400 });
  const version = (template.versions[0]?.version ?? 0) + 1;
  await prisma.templateVersion.create({
    data: { templateId: id, version, status: "DRAFT", createdById: user.id, ...derived.data },
  });
  return NextResponse.json({ version }, { status: 201 });
}
