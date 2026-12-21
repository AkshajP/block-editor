import { auth } from "@block-editor/auth";
import { DocumentPolicy, getDocumentPermissions, SnapshotPolicy } from "@block-editor/authz";
import type { Document } from "@block-editor/db";
import { prisma } from "@block-editor/db";
import { NextResponse } from "next/server";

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
  { params }: { params: Promise<{ id: string; snapshotId: string }> }
) {
  const { id, snapshotId } = await params;
  const session = await auth();
  if (!session?.user?.keycloakSub)
    return NextResponse.json({ error: "not authenticated" }, { status: 401 });

  const resolved = await resolveActorAndDoc(session.user.keycloakSub, id);
  if ("error" in resolved) return resolved.error;
  const { document, permissions } = resolved;

  if (!SnapshotPolicy.canRestore(permissions))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (!DocumentPolicy.canWrite(permissions, document))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const snapshot = await prisma.snapshot.findUnique({ where: { id: snapshotId } });
  if (!snapshot || snapshot.documentId !== id)
    return NextResponse.json({ error: "snapshot not found" }, { status: 404 });

  const updatedDocument = await prisma.$transaction(async (tx) => {
    await tx.documentCheckpoint.upsert({
      where: { documentId: id },
      update: { contentJson: snapshot.contentJson as object, contentHash: snapshot.contentHash },
      create: {
        documentId: id,
        contentJson: snapshot.contentJson as object,
        contentHash: snapshot.contentHash,
      },
    });

    return tx.document.update({
      where: { id },
      data: {
        contentVersion: { increment: 1 },
        templateId: snapshot.templateId,
        templateVersion: snapshot.templateVersion,
        fieldValues: snapshot.fieldValues as object,
      },
    });
  });

  return NextResponse.json({
    id: updatedDocument.id,
    contentVersion: updatedDocument.contentVersion.toString(),
    contentHash: snapshot.contentHash,
    templateId: updatedDocument.templateId,
    templateVersion: updatedDocument.templateVersion,
    fieldValues: updatedDocument.fieldValues,
  });
}
