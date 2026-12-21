import type { ResolvedBlock } from "@block-editor/resolver";
import { LabelledTitle } from "./BlockLabel";
import { InlineRenderer } from "../InlineRenderer";
import { BlockListRenderer } from "../BlockRenderer";
import { blockRootProps } from "../blockProps";
import { styleToCss } from "../styleToCss";

export function Table({ block }: { block: ResolvedBlock }) {
  const below = block.label?.placement === "below" || block.label?.placement === "after";
  return (
    // The table is the frame (rules, width); the caption carries the text
    // style, which must not cascade into the cells.
    <table {...blockRootProps(block, { style: "frame" })}>
      <caption style={{ ...styleToCss(block.style), ...(below ? { captionSide: "bottom" as const } : {}) }}>
        <LabelledTitle label={block.label} title={<InlineRenderer inlines={block.text} />} />
      </caption>
      <tbody>
        {block.children ? <BlockListRenderer blocks={block.children} /> : null}
      </tbody>
    </table>
  );
}
