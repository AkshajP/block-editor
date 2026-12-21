import type { ResolvedBlock } from "@block-editor/resolver";
import { blockRootProps } from "../blockProps";
import { BlockLabel } from "./BlockLabel";

export function Equation({ block }: { block: ResolvedBlock }) {
  const latex = typeof block.attrs?.latex === "string" ? block.attrs.latex : "";

  return (
    <div {...blockRootProps(block)}>
      <BlockLabel label={block.label} />
      {latex}
    </div>
  );
}
