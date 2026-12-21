import { auth } from "@block-editor/auth";
import { prisma } from "@block-editor/db";
import type { TemplateSpec } from "@block-editor/template";
import { NextResponse } from "next/server";

import { activeWorkspaceIds, availableTemplates, publishedVersion } from "@/lib/templates";
import { authoringWorkspaces, currentUser, derivedColumns } from "@/lib/templateStudio";
import { childSpec, slugify } from "@/templates/model";

/** Templates the user can create a document with or switch one to:
 * system templates and their workspaces', published versions only. */
export async function GET() {
  const session = await auth();
  if (!session?.user?.keycloakSub) return NextResponse.json({ error: "not authenticated" }, { status: 401 });
  const user = await prisma.user.findUnique({ where: { keycloakSub: session.user.keycloakSub } });
  if (!user) return NextResponse.json({ error: "user not found" }, { status: 404 });

  return NextResponse.json(await availableTemplates(await activeWorkspaceIds(user.id)));
}

/**
 * Create a workspace template with a draft v1, based on a published
 * version. `mode: "extend"` makes the draft a child of the base (it
 * inherits every keyed table); `"copy"` duplicates the base's own spec.
 *
 * Body: { name, slug?, description?, workspaceId?, base: { templateId, version }, mode }.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not authenticated" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const slug = typeof body?.slug === "string" && body.slug.trim() ? body.slug.trim() : slugify(name);
  const mode = body?.mode === "copy" ? "copy" : "extend";
  if (!name) return NextResponse.json({ error: "name is required" }, { status: 400 });
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) return NextResponse.json({ error: "slug must be lowercase letters, digits and dashes" }, { status: 400 });
  if (typeof body?.base?.templateId !== "string" || !Number.isInteger(body?.base?.version))
    return NextResponse.json({ error: "base { templateId, version } is required" }, { status: 400 });

  const workspaces = await authoringWorkspaces(user.id);
  const workspace = workspaces.find((w) => w.id === body.workspaceId) ?? (body.workspaceId ? undefined : workspaces[0]);
  if (!workspace) return NextResponse.json({ error: "you can't create templates in this workspace" }, { status: 403 });

  const base = await publishedVersion(body.base.templateId, body.base.version, await activeWorkspaceIds(user.id));
  if (!base) return NextResponse.json({ error: "base template version not found or not published" }, { status: 404 });
  if (await prisma.template.findFirst({ where: { workspaceId: workspace.id, slug } }))
    return NextResponse.json({ error: `a template with slug "${slug}" already exists in this workspace` }, { status: 409 });

  const spec =
    mode === "extend"
      ? childSpec({ id: base.template.slug, version: base.version }, base.flatSpec as unknown as TemplateSpec)
      : (base.spec as unknown as TemplateSpec);
  const derived = await derivedColumns(spec, workspace.id);
  if (!derived.ok) return NextResponse.json({ error: derived.error }, { status: 400 });

  const template = await prisma.template.create({
    data: {
      workspaceId: workspace.id,
      slug,
      name,
      description: typeof body.description === "string" && body.description.trim() ? body.description.trim() : null,
      createdById: user.id,
      versions: { create: { version: 1, status: "DRAFT", createdById: user.id, ...derived.data } },
    },
  });
  return NextResponse.json({ id: template.id, slug: template.slug, version: 1 }, { status: 201 });
}
