import { createHash, randomUUID } from "node:crypto";

import { prisma } from "@block-editor/db";
import { blobStore } from "@block-editor/storage";

// Uploaded images (figures, watermarks): bytes in the object store at
// `assets/<workspaceId>/<sha256>`, with a row in `assets`. Content-addressed
// and deduplicated per workspace, so an asset never changes once stored.

export const MAX_ASSET_BYTES = 10 * 1024 * 1024;

/** The image types we accept, told by their first bytes (never the client's say-so). */
export function sniffImage(bytes: Uint8Array): string | null {
  const b = (i: number) => bytes[i];
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return "image/png";
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "image/jpeg";
  if (b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x38) return "image/gif";
  if (String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

export type StoreResult = { ok: true; id: string; mime: string } | { ok: false; status: number; error: string };

export async function storeAsset(workspaceId: string, userId: string, bytes: Uint8Array): Promise<StoreResult> {
  if (bytes.byteLength === 0) return { ok: false, status: 400, error: "The file is empty." };
  if (bytes.byteLength > MAX_ASSET_BYTES) return { ok: false, status: 413, error: "Images can be at most 10 MB." };
  const mime = sniffImage(bytes);
  if (!mime) return { ok: false, status: 415, error: "Upload a PNG, JPEG, GIF or WebP image." };
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const storageKey = `assets/${workspaceId}/${sha256}`;

  // Written even when the row exists: the same key and bytes, so this also
  // repairs an object lost from the store.
  await blobStore().put(storageKey, bytes, mime);
  const existing = await prisma.asset.findUnique({ where: { workspaceId_sha256: { workspaceId, sha256 } } });
  if (existing) {
    if (existing.storageKey !== storageKey) await prisma.asset.update({ where: { id: existing.id }, data: { storageKey } });
    return { ok: true, id: existing.id, mime: existing.mime };
  }
  const row = await prisma.asset.create({
    data: {
      id: `ast_${randomUUID().replace(/-/g, "").slice(0, 20)}`,
      workspaceId,
      storageKey,
      mime,
      bytes: BigInt(bytes.byteLength),
      sha256,
      createdById: userId,
    },
  });
  return { ok: true, id: row.id, mime };
}

export async function readAsset(id: string): Promise<{ workspaceId: string; mime: string; bytes: Uint8Array } | null> {
  if (!/^ast_[A-Za-z0-9_-]+$/.test(id)) return null;
  const row = await prisma.asset.findUnique({ where: { id } });
  if (!row) return null;
  const bytes = await blobStore().get(row.storageKey);
  return bytes ? { workspaceId: row.workspaceId, mime: row.mime, bytes } : null;
}

/** For PDF rendering: a document's (or template's) assets, only from its own workspace. */
export function assetLoader(workspaceId: string | null) {
  return async (id: string) => {
    const asset = await readAsset(id).catch(() => null);
    return asset && asset.workspaceId === workspaceId ? { mime: asset.mime, bytes: asset.bytes } : undefined;
  };
}

/** The object store failing (down, misconfigured) as a response, not an empty 500. */
export function storageErrorResponse(error: unknown): Response {
  console.error("[storage]", error instanceof Error ? error.message : error);
  return Response.json({ error: "File storage is unavailable. In development, start it with `pnpm docker:up` (MinIO)." }, { status: 503 });
}
