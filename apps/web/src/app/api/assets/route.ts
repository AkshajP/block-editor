import { DocumentPolicy, getDocumentPermissions } from "@block-editor/authz";
import { prisma } from "@block-editor/db";
import { NextResponse } from "next/server";

import { MAX_ASSET_BYTES, storageErrorResponse, storeAsset } from "@/lib/assets";
import { currentUser, templateAccess } from "@/lib/templateStudio";

/**
 * Upload an image: multipart `file`, plus the `documentId` or `templateId`
 * it's for. The asset belongs to that document's or template's workspace;
 * the uploader needs write access to it. Answers `{ id, mime }`.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not authenticated" }, { status: 401 });

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) return NextResponse.json({ error: "Send the image as multipart field “file”." }, { status: 400 });
  if (file.size > MAX_ASSET_BYTES) return NextResponse.json({ error: "Images can be at most 10 MB." }, { status: 413 });

  let workspaceId: string;
  const documentId = form.get("documentId");
  const templateId = form.get("templateId");
  if (typeof documentId === "string" && documentId) {
    const document = await prisma.document.findUnique({ where: { id: documentId } });
    if (!document) return NextResponse.json({ error: "document not found" }, { status: 404 });
    if (!DocumentPolicy.canWrite(await getDocumentPermissions(user.id, document), document)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    workspaceId = document.workspaceId;
  } else if (typeof templateId === "string" && templateId) {
    const template = await prisma.template.findUnique({ where: { id: templateId } });
    if (!template) return NextResponse.json({ error: "template not found" }, { status: 404 });
    if (!template.workspaceId || !(await templateAccess(user.id, template)).canEdit) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    workspaceId = template.workspaceId;
  } else {
    return NextResponse.json({ error: "Say which documentId or templateId the image is for." }, { status: 400 });
  }

  let stored;
  try {
    stored = await storeAsset(workspaceId, user.id, new Uint8Array(await file.arrayBuffer()));
  } catch (error) {
    return storageErrorResponse(error);
  }
  if (!stored.ok) return NextResponse.json({ error: stored.error }, { status: stored.status });
  return NextResponse.json({ id: stored.id, mime: stored.mime }, { status: 201 });
}
