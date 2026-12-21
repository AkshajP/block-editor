import type { CSSProperties } from "react";
import type { ResolvedBlock, ResolvedGeneratedEntry } from "@block-editor/resolver";
import { blockRootProps } from "../blockProps";
import { findGenerated, useGenerated } from "../GeneratedContext";
import { RunsRenderer } from "../RunsRenderer";
import { styleToCss } from "../styleToCss";

// Layout mechanics for the template's `leader: "dots"` choice, and resets so
// links inherit the template's text style. Not presentation defaults.
const ENTRY_LAYOUT: CSSProperties = { display: "flex", alignItems: "baseline" };
const DOT_LEADER: CSSProperties = { flex: "1 1 auto", borderBottom: "1px dotted currentColor", margin: "0 0.4em" };
const LINK_RESET: CSSProperties = { color: "inherit", textDecoration: "none" };

function Entry({ entry }: { entry: ResolvedGeneratedEntry }) {
  return (
    <div
      style={{ ...ENTRY_LAYOUT, ...styleToCss(entry.style) }}
      data-generated-entry=""
      data-depth={entry.depth}
      data-target-id={entry.targetId}
    >
      <a href={`#${entry.targetId}`} style={LINK_RESET}>
        <RunsRenderer runs={entry.runs} />
      </a>
      {entry.leader === "dots" ? <span aria-hidden="true" data-leader="dots" style={DOT_LEADER} /> : null}
      {entry.showPage ? (
        // Filled by layout (pass 2); empty until then.
        <span data-page-keys={entry.pageKeys.join(" ")}>{entry.pages?.join(", ") ?? ""}</span>
      ) : null}
    </div>
  );
}

/** Any macro's generated page: the template decides the title style, entry
 * formats, leaders, and pagination; this only lays them out. */
export function Generated({ block }: { block: ResolvedBlock }) {
  const page = findGenerated(useGenerated(), block.attrs?.generatedId);
  const root = blockRootProps(block, { style: false });
  if (!page) return <div {...root} data-generated-id={String(block.attrs?.generatedId ?? "")} />;

  return (
    <nav {...root} data-generated-id={page.id} data-macro={page.macro}>
      <h1 style={styleToCss(block.style)}>{page.title}</h1>
      {page.entries.map((entry, i) => (
        <Entry key={`${entry.targetId}-${i}`} entry={entry} />
      ))}
    </nav>
  );
}
