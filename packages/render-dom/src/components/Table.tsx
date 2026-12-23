import type { ResolvedBlock } from "@block-editor/resolver";
import { LabelledTitle } from "./BlockLabel";
import { InlineRenderer } from "../InlineRenderer";
import { BlockListRenderer } from "../BlockRenderer";
import { blockRootProps } from "../blockProps";
import { styleToCss } from "../styleToCss";

export function Table({ block }: { block: ResolvedBlock }) {
  const below = block.label?.placement === "below" || block.label?.placement === "after";
  const rows = block.children ?? [];
  const header = block.attrs.header;
  // The header row is a <thead>, so the paged runtime can repeat it on
  // every page the table continues onto.
  const headRows = (header === "firstRow" || header === "both") && rows.length > 0 ? 1 : 0;
  return (
    // The table is the frame (rules, width); the caption carries the text
    // style, which must not cascade into the cells.
    <table {...blockRootProps(block, { style: "frame" })}>
      <caption style={{ ...styleToCss(block.style), ...(below ? { captionSide: "bottom" as const } : {}) }}>
        <LabelledTitle label={block.label} title={<InlineRenderer inlines={block.text} />} />
      </caption>
      {block.colWidths && (
        <colgroup>
          {block.colWidths.map((w, i) => (
            <col key={i} style={{ width: `${w}%` }} />
          ))}
        </colgroup>
      )}
      {headRows > 0 && (
        <thead>
          <BlockListRenderer blocks={rows.slice(0, headRows)} />
        </thead>
      )}
      <tbody>
        <BlockListRenderer blocks={rows.slice(headRows)} />
      </tbody>
    </table>
  );
}
