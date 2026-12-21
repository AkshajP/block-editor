import type { ResolvedBlock } from "@block-editor/resolver";
import { blockRootProps } from "../blockProps";
import { BlockLabel } from "./BlockLabel";
import { InlineRenderer } from "../InlineRenderer";

export function Code({ block }: { block: ResolvedBlock }) {
  return (
    <pre {...blockRootProps(block)}>
      <BlockLabel label={block.label} />
      <code>
        <InlineRenderer inlines={block.text} />
      </code>
    </pre>
  );
}
