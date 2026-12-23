import type { ResolvedBlock } from "@block-editor/resolver";
import { LabelledTitle } from "./BlockLabel";
import { InlineRenderer } from "../InlineRenderer";
import { useAssetUrl } from "../AssetContext";
import { blockRootProps } from "../blockProps";
import { styleToCss } from "../styleToCss";

export function Figure({ block }: { block: ResolvedBlock }) {
  const assetUrl = useAssetUrl();
  const assetId = typeof block.attrs?.assetId === "string" ? block.attrs.assetId : undefined;
  const src = assetId ? assetUrl(assetId) : undefined;
  const alt = typeof block.attrs?.alt === "string" ? block.attrs.alt : undefined;
  const captionFirst = block.label?.placement === "above" || block.label?.placement === "before";

  const caption = (
    <figcaption style={styleToCss(block.style)}>
      <LabelledTitle label={block.label} title={<InlineRenderer inlines={block.text} />} />
    </figcaption>
  );

  return (
    // The figure is the frame (box, width); the caption carries the text style.
    <figure {...blockRootProps(block, { style: "frame" })}>
      {captionFirst ? caption : null}
      {src ? <img src={src} alt={alt} /> : <div data-asset-missing={assetId ?? ""} role="img" aria-label={alt || "Image not uploaded"} />}
      {captionFirst ? null : caption}
    </figure>
  );
}
