import { auth } from "@block-editor/auth";
import { getUserWorkspacePermissions, TemplatePolicy } from "@block-editor/authz";
import { prisma, type Template } from "@block-editor/db";
import { jsonHash } from "@block-editor/doc-model";
import { deepMerge, type TemplateSpec } from "@block-editor/template";

import { activeWorkspaceIds } from "@/lib/templates";

export async function currentUser() {
  const session = await auth();
  if (!session?.user?.keycloakSub) return null;
  return prisma.user.findUnique({ where: { keycloakSub: session.user.keycloakSub } });
}

export interface TemplateAccess {
  canView: boolean;
  /** Draft versions may be edited, published, and deleted. */
  canEdit: boolean;
}

/** System templates are visible to everyone and edited by no one;
 * workspace templates are visible to members and edited per TemplatePolicy. */
export async function templateAccess(userId: string, template: Pick<Template, "workspaceId" | "createdById">): Promise<TemplateAccess> {
  if (template.workspaceId === null) return { canView: true, canEdit: false };
  const workspaces = await activeWorkspaceIds(userId);
  if (!workspaces.includes(template.workspaceId)) return { canView: false, canEdit: false };
  const permissions = await getUserWorkspacePermissions(userId, template.workspaceId);
  return { canView: true, canEdit: TemplatePolicy.canEdit({ id: userId }, permissions, template) };
}

/** Workspaces where the user may create templates. */
export async function authoringWorkspaces(userId: string) {
  const memberships = await prisma.workspaceMember.findMany({
    where: { userId, isActive: true },
    include: { workspace: { select: { id: true, name: true } } },
  });
  const out: { id: string; name: string }[] = [];
  for (const m of memberships) {
    if (TemplatePolicy.canCreate(await getUserWorkspacePermissions(userId, m.workspaceId))) out.push(m.workspace);
  }
  return out;
}

/** The published parent a spec extends: `extends.id` is a slug, looked up
 * in the template's own workspace first, then among system templates. */
export async function findParent(spec: Pick<TemplateSpec, "extends">, workspaceId: string | null) {
  if (!spec.extends) return { parent: null };
  const { id: slug, version } = spec.extends;
  const candidates = await prisma.templateVersion.findMany({
    where: { version, status: "PUBLISHED", template: { slug, workspaceId: { in: workspaceId ? [workspaceId] : [] } } },
    include: { template: true },
  });
  const system = await prisma.templateVersion.findFirst({
    where: { version, status: "PUBLISHED", template: { slug, workspaceId: null } },
    include: { template: true },
  });
  const parent = candidates[0] ?? system;
  if (!parent) return { parent: null, error: `extends ${slug}@${version}, which isn't a published template version` };
  return { parent };
}

/** The columns a version row derives from its own spec. */
export async function derivedColumns(
  spec: TemplateSpec,
  workspaceId: string | null
): Promise<
  | { ok: false; error: string }
  | { ok: true; data: { spec: object; flatSpec: object; specHash: string; extendsId: string | null; extendsVersion: number | null }; flatSpec: TemplateSpec }
> {
  const { parent, error } = await findParent(spec, workspaceId);
  if (error) return { ok: false, error };
  const parentFlat = (parent?.flatSpec ?? null) as TemplateSpec | null;
  const flatSpec = parentFlat ? deepMerge(parentFlat, spec) : spec;
  return {
    ok: true,
    data: {
      spec: spec as object,
      flatSpec: flatSpec as object,
      specHash: jsonHash(spec),
      extendsId: parent?.templateId ?? null,
      extendsVersion: parent?.version ?? null,
    },
    flatSpec,
  };
}

/** A body's spec, checked only for the shape every draft must have (drafts
 * may be incomplete; publishing checks the rest). */
export function draftSpecOf(body: unknown): TemplateSpec | null {
  const spec = (body as { spec?: unknown } | null)?.spec;
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return null;
  if ((spec as { specVersion?: unknown }).specVersion !== 1) return null;
  return spec as TemplateSpec;
}

/** A template and a version the user may see, for the version routes. */
export async function loadVersion(templateId: string, version: number, userId: string) {
  const row = await prisma.templateVersion.findUnique({
    where: { templateId_version: { templateId, version } },
    include: { template: true },
  });
  if (!row) return null;
  const access = await templateAccess(userId, row.template);
  if (!access.canView) return null;
  return { row, access };
}
