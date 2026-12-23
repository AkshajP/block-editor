import { auth } from "@block-editor/auth";
import { DocumentPolicy, getDocumentPermissions, TemplatePolicy } from "@block-editor/authz";
import { prisma } from "@block-editor/db";
import { type ContentDoc, contentHash, emptyContentDoc } from "@block-editor/doc-model";
import { rehomeContent } from "@block-editor/resolver";
import { keepValidFieldValues, sectionTypeChanges, type TemplateSpec } from "@block-editor/template";
import { NextResponse } from "next/server";

import { activeWorkspaceIds, provisionedContent, publishedVersion } from "@/lib/templates";

/**
 * Switch the document to another published template version. Content moves
 * into the new template's regions by role (never dropped), the new
 * template's locked skeleton is provisioned, and field values the new
 * template doesn't declare, or whose type doesn't fit, are dropped.
 *
 * Body: { templateId, version, expectedContentVersion, dryRun? }. With
 * `dryRun`, nothing is saved; the response says what would change.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.keycloakSub) return NextResponse.json({ error: "not authenticated" }, { status: 401 });

  const user = await prisma.user.findUnique({ where: { keycloakSub: session.user.keycloakSub } });
  if (!user) return NextResponse.json({ error: "user not found" }, { status: 404 });
  const document = await prisma.document.findUnique({ where: { id } });
  if (!document) return NextResponse.json({ error: "document not found" }, { status: 404 });
  const permissions = await getDocumentPermissions(user.id, document);
  if (!DocumentPolicy.canWrite(permissions, document) || !TemplatePolicy.canApply(permissions))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const body = await request.json().catch(() => null);
  if (typeof body?.templateId !== "string" || !Number.isInteger(body?.version))
    return NextResponse.json({ error: "templateId (string) and version (integer) are required" }, { status: 400 });
  const target = await publishedVersion(body.templateId, body.version, await activeWorkspaceIds(user.id));
  if (!target) return NextResponse.json({ error: "template version not found or not published" }, { status: 404 });

  if (body.expectedContentVersion === undefined || BigInt(body.expectedContentVersion) !== document.contentVersion)
    return NextResponse.json({ error: "content version mismatch" }, { status: 409 });

  const spec = target.flatSpec as unknown as TemplateSpec;
  const checkpoint = await prisma.documentCheckpoint.findUnique({ where: { documentId: id } });
  const current = (checkpoint?.contentJson ?? emptyContentDoc()) as unknown as ContentDoc;
  const { content: rehomed, moved } = rehomeContent(current, spec);
  const { content, added, adopted } = provisionedContent(spec, rehomed);
  const { kept, dropped } = keepValidFieldValues(spec.fields, (document.fieldValues ?? {}) as Record<string, unknown>);
  // A section's type comes from its level in the template's regions, so a
  // template that reads levels differently changes what sections are.
  const from = await prisma.templateVersion.findUnique({
    where: { templateId_version: { templateId: document.templateId, version: document.templateVersion } },
  });
  const retyped = from ? sectionTypeChanges(current, from.flatSpec as unknown as TemplateSpec, content, spec) : [];

  const summary = {
    templateId: target.templateId,
    templateVersion: target.version,
    templateName: target.template.name,
    movedRegions: moved,
    skeletonAdded: added,
    skeletonAdopted: adopted,
    droppedFields: dropped,
    retypedSections: retyped,
  };
  if (body.dryRun === true) return NextResponse.json({ ...summary, dryRun: true });

  const hash = contentHash(content);
  const updated = await prisma.$transaction(async (tx) => {
    await tx.documentCheckpoint.upsert({
      where: { documentId: id },
      update: { contentJson: content as object, contentHash: hash },
      create: { documentId: id, contentJson: content as object, contentHash: hash },
    });
    return tx.document.update({
      where: { id },
      data: {
        templateId: target.templateId,
        templateVersion: target.version,
        fieldValues: kept as object,
        contentVersion: { increment: 1 },
      },
    });
  });

  return NextResponse.json({ ...summary, contentVersion: updated.contentVersion.toString(), contentHash: hash });
}
