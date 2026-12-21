import { prisma } from "@block-editor/db";
import { type BlockId, type ContentDoc, emptyContentDoc } from "@block-editor/doc-model";
import { listMacros } from "@block-editor/macros";
import { provisionSkeleton, type TemplateSpec } from "@block-editor/template";
import { randomUUID } from "crypto";

export interface AvailableTemplate {
  templateId: string;
  slug: string;
  name: string;
  description: string | null;
  /** Published versions, newest first. */
  versions: number[];
}

/** Templates a user may bind a document to: system templates and those of
 * their workspaces, with their published versions. */
export async function availableTemplates(workspaceIds: string[]): Promise<AvailableTemplate[]> {
  const templates = await prisma.template.findMany({
    where: { OR: [{ workspaceId: null }, { workspaceId: { in: workspaceIds } }] },
    include: { versions: { where: { status: "PUBLISHED" }, select: { version: true }, orderBy: { version: "desc" } } },
    orderBy: [{ workspaceId: "asc" }, { name: "asc" }],
  });
  return templates
    .filter((t) => t.versions.length > 0)
    .map((t) => ({
      templateId: t.id,
      slug: t.slug,
      name: t.name,
      description: t.description,
      versions: t.versions.map((v) => v.version),
    }));
}

/** A published template version the user may use, or null. */
export async function publishedVersion(templateId: string, version: number, workspaceIds: string[]) {
  const found = await prisma.templateVersion.findUnique({
    where: { templateId_version: { templateId, version } },
    include: { template: true },
  });
  if (!found || found.status !== "PUBLISHED") return null;
  const { workspaceId } = found.template;
  if (workspaceId !== null && !workspaceIds.includes(workspaceId)) return null;
  return found;
}

export async function activeWorkspaceIds(userId: string): Promise<string[]> {
  const memberships = await prisma.workspaceMember.findMany({ where: { userId, isActive: true }, select: { workspaceId: true } });
  return memberships.map((m) => m.workspaceId);
}

export function newBlockId(): BlockId {
  return `blk_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

/** A new document's content: the template's locked skeleton, provisioned
 * on the server before anyone opens the document. */
export function provisionedContent(flatSpec: TemplateSpec, content: ContentDoc = emptyContentDoc()) {
  return provisionSkeleton(content, flatSpec, newBlockId);
}

/** The registered macros, recorded on snapshots: generated pages depend on
 * the macro code as well as the resolver. */
export function macroSet(): string[] {
  return listMacros()
    .map((m) => m.name)
    .sort();
}
