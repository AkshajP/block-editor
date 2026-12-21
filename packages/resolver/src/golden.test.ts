import { describe, expect, it } from "vitest";
import { ContentDocSchema, validateContentTree } from "@block-editor/doc-model";
import { CORE_BASE } from "@block-editor/template";
import { REPORT_CONTENT } from "./__fixtures__/report";
import { resolve } from "./resolve";
import { allBlocks } from "./__tests__/helpers";
import type { ResolvedBlock } from "./types";

const FIELDS = { title: [{ text: "System Design Report" }], author: "Team Platform" };

function byId(blocks: ResolvedBlock[], id: string): ResolvedBlock {
  const queue = [...blocks];
  while (queue.length) {
    const b = queue.shift()!;
    if (b.id === id) return b;
    if (b.children) queue.push(...b.children);
  }
  throw new Error(`no block ${id}`);
}

describe("golden: report × core/base", () => {
  const result = resolve(REPORT_CONTENT, FIELDS, CORE_BASE);
  const all = allBlocks(result);

  it("fixture is valid content, laid out in the template's three regions", () => {
    expect(ContentDocSchema.safeParse(REPORT_CONTENT).success).toBe(true);
    expect(validateContentTree(REPORT_CONTENT).valid).toBe(true);
    expect(result.regions.map((r) => [r.id, r.blocks.length, r.pageNumbering?.numeral ?? null, r.pageNumbering?.start ?? null])).toEqual([
      ["front", 3, "lowerRoman", 1],
      ["body", 2, "decimal", 1],
      ["back", 1, "decimal", "continue"],
    ]);
  });

  it("numbers sections, subsections, figures, and tables", () => {
    expect(byId(all, "blk_abstract").label).toBeUndefined(); // front matter
    expect(byId(all, "blk_intro").label?.text).toBe("1  ");
    expect(byId(all, "blk_design").label?.text).toBe("2  ");
    expect(byId(all, "blk_arch").label?.text).toBe("2.1  ");
    expect(byId(all, "blk_components").label?.text).toBe("2.2  ");
    expect(byId(all, "blk_fig_arch").label?.text).toBe("Figure 1: High-level architecture");
    expect(byId(all, "blk_tbl_comp").label?.text).toBe("Table 1: Components");
    expect(byId(all, "blk_fig_unnumbered").label).toBeUndefined();
    expect(byId(all, "blk_fig_second").label?.text).toBe("Figure 2: Data flow");
    expect(byId(all, "blk_ack").label).toBeUndefined(); // numbered: false
  });

  it("resolves cross-references", () => {
    const intro = byId(all, "blk_p_intro").text!;
    expect(intro[1].resolvedLabel).toBe("Section 2.1");
    expect(intro[3].resolvedLabel).toBe("Figure 1");
    expect(byId(all, "blk_p_ack").text![1].resolvedLabel).toBe("1");
  });

  it("produces no diagnostics for a complete document", () => {
    expect(result.diagnostics).toEqual([]);
  });

  it("matches the golden file", async () => {
    await expect(JSON.stringify(result, null, 2) + "\n").toMatchFileSnapshot(
      "./__golden__/report.core-base.resolved.json"
    );
  });
});
