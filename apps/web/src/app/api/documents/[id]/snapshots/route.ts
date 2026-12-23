import { auth } from "@block-editor/auth";
import { getDocumentPermissions, SnapshotPolicy } from "@block-editor/authz";
import type { Document } from "@block-editor/db";
import { prisma } from "@block-editor/db";
import {
  type ContentDoc,
  contentHash,
  emptyContentDoc,
  jsonHash,
} from "@block-editor/doc-model";
import { resolve, RESOLVER_VERSION } from "@block-editor/resolver";
import type { TemplateSpec } from "@block-editor/template";
import { NextResponse } from "next/server";

import { assetLoader, storageErrorResponse } from "@/lib/assets";
import { loadRenderPdf, pdfErrorResponse } from "@/lib/renderPdf";
import { macroSet } from "@/lib/templates";

import { storePdf } from "./storage";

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
  const { permissions } = resolved;

  if (!SnapshotPolicy.canList(permissions))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const snapshots = await prisma.snapshot.findMany({
    where: { documentId: id },
    include: { artifacts: true },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json(
    snapshots.map((s) => ({
      ...s,
      contentVersion: s.contentVersion.toString(),
      artifacts: s.artifacts.map((a) => ({ ...a, bytes: a.bytes.toString() })),
    }))
  );
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.keycloakSub)
    return NextResponse.json({ error: "not authenticated" }, { status: 401 });

  const resolved = await resolveActorAndDoc(session.user.keycloakSub, id);
  if ("error" in resolved) return resolved.error;
  const { user, document, permissions } = resolved;

  if (!SnapshotPolicy.canCreate(permissions))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const name = typeof body?.name === "string" ? body.name : "Untitled snapshot";
  const description = typeof body?.description === "string" ? body.description : null;

  const checkpoint = await prisma.documentCheckpoint.findUnique({
    where: { documentId: id },
  });
  const contentJson = (checkpoint?.contentJson ?? emptyContentDoc()) as unknown as ContentDoc;
  const docContentHash = checkpoint?.contentHash ?? contentHash(emptyContentDoc());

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

  const flatSpec = templateVersion.flatSpec as unknown as TemplateSpec;
  const templateHash = jsonHash(flatSpec);
  const fieldValues = (document.fieldValues ?? {}) as Record<string, unknown>;
  // Everything the output depends on: the same inputs, resolver and macros
  // must give the same document (SCHEMA.md §0).
  const macros = macroSet();
  const resolvedHash = jsonHash({
    contentHash: docContentHash,
    templateHash,
    fieldValuesHash: jsonHash(fieldValues),
    resolverVersion: RESOLVER_VERSION,
    macroSet: macros,
  });

  const resolveResult = resolve(contentJson, fieldValues, flatSpec);
  const { renderToPdf } = await loadRenderPdf();
  let rendered: Awaited<ReturnType<typeof renderToPdf>>;
  try {
    rendered = await renderToPdf(resolveResult, { loadAsset: assetLoader(document.workspaceId) });
  } catch (error) {
    return pdfErrorResponse(error);
  }
  const { bytes, engineVersion, map } = rendered;
  let stored: Awaited<ReturnType<typeof storePdf>>;
  try {
    stored = await storePdf(bytes);
  } catch (error) {
    return storageErrorResponse(error);
  }
  const { storageKey, sha256 } = stored;

  const snapshot = await prisma.$transaction(async (tx) => {
    const created = await tx.snapshot.create({
      data: {
        documentId: id,
        name,
        description,
        createdById: user.id,
        contentJson: contentJson as object,
        contentHash: docContentHash,
        contentVersion: document.contentVersion,
        templateId: document.templateId,
        templateVersion: document.templateVersion,
        templateHash,
        fieldValues: fieldValues as object,
        resolverVersion: RESOLVER_VERSION,
        macroSet: macros,
        resolvedHash,
      },
    });

    await tx.snapshotArtifact.create({
      data: {
        snapshotId: created.id,
        kind: "PDF",
        storageKey,
        sha256,
        bytes: BigInt(bytes.byteLength),
        pageCount: map.pages.length,
        engineVersion,
      },
    });

    return tx.snapshot.findUniqueOrThrow({
      where: { id: created.id },
      include: { artifacts: true },
    });
  });

  return NextResponse.json(
    {
      ...snapshot,
      contentVersion: snapshot.contentVersion.toString(),
      artifacts: snapshot.artifacts.map((a) => ({ ...a, bytes: a.bytes.toString() })),
    },
    { status: 201 }
  );
}
