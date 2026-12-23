import { NextResponse } from "next/server";

import { readAsset, storageErrorResponse } from "@/lib/assets";
import { activeWorkspaceIds } from "@/lib/templates";
import { currentUser } from "@/lib/templateStudio";

/** An uploaded image, to members of its workspace. Assets never change, so
 * they're cached for good. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not authenticated" }, { status: 401 });
  let asset;
  try {
    asset = await readAsset(id);
  } catch (error) {
    return storageErrorResponse(error);
  }
  if (!asset || !(await activeWorkspaceIds(user.id)).includes(asset.workspaceId)) return NextResponse.json({ error: "not found" }, { status: 404 });
  return new Response(asset.bytes as BodyInit, {
    headers: {
      "Content-Type": asset.mime,
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
