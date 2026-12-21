import type { ResolvedLabel } from "@block-editor/resolver";
import { RunsRenderer } from "../RunsRenderer";

/** Renders a resolved label. Inline placements ("before"/"after") render as
 * a span inside the title line; "above"/"below" render as their own line. */
export function BlockLabel({ label }: { label?: ResolvedLabel }) {
  if (!label || label.runs.length === 0) return null;
  const ownLine = label.placement === "above" || label.placement === "below";
  // A span (not a div) so labels stay valid inside headings and captions.
  return (
    <span data-block-label={label.placement} style={ownLine ? { display: "block" } : undefined}>
      <RunsRenderer runs={label.runs} />
    </span>
  );
}

/** Title + label laid out per the label's placement. When the label already
 * contains the title (`self.title`), the title isn't rendered twice. */
export function LabelledTitle({
  label,
  title,
}: {
  label?: ResolvedLabel;
  title: React.ReactNode;
}) {
  if (!label) return <>{title}</>;
  if (label.includesTitle) return <BlockLabel label={label} />;
  const before = label.placement === "before" || label.placement === "above";
  return (
    <>
      {before ? <BlockLabel label={label} /> : null}
      {title}
      {before ? null : <BlockLabel label={label} />}
    </>
  );
}
