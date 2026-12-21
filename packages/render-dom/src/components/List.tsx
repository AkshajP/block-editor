import type { ResolvedBlock } from "@block-editor/resolver";
import { blockRootProps } from "../blockProps";
import { BlockLabel } from "./BlockLabel";
import { BlockListRenderer } from "../BlockRenderer";

export function List({ block }: { block: ResolvedBlock }) {
  const ordered = Boolean(block.attrs?.ordered);
  const Tag = ordered ? "ol" : "ul";

  return (
    <Tag {...blockRootProps(block, { ordered })}>
      <BlockLabel label={block.label} />
      {block.children ? <BlockListRenderer blocks={block.children} /> : null}
    </Tag>
  );
}
