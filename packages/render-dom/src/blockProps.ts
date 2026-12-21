import type { CSSProperties } from "react";
import type { ResolvedBlock } from "@block-editor/resolver";
import { styleToCss } from "./styleToCss";

/** CSS for a template page break. "recto" is the next right-hand page:
 * `right` in left-to-right page progression. */
export function cssBreak(value: "page" | "recto"): "page" | "right" {
  return value === "recto" ? "right" : "page";
}

/** Props for a block's root element: identity attributes, template
 * pagination, and the block's resolved template style — unless the
 * component styles an inner element instead (`style: false`) or the root is
 * the block's frame (`style: "frame"`, figures and tables). */
export function blockRootProps(
  block: ResolvedBlock,
  options: { style?: boolean | "frame"; ordered?: boolean } = {}
): { id: string; style?: CSSProperties; "data-block-id": string; "data-variant"?: string } {
  const style: CSSProperties = {
    ...(options.style === false
      ? {}
      : styleToCss(options.style === "frame" ? block.frameStyle : block.style, { ordered: options.ordered })),
    ...(block.breakBefore ? { breakBefore: cssBreak(block.breakBefore) } : {}),
  };
  return {
    id: block.id, // link target for generated entries and refs
    "data-block-id": block.id,
    ...(block.variant ? { "data-variant": block.variant } : {}),
    ...(Object.keys(style).length ? { style } : {}),
  };
}
