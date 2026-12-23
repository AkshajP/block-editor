import { createHash, randomUUID } from "node:crypto";

import { blobStore } from "@block-editor/storage";

// Snapshot PDF artifacts, in the object store at `snapshots/<uuid>.pdf`;
// `storageKey` on the artifact row names the object.

export async function storePdf(bytes: Uint8Array): Promise<{ storageKey: string; sha256: string }> {
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const storageKey = `snapshots/${randomUUID()}.pdf`;
  await blobStore().put(storageKey, bytes, "application/pdf");
  return { storageKey, sha256 };
}

export async function readPdf(storageKey: string): Promise<Uint8Array | null> {
  return blobStore().get(storageKey);
}

export async function deletePdf(storageKey: string): Promise<void> {
  try {
    await blobStore().delete(storageKey);
  } catch (error) {
    // The row goes regardless; a leftover object is only wasted space.
    console.error("[storage] couldn't delete", storageKey, error instanceof Error ? error.message : error);
  }
}
