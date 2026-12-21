import { auth } from "@block-editor/auth";
import { DocumentPolicy, getDocumentPermissions } from "@block-editor/authz";
import type { Document } from "@block-editor/db";
import { prisma } from "@block-editor/db";
import {
  type ContentDoc,
  ContentDocSchema,
  contentHash,
  emptyContentDoc,
  validateContentTree,
} from "@block-editor/doc-model";
import { skeletonProblems, type TemplateSpec } from "@block-editor/template";
import { NextResponse } from "next/server";

async function resolveActorAndDoc(
  keycloakSub: string,
  docId: string
): Promise<
  | { error: NextResponse }
  | { user: { id: string }; document: Document; permissions: string[] }
> {
  const user = await prisma.user.findUnique({ where: { keycloakSub } });
  if (!user) return { error: NextResponse.json({ error: "user not found" }, { status: 404 }) };

  const document = await prisma.document.findUnique({ where: { id: docId } });
  if (!document) return { error: NextResponse.json({ error: "document not found" }, { status: 404 }) };

  const permissions = await getDocumentPermissions(user.id, document);
  return { user, document, permissions };
}

export async function GET(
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

  if (!checkpoint) {
    return NextResponse.json({
      contentJson: emptyContentDoc(),
      contentHash: null,
      templateId: document.templateId,
      templateVersion: document.templateVersion,
      fieldValues: document.fieldValues,
      contentVersion: document.contentVersion.toString(),
    });
  }

  return NextResponse.json({
    contentJson: checkpoint.contentJson,
    contentHash: checkpoint.contentHash,
    templateId: document.templateId,
    templateVersion: document.templateVersion,
    fieldValues: document.fieldValues,
    contentVersion: document.contentVersion.toString(),
  });
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.keycloakSub)
    return NextResponse.json({ error: "not authenticated" }, { status: 401 });

  const resolved = await resolveActorAndDoc(session.user.keycloakSub, id);
  if ("error" in resolved) return resolved.error;
  const { document, permissions } = resolved;

  if (!DocumentPolicy.canWrite(permissions, document))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const body = await request.json();
  const { contentJson, expectedContentVersion } = body ?? {};

  const parsed = ContentDocSchema.safeParse(contentJson);
  if (!parsed.success)
    return NextResponse.json(
      { error: "invalid contentJson", details: parsed.error.issues },
      { status: 400 }
    );

  const treeCheck = validateContentTree(parsed.data as ContentDoc);
  if (!treeCheck.valid)
    return NextResponse.json(
      { error: "invalid contentJson", details: treeCheck.errors },
      { status: 400 }
    );

  // The template's locked skeleton can't be deleted, retyped or retitled.
  const templateVersion = await prisma.templateVersion.findUnique({
    where: { templateId_version: { templateId: document.templateId, version: document.templateVersion } },
  });
  if (!templateVersion)
    return NextResponse.json({ error: "template version not found" }, { status: 404 });
  const locked = skeletonProblems(parsed.data as ContentDoc, templateVersion.flatSpec as unknown as TemplateSpec);
  if (locked.length)
    return NextResponse.json(
      { error: "locked structure", details: locked.map((p) => p.message) },
      { status: 400 }
    );

  if (
    expectedContentVersion === undefined ||
    BigInt(expectedContentVersion) !== document.contentVersion
  )
    return NextResponse.json(
      { error: "content version mismatch" },
      { status: 409 }
    );

  const newContentHash = contentHash(parsed.data as ContentDoc);

  const result = await prisma.$transaction(async (tx) => {
    await tx.documentCheckpoint.upsert({
      where: { documentId: id },
      update: { contentJson: parsed.data as object, contentHash: newContentHash },
      create: {
        documentId: id,
        contentJson: parsed.data as object,
        contentHash: newContentHash,
      },
    });

    const updatedDocument = await tx.document.update({
      where: { id },
      data: { contentVersion: { increment: 1 } },
    });

    return updatedDocument;
  });

  return NextResponse.json({
    contentVersion: result.contentVersion.toString(),
    contentHash: newContentHash,
  });
}
