import { createHash } from "crypto";

import { PrismaClient } from "@prisma/client";

import { type BlockId, canonicalJson, type ContentDoc, contentHash, emptyContentDoc } from "@block-editor/doc-model";
import { CORE_BASE, flattenTemplate, provisionSkeleton, REPORT_V1, type TemplateSpec, THESIS_V1 } from "@block-editor/template";

const prisma = new PrismaClient();

// System templates (workspaceId: null is what makes them "system"; see
// Template.workspaceId in schema.prisma / TemplatePolicy). New documents
// fall back to core-base; the others extend it. A spec's `extends.id` is the
// parent's slug.
const SYSTEM_TEMPLATE_SLUG = "core-base";
const SYSTEM_TEMPLATES: { slug: string; name: string; description: string; versions: { version: number; spec: TemplateSpec }[] }[] = [
  { slug: "core-base", name: "Core Base", description: "System default template.", versions: [{ version: 1, spec: CORE_BASE }] },
  {
    slug: "thesis",
    name: "Thesis",
    description: "Cover, roman-numbered prelims, chapters on right-hand pages, appendices.",
    versions: [{ version: 1, spec: THESIS_V1 }],
  },
  {
    slug: "report",
    name: "Report",
    description: "Cover with a fields table, roman prelims with contents, bordered main pages, end pages.",
    versions: [{ version: 1, spec: REPORT_V1 }],
  },
];

const specOf = (slug: string, version: number): TemplateSpec | null =>
  SYSTEM_TEMPLATES.find((t) => t.slug === slug)?.versions.find((v) => v.version === version)?.spec ?? null;

/** Sample content for the dev report document (REPORT_V1's regions). */
const DEV_REPORT_CONTENT: ContentDoc = {
  schemaVersion: 1,
  regions: {
    prelims: {
      role: "front",
      blocks: [
        {
          id: "blk_ack",
          type: "section",
          attrs: { title: [{ text: "Acknowledgements" }], numbered: false },
          children: [{ id: "blk_ack_p", type: "paragraph", attrs: {}, text: [{ text: "We thank the platform team." }] }],
        },
      ],
    },
    main: {
      role: "body",
      blocks: [
        {
          id: "blk_intro",
          type: "section",
          attrs: { title: [{ text: "Introduction" }], numbered: true },
          children: [
            {
              id: "blk_intro_p",
              type: "paragraph",
              attrs: {},
              text: [
                { text: "This document presents the design and implementation of a collaborative document editing platform with live PDF preview. The design is described on page " },
                { type: "ref", target: "sec:design", display: "page" },
                { text: "." },
              ],
            },
          ],
        },
        {
          id: "blk_design",
          type: "section",
          attrs: { title: [{ text: "System Design" }], numbered: true, labelKey: "sec:design" },
          children: [
            {
              id: "blk_arch",
              type: "section",
              attrs: { title: [{ text: "Architecture" }], numbered: true },
              children: [{ id: "blk_arch_p", type: "paragraph", attrs: {}, text: [{ text: "The platform follows a modular, real-time architecture." }] }],
            },
            {
              id: "blk_components",
              type: "section",
              attrs: { title: [{ text: "Key Components" }], numbered: true },
              children: [
                {
                  id: "blk_list",
                  type: "list",
                  attrs: { ordered: false },
                  children: [
                    ["Real-time editor", "Collaborative block editor."],
                    ["Renderer", "Converts content to a structured PDF."],
                    ["Storage", "Persists documents and version history."],
                  ].map(([term, text], i) => ({
                    id: `blk_li_${i}`,
                    type: "listItem" as const,
                    attrs: {},
                    text: [{ text: term, marks: [{ t: "bold" as const }] }, { text: `: ${text}` }],
                    children: [],
                  })),
                },
              ],
            },
          ],
        },
      ],
    },
    end: {
      role: "back",
      blocks: [{ id: "blk_end_p", type: "paragraph", attrs: {}, text: [{ text: "End of report." }] }],
    },
  },
};

const PERMISSIONS = [
  { name: "document.read", description: "Read documents in workspace" },
  { name: "document.write", description: "Create and edit documents" },
  { name: "document.delete", description: "Delete documents" },
  { name: "document.share", description: "Share documents with other users" },
  {
    name: "document.manage_all",
    description: "Manage all documents in workspace (admin override)",
  },
  { name: "snapshot.create", description: "Create document snapshots" },
  {
    name: "snapshot.restore",
    description: "Restore a document to a prior snapshot",
  },
  { name: "snapshot.delete", description: "Delete snapshots" },
  { name: "workspace.manage", description: "Manage workspace settings" },
  { name: "workspace.invite", description: "Invite users to workspace" },
  {
    name: "workspace.manage_roles",
    description: "Assign and manage member roles",
  },
  {
    name: "workspace.manage_blocklist",
    description: "Block and unblock users from workspace",
  },
  { name: "template.create", description: "Create templates" },
  { name: "template.edit", description: "Edit existing templates" },
  { name: "template.apply", description: "Apply a template to a document" },
  { name: "template.delete", description: "Delete templates" },
  {
    name: "variable.write",
    description: "Set static variable values on a document",
  },
];

const SYSTEM_ROLES = [
  {
    name: "Admin",
    description: "Full access to workspace",
    permissions: "*" as const,
  },
  {
    name: "Editor",
    description: "Can create, edit, and snapshot documents",
    permissions: [
      "document.read",
      "document.write",
      "document.delete",
      "document.share",
      "snapshot.create",
      "snapshot.restore",
      "snapshot.delete",
      "template.apply",
      "variable.write",
    ],
  },
  {
    name: "Viewer",
    description: "Read-only access to documents",
    permissions: ["document.read", "snapshot.create"],
  },
];

// IDs must match the pinned "id" fields in configs/realm-export.json so that
// the Keycloak sub issued at login always maps to the correct seeded user.
const DEV_USERS = [
  { keycloakSub: "00000000-0000-0000-0000-000000000001", email: "admin@dev.local", displayName: "Admin Dev", role: "Admin" },
  { keycloakSub: "00000000-0000-0000-0000-000000000002", email: "editor@dev.local", displayName: "Editor Dev", role: "Editor" },
  { keycloakSub: "00000000-0000-0000-0000-000000000003", email: "viewer@dev.local", displayName: "Viewer Dev", role: "Viewer" },
];

const DEV_WORKSPACE = {
  name: "Dev Workspace",
  slug: "dev-workspace",
};

async function main() {
  console.log("Seeding permissions...");
  for (const perm of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { name: perm.name },
      update: { description: perm.description },
      create: perm,
    });
  }

  const allPermissions = await prisma.permission.findMany();
  const permMap = new Map(allPermissions.map((p) => [p.name, p.id]));

  console.log("Seeding system roles...");
  for (const roleDef of SYSTEM_ROLES) {
    // Find or create the system role (workspaceId null = system-wide)
    let role = await prisma.role.findFirst({
      where: { name: roleDef.name, workspaceId: null },
    });

    if (!role) {
      role = await prisma.role.create({
        data: {
          name: roleDef.name,
          description: roleDef.description,
          isSystem: true,
          workspaceId: null,
        },
      });
    } else {
      role = await prisma.role.update({
        where: { id: role.id },
        data: { description: roleDef.description },
      });
    }

    // Replace all permissions for this role
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });

    const permIds =
      roleDef.permissions === "*"
        ? allPermissions.map((p) => p.id)
        : (roleDef.permissions as string[])
            .map((name) => permMap.get(name))
            .filter((id): id is string => Boolean(id));

    if (permIds.length > 0) {
      await prisma.rolePermission.createMany({
        data: permIds.map((permissionId) => ({
          roleId: role!.id,
          permissionId,
        })),
        skipDuplicates: true,
      });
    }

    console.log(
      `  Role "${roleDef.name}" seeded with ${permIds.length} permissions`
    );
  }

  console.log("Seeding dev users...");
  const seededUsers: { id: string; email: string; role: string }[] = [];
  for (const u of DEV_USERS) {
    const user = await prisma.user.upsert({
      where: { keycloakSub: u.keycloakSub },
      update: { email: u.email, displayName: u.displayName },
      create: { keycloakSub: u.keycloakSub, email: u.email, displayName: u.displayName },
    });
    seededUsers.push({ id: user.id, email: user.email, role: u.role });
    console.log(`  User "${user.email}" (id: ${user.id})`);
  }

  const adminUser = seededUsers.find((u) => u.role === "Admin")!;

  console.log("Seeding dev workspace...");
  const devWorkspace = await prisma.workspace.upsert({
    where: { slug: DEV_WORKSPACE.slug },
    update: { name: DEV_WORKSPACE.name },
    create: { name: DEV_WORKSPACE.name, slug: DEV_WORKSPACE.slug, createdBy: adminUser.id },
  });
  console.log(`  Workspace "${devWorkspace.name}" (id: ${devWorkspace.id})`);

  console.log("Adding workspace members...");
  for (const u of seededUsers) {
    await prisma.workspaceMember.upsert({
      where: { workspaceId_userId: { workspaceId: devWorkspace.id, userId: u.id } },
      update: { isActive: true },
      create: { workspaceId: devWorkspace.id, userId: u.id },
    });
    console.log(`  "${u.email}" joined workspace`);
  }

  // Only the Admin user gets a workspace-level role.
  // Editor and Viewer access is granted per-document via DocumentMember.
  console.log("Assigning workspace Admin role to admin user only...");
  const adminRole = await prisma.role.findFirstOrThrow({
    where: { name: "Admin", workspaceId: null },
  });
  await prisma.workspaceMemberRole.upsert({
    where: {
      workspaceId_userId_roleId: {
        workspaceId: devWorkspace.id,
        userId: adminUser.id,
        roleId: adminRole.id,
      },
    },
    update: {},
    create: { workspaceId: devWorkspace.id, userId: adminUser.id, roleId: adminRole.id },
  });
  console.log(`  "admin@dev.local" → Admin (workspace role)`);

  console.log("Seeding system templates...");
  // workspaceId is nullable, and Postgres treats NULLs as distinct for unique
  // constraints, so `@@unique([workspaceId, slug])` can't be relied on via a
  // compound-unique upsert here — same caveat as the system Role lookups
  // above. findFirst + create-if-missing instead.
  const templateIds = new Map<string, string>();
  for (const t of SYSTEM_TEMPLATES) {
    let template = await prisma.template.findFirst({ where: { workspaceId: null, slug: t.slug } });
    template ??= await prisma.template.create({
      data: { workspaceId: null, slug: t.slug, name: t.name, description: t.description, createdById: adminUser.id },
    });
    templateIds.set(t.slug, template.id);

    // Published versions are immutable (DB trigger), so each one is created
    // once and never updated; a changed spec ships as a new version.
    for (const { version, spec } of t.versions) {
      const existing = await prisma.templateVersion.findUnique({
        where: { templateId_version: { templateId: template.id, version } },
      });
      if (existing) {
        console.log(`  TemplateVersion "${t.slug}@${version}" already exists, left untouched`);
        continue;
      }
      const parent = spec.extends ?? null;
      await prisma.templateVersion.create({
        data: {
          templateId: template.id,
          version,
          status: "PUBLISHED",
          spec: spec as object,
          flatSpec: flattenTemplate(spec, specOf) as object,
          specHash: `sha256:${createHash("sha256").update(canonicalJson(spec)).digest("hex")}`,
          extendsId: parent ? (templateIds.get(parent.id) ?? null) : null,
          extendsVersion: parent?.version ?? null,
          publishedAt: new Date(),
          createdById: adminUser.id,
        },
      });
      console.log(`  TemplateVersion "${t.slug}@${version}" created (PUBLISHED)`);
    }
  }
  const systemTemplate = { id: templateIds.get(SYSTEM_TEMPLATE_SLUG)! };

  console.log("Seeding dev document...");
  const devDoc = await prisma.document.upsert({
    where: { id: "dev-document-id" },
    update: { title: "Dev Document" },
    create: {
      id: "dev-document-id",
      title: "Dev Document",
      workspaceId: devWorkspace.id,
      createdById: adminUser.id,
      templateId: systemTemplate.id,
      templateVersion: 1,
    },
  });
  console.log(`  Document "${devDoc.title}" (id: ${devDoc.id})`);

  // A report-template document with sample content, for the paged preview.
  const reportDoc = await prisma.document.upsert({
    where: { id: "dev-report-document-id" },
    update: {},
    create: {
      id: "dev-report-document-id",
      title: "System Design Report",
      workspaceId: devWorkspace.id,
      createdById: adminUser.id,
      templateId: templateIds.get("report")!,
      templateVersion: 1,
      fieldValues: {
        title: [{ text: "System Design Report" }],
        authors: "Team Platform",
        institution: "Institute of Things",
        reportDate: "2026-12-19",
      },
    },
  });
  await prisma.documentCheckpoint.upsert({
    where: { documentId: reportDoc.id },
    update: {},
    create: {
      documentId: reportDoc.id,
      contentJson: DEV_REPORT_CONTENT as object,
      contentHash: contentHash(DEV_REPORT_CONTENT),
    },
  });
  console.log(`  Document "${reportDoc.title}" (id: ${reportDoc.id}, report@1)`);

  // A thesis document, provisioned like a new one: its locked skeleton
  // (Abstract, Acknowledgements) is in place before anyone opens it.
  const thesisDoc = await prisma.document.upsert({
    where: { id: "dev-thesis-document-id" },
    update: {},
    create: {
      id: "dev-thesis-document-id",
      title: "Dev Thesis",
      workspaceId: devWorkspace.id,
      createdById: adminUser.id,
      templateId: templateIds.get("thesis")!,
      templateVersion: 1,
      fieldValues: { title: [{ text: "On Structured Documents" }], author: "A. Candidate", institution: "Institute of Things" },
    },
  });
  let seq = 0;
  const thesisContent = provisionSkeleton(emptyContentDoc(), flattenTemplate(THESIS_V1, specOf), () => `blk_seed${seq++}` as BlockId).content;
  await prisma.documentCheckpoint.upsert({
    where: { documentId: thesisDoc.id },
    update: {},
    create: { documentId: thesisDoc.id, contentJson: thesisContent as object, contentHash: contentHash(thesisContent) },
  });
  console.log(`  Document "${thesisDoc.title}" (id: ${thesisDoc.id}, thesis@1)`);

  console.log("Adding document members...");
  for (const u of seededUsers) {
    const role = await prisma.role.findFirstOrThrow({
      where: { name: u.role, workspaceId: null },
    });
    for (const documentId of [devDoc.id, reportDoc.id, thesisDoc.id]) {
      await prisma.documentMember.upsert({
        where: { documentId_userId: { documentId, userId: u.id } },
        update: { roleId: role.id },
        create: { documentId, userId: u.id, roleId: role.id },
      });
    }
    console.log(`  "${u.email}" → ${u.role}`);
  }

  console.log("\nSeed complete.");
  console.log(`Workspace ID : ${devWorkspace.id}`);
  console.log(`Document ID  : ${devDoc.id}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
