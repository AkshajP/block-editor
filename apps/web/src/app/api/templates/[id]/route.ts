import { getUserWorkspacePermissions, TemplatePolicy } from "@block-editor/authz";
import { prisma } from "@block-editor/db";
import { NextResponse } from "next/server";

import { currentUser, templateAccess } from "@/lib/templateStudio";

/** Rename a workspace template or change its description. Body: { name?, description? }. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not authenticated" }, { status: 401 });
  const template = await prisma.template.findUnique({ where: { id } });
  if (!template) return NextResponse.json({ error: "template not found" }, { status: 404 });
  const access = await templateAccess(user.id, template);
  if (!access.canView) return NextResponse.json({ error: "template not found" }, { status: 404 });
  if (!access.canEdit) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const body = await request.json().catch(() => null);
  const data: { name?: string; description?: string | null } = {};
  if (body?.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) return NextResponse.json({ error: "name can't be empty" }, { status: 400 });
    data.name = body.name.trim();
  }
  if (body?.description !== undefined) {
    if (body.description !== null && typeof body.description !== "string")
      return NextResponse.json({ error: "description must be a string" }, { status: 400 });
    data.description = body.description?.trim() || null;
  }
  const updated = await prisma.template.update({ where: { id }, data });
  return NextResponse.json({ id: updated.id, name: updated.name, description: updated.description });
}

/** Delete a workspace template, all its versions included, when no
 * document is bound to any of them. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not authenticated" }, { status: 401 });
  const template = await prisma.template.findUnique({ where: { id } });
  if (!template) return NextResponse.json({ error: "template not found" }, { status: 404 });
  const access = await templateAccess(user.id, template);
  if (!access.canView) return NextResponse.json({ error: "template not found" }, { status: 404 });
  if (template.workspaceId === null || !TemplatePolicy.canDelete(user, await getUserWorkspacePermissions(user.id, template.workspaceId), template))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const bound = await prisma.document.count({ where: { templateId: id } });
  if (bound > 0) return NextResponse.json({ error: `${bound} document${bound === 1 ? " uses" : "s use"} this template` }, { status: 409 });
  const children = await prisma.templateVersion.count({ where: { extendsId: id } });
  if (children > 0) return NextResponse.json({ error: "other templates extend this one" }, { status: 409 });
  await prisma.template.delete({ where: { id } });
  return NextResponse.json({ deleted: true });
}
