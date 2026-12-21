import { createHash, randomUUID } from "crypto";
import { mkdir, readFile, unlink, writeFile } from "fs/promises";
import path from "path";

// NOTE: placeholder local-disk storage for snapshot PDF artifacts.
// There is no existing object-storage helper in this repo (no prior
// `storageKey`/blob-storage usage was found for `Asset`/uploads), so this
// simply writes to a gitignored directory on local disk. This should be
// replaced with a real object-storage integration (S3/GCS/etc.) later —
// `storageKey` is kept as a relative path so the migration only needs to
// swap out this module.
// Kept inside this route's own directory tree (rather than e.g.
// `apps/web/.storage/`) so this change stays scoped to
// `apps/web/src/app/api/documents/[id]/**` as required. `process.cwd()` is
// the `apps/web` package directory when running `next dev`/`next build`
// (including via `pnpm --filter`), which is the assumption this relies on.
const STORAGE_RELATIVE_DIR = path.join(
  "src",
  "app",
  "api",
  "documents",
  "[id]",
  "snapshots",
  ".storage",
  "pdfs"
);
const STORAGE_ROOT = path.join(process.cwd(), STORAGE_RELATIVE_DIR);

export async function storePdf(bytes: Uint8Array): Promise<{ storageKey: string; sha256: string }> {
  await mkdir(STORAGE_ROOT, { recursive: true });
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const fileName = `${randomUUID()}.pdf`;
  const storageKey = path.join(STORAGE_RELATIVE_DIR, fileName);
  await writeFile(path.join(STORAGE_ROOT, fileName), bytes);
  return { storageKey, sha256 };
}

export async function readPdf(storageKey: string): Promise<Buffer> {
  return readFile(path.join(process.cwd(), storageKey));
}

export async function deletePdf(storageKey: string): Promise<void> {
  try {
    await unlink(path.join(process.cwd(), storageKey));
  } catch {
    // already gone / nothing to delete — ignore.
  }
}
