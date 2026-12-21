import { prisma } from "@block-editor/db";
import type { TemplateSpec } from "@block-editor/template";
import { notFound, redirect } from "next/navigation";

import { activeWorkspaceIds } from "@/lib/templates";
import { currentUser, findParent, templateAccess } from "@/lib/templateStudio";
import { type ParentOption, TemplateStudio } from "@/templates/TemplateStudio";

// The template studio for one template version (default: its draft, else
// the latest version).
export default async function TemplateStudioPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ v?: string }> }) {
  const { id } = await params;
  const { v } = await searchParams;
  const user = await currentUser();
  if (!user) redirect("/api/auth/signin");

  const template = await prisma.template.findUnique({
    where: { id },
    include: {
      createdBy: { select: { displayName: true } },
      workspace: { select: { name: true } },
      versions: { orderBy: { version: "desc" }, include: { _count: { select: { documents: true } } } },
    },
  });
  if (!template) notFound();
  const access = await templateAccess(user.id, template);
  if (!access.canView) notFound();

  const wanted = v ? Number(v) : (template.versions.find((x) => x.status === "DRAFT") ?? template.versions[0])?.version;
  const row = template.versions.find((x) => x.version === wanted);
  if (!row) notFound();

  const spec = row.spec as unknown as TemplateSpec;
  const { parent } = await findParent(spec, template.workspaceId);

  const workspaceIds = await activeWorkspaceIds(user.id);
  const candidates = await prisma.template.findMany({
    where: { id: { not: id }, OR: [{ workspaceId: null }, { workspaceId: { in: workspaceIds } }] },
    include: { versions: { where: { status: "PUBLISHED" }, select: { version: true }, orderBy: { version: "desc" } } },
    orderBy: [{ workspaceId: "asc" }, { name: "asc" }],
  });
  const parents: ParentOption[] = candidates
    .filter((t) => t.versions.length > 0)
    .map((t) => ({ templateId: t.id, slug: t.slug, name: t.name, versions: t.versions.map((x) => x.version), system: t.workspaceId === null }));

  return (
    <TemplateStudio
      key={`${id}@${row.version}:${row.status}`}
      template={{
        id: template.id,
        slug: template.slug,
        name: template.name,
        description: template.description,
        workspaceName: template.workspace?.name ?? null,
        createdBy: template.createdBy.displayName,
      }}
      versions={template.versions.map((x) => ({
        version: x.version,
        status: x.status,
        documents: x._count.documents,
        createdAt: x.createdAt.toISOString(),
        publishedAt: x.publishedAt?.toISOString() ?? null,
      }))}
      version={row.version}
      status={row.status}
      spec={spec}
      parentFlat={(parent?.flatSpec ?? null) as TemplateSpec | null}
      canEdit={access.canEdit}
      parents={parents}
      persist
    />
  );
}
