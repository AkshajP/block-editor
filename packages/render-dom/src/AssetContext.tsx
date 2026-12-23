import { createContext, useContext } from "react";
import type { ResolveResult } from "@block-editor/resolver";

/** Where the browser gets an uploaded image (`ast_…`): a served URL in the
 * preview, a data URL in the PDF. Undefined: not available. */
export type AssetUrl = (assetId: string) => string | undefined;

export const AssetContext = createContext<AssetUrl>(() => undefined);

export function useAssetUrl(): AssetUrl {
  return useContext(AssetContext);
}

/** Every asset a resolved document shows: figure images and watermark images. */
export function usedAssets(result: ResolveResult): string[] {
  const found = new Set<string>();
  const walk = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== "object") return;
    for (const [k, v] of Object.entries(value)) {
      if (k === "assetId" && typeof v === "string" && v !== "ast_pending") found.add(v);
      else walk(v);
    }
  };
  walk(result.regions);
  return [...found].sort();
}
