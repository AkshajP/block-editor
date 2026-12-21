import type { ResolvedRun } from "@block-editor/resolver";
import { wrapWithMarks } from "./marks";
import { styleToCss } from "./styleToCss";

/** Renders template-generated runs (labels, resolved refs). Each run's style
 * is relative to the enclosing block's style and cascades from it. */
export function RunsRenderer({ runs }: { runs?: ResolvedRun[] }) {
  if (!runs || runs.length === 0) return null;
  return (
    <>
      {runs.map((run, idx) => {
        const key = `run-${idx}`;
        // Page-number placeholders: refs arrive filled by applyPageMap;
        // running headers/footers are filled per page after pagination.
        return (
          <span key={key} style={styleToCss(run.style)} {...(run.pageNumber ? { "data-page-number": "" } : {})}>
            {wrapWithMarks(run.text, run.marks, key)}
          </span>
        );
      })}
    </>
  );
}
