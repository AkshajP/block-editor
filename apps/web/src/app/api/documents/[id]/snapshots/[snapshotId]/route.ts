import { auth } from "@block-editor/auth";
import { getDocumentPermissions, SnapshotPolicy } from "@block-editor/authz";
import { prisma } from "@block-editor/db";
import { NextResponse } from "next/server";

import { deletePdf } from "../storage";

async function resolveActorAndDoc(
  keycloakSub: string,
  docId: string
): Promise<
  | { error: NextResponse }
  | {
      user: { id: string };
      document: { id: string; workspaceId: string; createdById: string; status: string; isPublic: boolean };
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

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; snapshotId: string }> }
) {
  const { id, snapshotId } = await params;
  const session = await auth();
  if (!session?.user?.keycloakSub)
    return NextResponse.json({ error: "not authenticated" }, { status: 401 });

  const resolved = await resolveActorAndDoc(session.user.keycloakSub, id);
  if ("error" in resolved) return resolved.error;
  const { permissions } = resolved;

  if (!SnapshotPolicy.canList(permissions))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const snapshot = await prisma.snapshot.findUnique({
    where: { id: snapshotId },
    include: { artifacts: true },
  });
  if (!snapshot || snapshot.documentId !== id)
    return NextResponse.json({ error: "snapshot not found" }, { status: 404 });

  return NextResponse.json({
    ...snapshot,
    contentVersion: snapshot.contentVersion.toString(),
    artifacts: snapshot.artifacts.map((a) => ({ ...a, bytes: a.bytes.toString() })),
  });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; snapshotId: string }> }
) {
  const { id, snapshotId } = await params;
  const session = await auth();
  if (!session?.user?.keycloakSub)
    return NextResponse.json({ error: "not authenticated" }, { status: 401 });

  const resolved = await resolveActorAndDoc(session.user.keycloakSub, id);
  if ("error" in resolved) return resolved.error;
  const { user, permissions } = resolved;

  const snapshot = await prisma.snapshot.findUnique({
    where: { id: snapshotId },
    include: { artifacts: true },
  });
  if (!snapshot || snapshot.documentId !== id)
    return NextResponse.json({ error: "snapshot not found" }, { status: 404 });

  if (!SnapshotPolicy.canDelete(user, permissions, snapshot))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });

  await prisma.snapshot.delete({ where: { id: snapshotId } });

  await Promise.all(
    snapshot.artifacts
      .filter((a) => a.kind === "PDF")
      .map((a) => deletePdf(a.storageKey))
  );

  return NextResponse.json({ id: snapshotId, deleted: true });
}
