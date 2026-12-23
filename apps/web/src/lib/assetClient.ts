"use client";

/** Who an upload belongs to; null in the dev harnesses (nothing is saved, so
 * images stay in this page as object URLs). */
export type AssetOwner = { documentId: string } | { templateId: string } | null;

const local = new Map<string, string>();
const ACCEPT = ["image/png", "image/jpeg", "image/gif", "image/webp"];
export const IMAGE_ACCEPT = ACCEPT.join(",");

/** Where the browser gets an asset: served by /api/assets, or a harness upload. */
export function assetUrl(id: string): string | undefined {
  if (local.has(id)) return local.get(id);
  if (id === "ast_pending" || id.startsWith("ast_local")) return undefined;
  return `/api/assets/${encodeURIComponent(id)}`;
}

/** Upload an image; resolves to its asset id, or throws with a message to show. */
export async function uploadAsset(file: File, owner: AssetOwner): Promise<string> {
  if (!ACCEPT.includes(file.type)) throw new Error("Upload a PNG, JPEG, GIF or WebP image.");
  if (file.size > 10 * 1024 * 1024) throw new Error("Images can be at most 10 MB.");
  if (!owner) {
    const id = `ast_local${Math.random().toString(36).slice(2, 12)}`;
    local.set(id, URL.createObjectURL(file));
    return id;
  }
  const body = new FormData();
  body.set("file", file);
  if ("documentId" in owner) body.set("documentId", owner.documentId);
  else body.set("templateId", owner.templateId);
  const res = await fetch("/api/assets", { method: "POST", body });
  const json = await res.json().catch(() => null);
  if (!res.ok || typeof json?.id !== "string") throw new Error(json?.error ?? "The upload failed.");
  return json.id;
}
