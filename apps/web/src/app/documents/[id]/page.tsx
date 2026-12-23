import { auth } from "@block-editor/auth";
import { DocumentPolicy, getDocumentPermissions, TemplatePolicy } from "@block-editor/authz";
import { prisma } from "@block-editor/db";
import { type ContentDoc, emptyContentDoc } from "@block-editor/doc-model";
import type { TemplateSpec } from "@block-editor/template";
import { notFound, redirect } from "next/navigation";

import { DocumentEditor } from "@/editor/DocumentEditor";

// The editor: a view over the document's content model, with the paged
// preview the PDF is printed from.
export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const session = await auth();
  if (!session?.user?.keycloakSub) redirect("/api/auth/signin");

  const user = await prisma.user.findUnique({ where: { keycloakSub: session.user.keycloakSub } });
  if (!user) redirect("/api/auth/signin");

  const document = await prisma.document.findUnique({ where: { id } });
  if (!document) notFound();

  const permissions = await getDocumentPermissions(user.id, document);
  if (!DocumentPolicy.canRead(permissions)) notFound();

  const checkpoint = await prisma.documentCheckpoint.findUnique({ where: { documentId: id } });
  const templateVersion = await prisma.templateVersion.findUnique({
    where: { templateId_version: { templateId: document.templateId, version: document.templateVersion } },
    include: { template: { select: { name: true } } },
  });
  if (!templateVersion) notFound();

  return (
    <DocumentEditor
      title={document.title}
      spec={templateVersion.flatSpec as unknown as TemplateSpec}
      content={(checkpoint?.contentJson ?? emptyContentDoc()) as unknown as ContentDoc}
      fieldValues={(document.fieldValues ?? {}) as Record<string, unknown>}
      readOnly={!DocumentPolicy.canWrite(permissions, document)}
      persist={{ documentId: id, contentVersion: document.contentVersion.toString() }}
      template={{ templateId: document.templateId, version: document.templateVersion, name: templateVersion.template.name }}
      canChangeTemplate={TemplatePolicy.canApply(permissions)}
      canRename={DocumentPolicy.canRename(user, permissions, document)}
    />
  );
}
