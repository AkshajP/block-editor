import { prisma } from "@block-editor/db";
import { NextResponse } from "next/server";

import { currentUser, derivedColumns, draftSpecOf, loadVersion } from "@/lib/templateStudio";

type Params = { params: Promise<{ id: string; version: string }> };

/** A version's own and flattened spec (the studio loads a new parent's
 * flattened spec through this). */
export async function GET(_request: Request, { params }: Params) {
  const { id, version } = await params;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not authenticated" }, { status: 401 });
  const found = await loadVersion(id, Number(version), user.id);
  if (!found) return NextResponse.json({ error: "template version not found" }, { status: 404 });
  const { row } = found;
  return NextResponse.json({
    templateId: row.templateId,
    slug: row.template.slug,
    name: row.template.name,
    version: row.version,
    status: row.status,
    spec: row.spec,
    flatSpec: row.flatSpec,
  });
}

/** Save a draft's spec. Drafts may be incomplete or invalid; only the
 * parent it extends must exist. Body: { spec }. */
export async function PUT(request: Request, { params }: Params) {
  const { id, version } = await params;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not authenticated" }, { status: 401 });
  const found = await loadVersion(id, Number(version), user.id);
  if (!found) return NextResponse.json({ error: "template version not found" }, { status: 404 });
  if (!found.access.canEdit) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (found.row.status !== "DRAFT") return NextResponse.json({ error: "only drafts can be edited; start a new version" }, { status: 409 });

  const spec = draftSpecOf(await request.json().catch(() => null));
  if (!spec) return NextResponse.json({ error: "spec must be an object with specVersion 1" }, { status: 400 });
  const derived = await derivedColumns(spec, found.row.template.workspaceId);
  if (!derived.ok) return NextResponse.json({ error: derived.error }, { status: 400 });

  await prisma.templateVersion.update({
    where: { templateId_version: { templateId: id, version: found.row.version } },
    data: derived.data,
  });
  return NextResponse.json({ version: found.row.version, specHash: derived.data.specHash });
}

/** Discard a draft. */
export async function DELETE(_request: Request, { params }: Params) {
  const { id, version } = await params;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not authenticated" }, { status: 401 });
  const found = await loadVersion(id, Number(version), user.id);
  if (!found) return NextResponse.json({ error: "template version not found" }, { status: 404 });
  if (!found.access.canEdit) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (found.row.status !== "DRAFT") return NextResponse.json({ error: "only drafts can be discarded" }, { status: 409 });

  const others = await prisma.templateVersion.count({ where: { templateId: id, version: { not: found.row.version } } });
  // A template's only version: discarding it removes the template.
  if (others === 0) await prisma.template.delete({ where: { id } });
  else await prisma.templateVersion.delete({ where: { templateId_version: { templateId: id, version: found.row.version } } });
  return NextResponse.json({ deleted: true, templateDeleted: others === 0 });
}
