import type { ResolvedInline } from "@block-editor/resolver";
import { wrapWithMarks } from "./marks";
import { RunsRenderer } from "./RunsRenderer";

export function InlineRenderer({ inlines }: { inlines?: ResolvedInline[] }) {
  if (!inlines || inlines.length === 0) return null;

  return (
    <>
      {inlines.map((inline, idx) => {
        const key = `inline-${idx}`;

        if (inline.type === "break") {
          return <br key={key} />;
        }

        if (inline.type === "ref") {
          return (
            <span key={key} data-inline-type="ref" data-ref-target={inline.targetId}>
              {inline.runs ? <RunsRenderer runs={inline.runs} /> : inline.resolvedLabel}
            </span>
          );
        }

        if (inline.type === "abbr") {
          return (
            <abbr key={key} title={inline.expansion} data-inline-type="abbr">
              {inline.short}
            </abbr>
          );
        }

        if (inline.type === "footnote") {
          return (
            <span key={key} data-inline-type="footnote">
              <InlineRenderer inlines={inline.content} />
            </span>
          );
        }

        return (
          <span key={key}>
            {wrapWithMarks(inline.text, inline.marks, key)}
          </span>
        );
      })}
    </>
  );
}
