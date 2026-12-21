import type { CSSProperties } from "react";
import type { ResolvedStyle } from "@block-editor/resolver";
import { fontFamily } from "@block-editor/fonts";
import type { BoxSpacing, BulletStyle, Numeral, RuleSpec } from "@block-editor/template";

const BULLETS: Record<BulletStyle, string> = {
  disc: "disc",
  circle: "circle",
  square: "square",
  dash: '"– "',
  none: "none",
};

const LIST_NUMBERS: Record<Numeral, string> = {
  decimal: "decimal",
  lowerRoman: "lower-roman",
  upperRoman: "upper-roman",
  lowerAlpha: "lower-alpha",
  upperAlpha: "upper-alpha",
};

function rule(spec: RuleSpec): string {
  return `${spec.width}pt ${spec.style ?? "solid"} ${spec.color ?? "currentColor"}`;
}

function spacing(spec: BoxSpacing): string {
  if (typeof spec === "number") return `${spec}pt`;
  return [spec.top, spec.right, spec.bottom, spec.left].map((v) => `${v ?? 0}pt`).join(" ");
}

/** Map a resolved template style (points, unitless leading) to CSS.
 * The single place template styles become CSS, shared by the DOM preview
 * and the PDF renderer. Booleans map both ways so a run can switch a
 * property off (`bold: false` inside a bold heading). `ordered` picks which
 * list marker applies (`listNumber` for ordered lists, else `bullet`). */
export function styleToCss(
  style: ResolvedStyle | undefined,
  options: { ordered?: boolean } = {}
): CSSProperties | undefined {
  if (!style) return undefined;
  const css: CSSProperties = {};
  if (style.font !== undefined) css.fontFamily = `"${style.font}", ${fontFamily(style.font)?.generic ?? "serif"}`;
  if (style.size !== undefined) css.fontSize = `${style.size}pt`;
  if (style.leading !== undefined) css.lineHeight = style.leading;
  if (style.bold !== undefined) css.fontWeight = style.bold ? 700 : 400;
  if (style.italic !== undefined) css.fontStyle = style.italic ? "italic" : "normal";
  if (style.smallCaps !== undefined) css.fontVariant = style.smallCaps ? "small-caps" : "normal";
  if (style.color !== undefined) css.color = style.color;
  if (style.align !== undefined) css.textAlign = style.align;
  if (style.spaceBefore !== undefined) css.marginTop = `${style.spaceBefore}pt`;
  if (style.spaceAfter !== undefined) css.marginBottom = `${style.spaceAfter}pt`;
  if (style.indentFirstLine !== undefined) css.textIndent = `${style.indentFirstLine}pt`;
  if (style.indentLeft !== undefined) css.marginLeft = `${style.indentLeft}pt`;
  if (style.keepWithNext) css.breakAfter = "avoid";
  if (style.keepTogether) css.breakInside = "avoid";
  if (style.widows !== undefined) css.widows = style.widows;
  if (style.orphans !== undefined) css.orphans = style.orphans;
  if (style.background !== undefined) {
    css.backgroundColor = style.background;
    // Print the band: browsers drop backgrounds when printing otherwise.
    css.printColorAdjust = "exact";
  }
  if (style.border !== undefined) css.border = rule(style.border);
  if (style.borderTop !== undefined) css.borderTop = rule(style.borderTop);
  if (style.borderBottom !== undefined) css.borderBottom = rule(style.borderBottom);
  if (style.padding !== undefined) css.padding = spacing(style.padding);
  if (style.width !== undefined) {
    css.width = `${style.width}%`;
    // A narrower box is placed by the style's alignment.
    if (style.align === "center") Object.assign(css, { marginLeft: "auto", marginRight: "auto" });
    if (style.align === "right") css.marginLeft = "auto";
  }
  const marker = options.ordered
    ? style.listNumber && LIST_NUMBERS[style.listNumber]
    : style.bullet && BULLETS[style.bullet];
  if (marker) css.listStyleType = marker;
  return css;
}
