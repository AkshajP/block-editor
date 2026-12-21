import { prisma } from "@block-editor/db";
import { redirect } from "next/navigation";

import { activeWorkspaceIds } from "@/lib/templates";
import { authoringWorkspaces, currentUser, templateAccess } from "@/lib/templateStudio";
import { type TemplateRow,TemplatesList } from "@/templates/TemplatesList";

// Templates the user can see: system templates and their workspaces'.
export default async function TemplatesPage() {
  const user = await currentUser();
  if (!user) redirect("/api/auth/signin");

  const workspaceIds = await activeWorkspaceIds(user.id);
  const templates = await prisma.template.findMany({
    where: { OR: [{ workspaceId: null }, { workspaceId: { in: workspaceIds } }] },
    include: {
      workspace: { select: { name: true } },
      createdBy: { select: { displayName: true } },
      versions: { orderBy: { version: "desc" }, include: { _count: { select: { documents: true } } } },
    },
    orderBy: [{ workspaceId: "asc" }, { name: "asc" }],
  });

  const rows: TemplateRow[] = [];
  for (const t of templates) {
    const access = await templateAccess(user.id, t);
    // Drafts of templates the user can't edit aren't theirs to see.
    const versions = t.versions.filter((v) => v.status !== "DRAFT" || access.canEdit);
    if (!versions.length) continue;
    rows.push({
      id: t.id,
      slug: t.slug,
      name: t.name,
      description: t.description,
      workspaceName: t.workspace?.name ?? null,
      createdBy: t.createdBy.displayName,
      canEdit: access.canEdit,
      extendsSlug: (versions[0].spec as { extends?: { id: string; version: number } | null }).extends?.id ?? null,
      versions: versions.map((v) => ({ version: v.version, status: v.status, documents: v._count.documents })),
    });
  }

  return <TemplatesList templates={rows} workspaces={await authoringWorkspaces(user.id)} />;
}
