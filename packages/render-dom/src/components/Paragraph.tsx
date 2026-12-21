import type { ResolvedBlock } from "@block-editor/resolver";
import { blockRootProps } from "../blockProps";
import { BlockLabel } from "./BlockLabel";
import { InlineRenderer } from "../InlineRenderer";
import { BlockListRenderer } from "../BlockRenderer";

export function Paragraph({ block }: { block: ResolvedBlock }) {
  return (
    <p {...blockRootProps(block)}>
      <BlockLabel label={block.label} />
      <InlineRenderer inlines={block.text} />
      {block.children ? <BlockListRenderer blocks={block.children} /> : null}
    </p>
  );
}
