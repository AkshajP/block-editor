import type { ResolvedBlock } from "@block-editor/resolver";
import { blockRootProps } from "../blockProps";
import { BlockListRenderer } from "../BlockRenderer";

export function TableRow({ block }: { block: ResolvedBlock }) {
  return (
    <tr {...blockRootProps(block)}>
      {block.children ? <BlockListRenderer blocks={block.children} /> : null}
    </tr>
  );
}
