import type { ResolvedBlock } from "@block-editor/resolver";
import { blockRootProps } from "../blockProps";
import { InlineRenderer } from "../InlineRenderer";
import { BlockListRenderer } from "../BlockRenderer";

export function TableCell({ block }: { block: ResolvedBlock }) {
  const content = (
    <>
      <InlineRenderer inlines={block.text} />
      {block.children ? <BlockListRenderer blocks={block.children} /> : null}
    </>
  );
  return block.headerScope ? (
    <th scope={block.headerScope} {...blockRootProps(block)}>
      {content}
    </th>
  ) : (
    <td {...blockRootProps(block)}>{content}</td>
  );
}
