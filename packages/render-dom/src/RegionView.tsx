import type { ResolvedLine, ResolvedRegion } from "@block-editor/resolver";
import { BlockListRenderer } from "./BlockRenderer";
import { cssBreak } from "./blockProps";
import { RunsRenderer } from "./RunsRenderer";
import { styleToCss } from "./styleToCss";

/** A template-owned line: runs, or a table of field labels and values.
 * `data-region-line` holds its index in the region's `lines`. */
function Line({ line, index }: { line: ResolvedLine; index: number }) {
  if ("runs" in line) {
    return (
      <div data-region-line={index} style={styleToCss(line.style)}>
        <RunsRenderer runs={line.runs} />
      </div>
    );
  }
  const { rows, labelStyle, valueStyle } = line.fieldTable;
  return (
    <table data-region-line={index} data-field-table="" style={styleToCss(line.style)}>
      <tbody>
        {rows.map((row) => (
          <tr key={row.field} data-field-key={row.field}>
            <th scope="row" style={styleToCss(labelStyle)}>
              <RunsRenderer runs={row.label} />
            </th>
            <td style={styleToCss(valueStyle)}>
              <RunsRenderer runs={row.value} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One template region: its template-owned lines (a template region's
 * content, or a content region's title block), then its blocks. Running
 * headers/footers and borders are page furniture, drawn by the paged
 * renderer (`./paged`), not here. */
export function RegionView({ region, first }: { region: ResolvedRegion; first: boolean }) {
  return (
    <div
      data-region={region.id}
      data-region-kind={region.kind}
      {...(region.role ? { "data-region-role": region.role } : {})}
      style={first ? undefined : { breakBefore: cssBreak(region.breakBefore) }}
    >
      {region.lines?.map((line, i) => <Line key={i} line={line} index={i} />)}
      <BlockListRenderer blocks={region.blocks} />
    </div>
  );
}
