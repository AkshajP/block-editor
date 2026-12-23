import { auth } from "@block-editor/auth";
import { DocumentPolicy, getDocumentPermissions } from "@block-editor/authz";
import type { Document } from "@block-editor/db";
import { prisma } from "@block-editor/db";
import { type ContentDoc, emptyContentDoc } from "@block-editor/doc-model";
import { resolve } from "@block-editor/resolver";
import type { TemplateSpec } from "@block-editor/template";
import { NextResponse } from "next/server";

import { assetLoader } from "@/lib/assets";
import { loadRenderPdf, pdfErrorResponse } from "@/lib/renderPdf";

async function resolveActorAndDoc(
  keycloakSub: string,
  docId: string
): Promise<
  | { error: NextResponse }
  | {
      user: { id: string };
      document: Document;
      permissions: string[];
    }
> {
  const user = await prisma.user.findUnique({ where: { keycloakSub } });
  if (!user) return { error: NextResponse.json({ error: "user not found" }, { status: 404 }) };

  const document = await prisma.document.findUnique({ where: { id: docId } });
  if (!document) return { error: NextResponse.json({ error: "document not found" }, { status: 404 }) };

  const permissions = await getDocumentPermissions(user.id, document);
  return { user, document, permissions };
}

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.keycloakSub)
    return NextResponse.json({ error: "not authenticated" }, { status: 401 });

  const resolved = await resolveActorAndDoc(session.user.keycloakSub, id);
  if ("error" in resolved) return resolved.error;
  const { document, permissions } = resolved;

  if (!DocumentPolicy.canRead(permissions))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const checkpoint = await prisma.documentCheckpoint.findUnique({
    where: { documentId: id },
  });
  const contentJson = (checkpoint?.contentJson ?? emptyContentDoc()) as unknown as ContentDoc;

  const templateVersion = await prisma.templateVersion.findUnique({
    where: {
      templateId_version: {
        templateId: document.templateId,
        version: document.templateVersion,
      },
    },
  });
  if (!templateVersion)
    return NextResponse.json({ error: "template version not found" }, { status: 404 });

  const resolveResult = resolve(
    contentJson,
    (document.fieldValues ?? {}) as Record<string, unknown>,
    templateVersion.flatSpec as unknown as TemplateSpec
  );

  const { renderToPdf } = await loadRenderPdf();

  // Ad-hoc preview render: does NOT persist anything. Snapshot-time
  // persistence happens via POST /snapshots.
  let bytes: Uint8Array;
  try {
    ({ bytes } = await renderToPdf(resolveResult, { loadAsset: assetLoader(document.workspaceId) }));
  } catch (error) {
    return pdfErrorResponse(error);
  }

  return new NextResponse(Buffer.from(bytes), {
    headers: { "Content-Type": "application/pdf" },
  });
}
