import type { ResolvedBlock } from "@block-editor/resolver";
import { InlineRenderer } from "../InlineRenderer";
import { blockRootProps } from "../blockProps";

export function Field({ block }: { block: ResolvedBlock }) {
  return (
    <div
      {...blockRootProps(block)}
      data-field-key={String(block.attrs?.fieldKey ?? "")}
    >
      <InlineRenderer inlines={block.text} />
    </div>
  );
}
