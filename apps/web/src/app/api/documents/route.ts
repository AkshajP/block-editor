import { auth } from "@block-editor/auth";
import {
  DocumentPolicy,
  getDocumentPermissions,
} from "@block-editor/authz";
import { prisma } from "@block-editor/db";
import { contentHash } from "@block-editor/doc-model";
import type { TemplateSpec } from "@block-editor/template";
import { NextResponse } from "next/server";

import { activeWorkspaceIds, provisionedContent, publishedVersion } from "@/lib/templates";

export async function GET() {
  const session = await auth();
  if (!session?.user?.keycloakSub)
    return NextResponse.json({ error: "not authenticated" }, { status: 401 });

  const user = await prisma.user.findUnique({
    where: { keycloakSub: session.user.keycloakSub },
  });
  if (!user)
    return NextResponse.json({ error: "user not found" }, { status: 404 });

  // Documents the user can see:
  //   • documents they own
  //   • documents they are an explicit member of
  //   • published documents in workspaces they belong to
  const workspaceMemberships = await prisma.workspaceMember.findMany({
    where: { userId: user.id, isActive: true },
    select: { workspaceId: true },
  });
  const workspaceIds = workspaceMemberships.map((m) => m.workspaceId);

  const documents = await prisma.document.findMany({
    where: {
      OR: [
        { createdById: user.id },
        {
          members: { some: { userId: user.id } },
          blocklist: { none: { blockedUserId: user.id } },
        },
        {
          workspaceId: { in: workspaceIds },
          status: "PUBLISHED",
          isPublic: true,
          blocklist: { none: { blockedUserId: user.id } },
        },
      ],
    },
    include: { createdBy: { select: { displayName: true } } },
    orderBy: { updatedAt: "desc" },
  });

  // Filter to those the user can actually read (handles edge cases like archived)
  const results = await Promise.all(
    documents.map(async (doc) => {
      const permissions = await getDocumentPermissions(user.id, doc);
      if (!DocumentPolicy.canRead(permissions)) return null;
      return {
        id: doc.id,
        title: doc.title,
        status: doc.status as string,
        updatedAt: doc.updatedAt.toISOString(),
        createdByName: doc.createdBy.displayName,
        isOwner: doc.createdById === user.id,
      };
    }),
  );

  return NextResponse.json(results.filter(Boolean));
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.keycloakSub)
    return NextResponse.json({ error: "not authenticated" }, { status: 401 });

  const user = await prisma.user.findUnique({
    where: { keycloakSub: session.user.keycloakSub },
  });
  if (!user)
    return NextResponse.json({ error: "user not found" }, { status: 404 });

  // Any active workspace member can create a document — they become the owner.
  const membership = await prisma.workspaceMember.findFirst({
    where: { userId: user.id, isActive: true },
  });
  if (!membership)
    return NextResponse.json({ error: "no workspace membership" }, { status: 403 });

  // { templateId, version } picks any published version the user may use;
  // without one, the latest published system "core-base" (seeded by
  // packages/db/prisma/seed.ts).
  const body = await request.json().catch(() => ({}));
  const title = typeof body?.title === "string" && body.title.trim() ? body.title.trim() : "Untitled Document";
  let templateVersion;
  if (body?.templateId !== undefined) {
    if (typeof body.templateId !== "string" || !Number.isInteger(body.version))
      return NextResponse.json({ error: "templateId (string) and version (integer) are required together" }, { status: 400 });
    templateVersion = await publishedVersion(body.templateId, body.version, await activeWorkspaceIds(user.id));
    if (!templateVersion)
      return NextResponse.json({ error: "template version not found or not published" }, { status: 404 });
  } else {
    templateVersion = await prisma.templateVersion.findFirst({
      where: { template: { workspaceId: null, slug: "core-base" }, status: "PUBLISHED" },
      orderBy: { version: "desc" },
    });
    if (!templateVersion)
      return NextResponse.json(
        { error: "system template 'core-base' is not seeded — run pnpm db:seed" },
        { status: 500 }
      );
  }

  // Provisioning is server-side and part of creation: the locked skeleton
  // is in place before anyone opens the document.
  const { content } = provisionedContent(templateVersion.flatSpec as unknown as TemplateSpec);
  const document = await prisma.$transaction(async (tx) => {
    const created = await tx.document.create({
      data: {
        title,
        workspaceId: membership.workspaceId,
        createdById: user.id,
        templateId: templateVersion.templateId,
        templateVersion: templateVersion.version,
      },
    });
    await tx.documentCheckpoint.create({
      data: { documentId: created.id, contentJson: content as object, contentHash: contentHash(content) },
    });
    return created;
  });

  return NextResponse.json(
    { id: document.id, title: document.title, templateId: document.templateId, templateVersion: document.templateVersion },
    { status: 201 },
  );
}
