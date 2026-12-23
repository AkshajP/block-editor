import { describe, expect, it } from "vitest";
import type { Block, ContentDoc, TableBlock } from "@block-editor/doc-model";
import { CORE_BASE } from "@block-editor/template";
import { resolve } from "./resolve";
import { cellRole, colWidths, tableProblems } from "./tables";
import { blocks } from "./__tests__/helpers";
import type { ResolvedBlock } from "./types";

const p = (id: string, text: string): Block => ({ id, type: "paragraph", attrs: {}, text: text ? [{ text }] : [] }) as Block;
const row = (id: string, cells: string[]): Block =>
  ({ id, type: "tableRow", attrs: {}, children: cells.map((t, i) => ({ id: `${id}_${i}`, type: "tableCell", attrs: {}, children: [p(`${id}_${i}_p`, t)] })) }) as Block;
const table = (attrs: Partial<TableBlock["attrs"]>, rows: string[][]): TableBlock =>
  ({
    id: "blk_t",
    type: "table",
    attrs: { title: [{ text: "Results" }], numbered: true, header: "firstRow", columns: rows[0]?.length ?? 1, ...attrs },
    children: rows.map((cells, i) => row(`blk_r${i}`, cells)),
  }) as TableBlock;
const doc = (body: Block[]): ContentDoc => ({ schemaVersion: 1, regions: { front: { blocks: body, role: "front" } } });

describe("cellRole", () => {
  const attrs = (header: TableBlock["attrs"]["header"]) => ({ ...table({ header, cols: [{}, { numeric: true }] }, [["a", "b"]]).attrs });
  it("makes the header row column headings and the header column row headings", () => {
    expect(cellRole(attrs("firstRow"), 0, 1)).toEqual({ role: "head", scope: "col" });
    expect(cellRole(attrs("firstRow"), 1, 0)).toEqual({});
    expect(cellRole(attrs("firstColumn"), 0, 0)).toEqual({ role: "rowHead", scope: "row" });
    expect(cellRole(attrs("both"), 0, 0)).toEqual({ role: "head", scope: "col" });
    expect(cellRole(attrs("both"), 2, 0)).toEqual({ role: "rowHead", scope: "row" });
  });
  it("marks body cells of numeric columns, never headings", () => {
    expect(cellRole(attrs("firstRow"), 1, 1)).toEqual({ role: "numeric" });
    expect(cellRole(attrs("firstRow"), 0, 1)).toEqual({ role: "head", scope: "col" });
    expect(cellRole(attrs("none"), 0, 1)).toEqual({ role: "numeric" });
  });
});

describe("colWidths", () => {
  const widths = (cols: TableBlock["attrs"]["cols"], columns = 3) => colWidths({ ...table({}, [["a"]]).attrs, columns, cols });
  it("normalises relative widths to percentages", () => {
    expect(widths([{ width: 1 }, { width: 1 }, { width: 2 }])).toEqual([25, 25, 50]);
    expect(widths([{ width: 30 }, { width: 30 }, { width: 40 }])).toEqual([30, 30, 40]);
  });
  it("gives columns without a width the average of the others", () => {
    expect(widths([{ width: 2 }, {}, { width: 4 }])).toEqual([22.22, 33.33, 44.44]);
  });
  it("ignores missing or mismatched settings", () => {
    expect(widths(undefined)).toBeUndefined();
    expect(widths([{}, { numeric: true }, {}])).toBeUndefined();
    expect(widths([{ width: 1 }, { width: 1 }])).toBeUndefined();
  });
});

describe("tableProblems", () => {
  const codes = (t: TableBlock) => tableProblems(t).map((x) => `${x.code}: ${x.message}`);
  it("accepts a well-formed table", () => {
    expect(codes(table({}, [["Name", "Score"], ["A", "1"]]))).toEqual([]);
  });
  it("reports ragged rows, mismatched column settings and a lone header row", () => {
    expect(codes(table({ columns: 2, cols: [{}] }, [["Name", "Score"], ["A"]]))).toEqual([
      "TABLE_SHAPE: Row 2 has 1 cells; the table has 2 columns",
      "TABLE_SHAPE: Column settings list 1 columns, but the table has 2; widths are ignored",
    ]);
    expect(codes(table({}, [["Name", "Score"]]))).toEqual(["TABLE_SHAPE: The table has a header row but no other rows"]);
  });
  it("reports empty headings, except the corner of a two-way table", () => {
    expect(codes(table({}, [["Name", ""], ["A", "1"]]))).toEqual(["TABLE_EMPTY_HEADER: The heading of column 2 is empty"]);
    expect(codes(table({ header: "both" }, [["", "Score"], ["", "1"]]))).toEqual(["TABLE_EMPTY_HEADER: The heading of row 2 is empty"]);
    expect(codes(table({}, [["", "", "C", ""], ["a", "b", "c", "d"]]))).toEqual(["TABLE_EMPTY_HEADER: The headings of columns 1, 2 and 4 are empty"]);
  });
});

describe("resolving tables (core-base)", () => {
  const t = table(
    { header: "both", cols: [{ width: 2 }, { width: 1, numeric: true }] },
    [
      ["Model", "BLEU"],
      ["Base", "31.2"],
    ]
  );
  const result = resolve(doc([t]), { title: [{ text: "T" }] }, CORE_BASE);
  const [resolved] = blocks(result, "front");
  const cells = (r: number) => resolved.children![r].children!;

  it("styles headings, row headings and numbers by their rules", () => {
    const [h0, h1] = cells(0);
    const [r0, n1] = cells(1);
    expect([h0.variant, h0.headerScope, h0.style?.bold]).toEqual(["head", "col", true]);
    expect([h1.variant, h1.headerScope]).toEqual(["head", "col"]);
    expect([r0.variant, r0.headerScope, r0.style?.bold]).toEqual(["rowHead", "row", true]);
    expect([n1.variant, n1.headerScope, n1.style?.align]).toEqual(["numeric", undefined, "right"]);
  });

  it("gives paragraphs in cells the cell rule, not body text", () => {
    const para = cells(1)[1].children![0] as ResolvedBlock;
    expect(para.variant).toBe("cell");
    expect(para.style?.indentFirstLine).toBeUndefined();
    expect(para.style?.align).toBeUndefined();
  });

  it("resolves the column widths", () => {
    expect(resolved.colWidths).toEqual([66.67, 33.33]);
    expect(result.diagnostics.filter((d) => d.blockId === "blk_t")).toEqual([]);
  });

  it("reports table problems on the table", () => {
    const bad = resolve(doc([table({}, [["Name", ""], ["A", "1"]])]), { title: [{ text: "T" }] }, CORE_BASE);
    expect(bad.diagnostics.filter((d) => d.blockId === "blk_t").map((d) => d.code)).toEqual(["TABLE_EMPTY_HEADER"]);
  });
});
