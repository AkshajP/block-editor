import type { ResolvedBlock } from "@block-editor/resolver";
import { blockRootProps } from "../blockProps";
import { InlineRenderer } from "../InlineRenderer";
import { BlockListRenderer } from "../BlockRenderer";

export function TableCell({ block }: { block: ResolvedBlock }) {
  return (
    <td {...blockRootProps(block)}>
      <InlineRenderer inlines={block.text} />
      {block.children ? <BlockListRenderer blocks={block.children} /> : null}
    </td>
  );
}
