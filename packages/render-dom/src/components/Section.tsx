import type { ResolvedBlock } from "@block-editor/resolver";
import { LabelledTitle } from "./BlockLabel";
import { InlineRenderer } from "../InlineRenderer";
import { BlockListRenderer } from "../BlockRenderer";
import { blockRootProps } from "../blockProps";
import { styleToCss } from "../styleToCss";

const HEADINGS = ["h1", "h2", "h3", "h4", "h5", "h6"] as const;

export function Section({ block }: { block: ResolvedBlock }) {
  const Heading = HEADINGS[Math.min(Math.max(block.depth, 1), 6) - 1];
  // The section's style is its heading style; it must not cascade into the
  // section's body content.
  return (
    <section {...blockRootProps(block, { style: false })} data-depth={block.depth}>
      <Heading style={styleToCss(block.style)}>
        <LabelledTitle label={block.label} title={<InlineRenderer inlines={block.text} />} />
      </Heading>
      {block.children ? <BlockListRenderer blocks={block.children} /> : null}
    </section>
  );
}
