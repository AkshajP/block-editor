import { auth } from "@block-editor/auth";
import { DocumentPolicy, getDocumentPermissions } from "@block-editor/authz";
import { prisma } from "@block-editor/db";
import { type TemplateSpec, validateFieldValues } from "@block-editor/template";
import { NextResponse } from "next/server";

/** Save the document's field values. Keys must be fields the template
 * declares, computed fields can't be written, and each value must fit its
 * field's type. Missing required fields are allowed (drafts); the resolver
 * reports them. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.keycloakSub) return NextResponse.json({ error: "not authenticated" }, { status: 401 });

  const user = await prisma.user.findUnique({ where: { keycloakSub: session.user.keycloakSub } });
  if (!user) return NextResponse.json({ error: "user not found" }, { status: 404 });
  const document = await prisma.document.findUnique({ where: { id } });
  if (!document) return NextResponse.json({ error: "document not found" }, { status: 404 });
  const permissions = await getDocumentPermissions(user.id, document);
  if (!DocumentPolicy.canWrite(permissions, document)) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const body = await request.json().catch(() => null);
  const fieldValues = body?.fieldValues;
  if (!fieldValues || typeof fieldValues !== "object" || Array.isArray(fieldValues)) {
    return NextResponse.json({ error: "fieldValues must be an object" }, { status: 400 });
  }

  const templateVersion = await prisma.templateVersion.findUnique({
    where: { templateId_version: { templateId: document.templateId, version: document.templateVersion } },
  });
  if (!templateVersion) return NextResponse.json({ error: "template version not found" }, { status: 404 });
  const fields = (templateVersion.flatSpec as unknown as TemplateSpec).fields;

  const problems = validateFieldValues(fields, fieldValues);
  if (problems.length) {
    return NextResponse.json(
      { error: "invalid fieldValues", details: problems.map((p) => p.message), fields: Object.fromEntries(problems.map((p) => [p.key, p.message])) },
      { status: 400 }
    );
  }

  await prisma.document.update({ where: { id }, data: { fieldValues } });
  return NextResponse.json({ fieldValues });
}
