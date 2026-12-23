import type { CSSProperties } from "react";
import type { WatermarkPosition } from "@block-editor/template";

const ANCHORS: Record<WatermarkPosition, [number, number]> = {
  "top-left": [0, 0],
  top: [50, 0],
  "top-right": [100, 0],
  left: [0, 50],
  center: [50, 50],
  right: [100, 50],
  "bottom-left": [0, 100],
  bottom: [50, 100],
  "bottom-right": [100, 100],
};

/**
 * Where a watermark item sits in its box (the page's text area): its own
 * anchor point on the box's (a corner, an edge's middle, or the centre),
 * nudged by `offset` pt, then turned about its centre. The one placement
 * mapping, shared by the paged HTML and the template studio's canvas.
 */
export function watermarkItemCss(item: { position: WatermarkPosition; offset: { x: number; y: number }; rotate: number; opacity: number }): CSSProperties {
  const [x, y] = ANCHORS[item.position];
  const dx = item.offset.x ? `calc(${-x}% + ${item.offset.x}pt)` : `${-x}%`;
  const dy = item.offset.y ? `calc(${-y}% + ${item.offset.y}pt)` : `${-y}%`;
  return {
    left: `${x}%`,
    top: `${y}%`,
    transform: `translate(${dx}, ${dy})${item.rotate ? ` rotate(${item.rotate}deg)` : ""}`,
    opacity: item.opacity,
  };
}
