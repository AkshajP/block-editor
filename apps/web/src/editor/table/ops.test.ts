import type { Block, BlockId, TableBlock } from "@block-editor/doc-model";
import { describe, expect, it } from "vitest";

import {
  cellText,
  clearRange,
  clipboardGrid,
  compareCells,
  deleteColumns,
  deleteRows,
  duplicateColumn,
  duplicateRow,
  insertColumn,
  insertRow,
  moveColumns,
  movedIndex,
  moveRows,
  moveSpan,
  normalizeTable,
  parseTsv,
  pasteGrid,
  rangeText,
  resizeTable,
  setCellText,
  setColumn,
  setWidths,
  sortRows,
  toTsv,
  widthPercents,
} from "./ops";

const ids = () => {
  let n = 0;
  return () => `blk_n${n++}` as BlockId;
};

const table = (grid: string[][], attrs: Partial<TableBlock["attrs"]> = {}): TableBlock => ({
  id: "blk_t" as BlockId,
  type: "table",
  attrs: {
    title: [],
    numbered: true,
    header: "firstRow",
    columns: Math.max(...grid.map((r) => r.length)),
    ...attrs,
  },
  children: grid.map(
    (row, r) =>
      ({
        id: `blk_r${r}`,
        type: "tableRow",
        attrs: {},
        children: row.map((text, c) => ({
          id: `blk_c${r}${c}`,
          type: "tableCell",
          attrs: {},
          children: [
            {
              id: `blk_p${r}${c}`,
              type: "paragraph",
              attrs: {},
              text: text ? [{ text }] : [],
            },
          ],
        })),
      }) as Block,
  ),
});

const texts = (t: TableBlock) => t.children.map((r) => (r as { children: Block[] }).children.map(cellText));
const cellIds = (t: TableBlock) => t.children.map((r) => (r as { children: Block[] }).children.map((c) => c.id));

const T = () =>
  table([
    ["Name", "Score"],
    ["Ann", "9"],
    ["Bob", "10"],
  ]);

describe("inserting and deleting", () => {
  it("inserts an empty row at any boundary", () => {
    const t = insertRow(T(), 1, ids());
    expect(texts(t)).toEqual([
      ["Name", "Score"],
      ["", ""],
      ["Ann", "9"],
      ["Bob", "10"],
    ]);
    expect(t.children[1].id).toBe("blk_n0");
  });

  it("inserts a column in every row and counts it", () => {
    const t = insertColumn(T(), 0, ids());
    expect(texts(t)).toEqual([
      ["", "Name", "Score"],
      ["", "Ann", "9"],
      ["", "Bob", "10"],
    ]);
    expect(t.attrs.columns).toBe(3);
  });

  it("gives a new column the average width when widths are set", () => {
    const t = insertColumn(setWidths(T(), [2, 4]), 2, ids());
    expect(t.attrs.cols).toEqual([{ width: 2 }, { width: 4 }, { width: 3 }]);
  });

  it("deletes rows and columns but never the last one", () => {
    expect(texts(deleteRows(T(), 1, 1))).toEqual([
      ["Name", "Score"],
      ["Bob", "10"],
    ]);
    expect(deleteRows(T(), 0, 2)).toEqual(T());
    const t = deleteColumns(setColumn(T(), 1, { numeric: true }), 0, 0);
    expect(texts(t)).toEqual([["Score"], ["9"], ["10"]]);
    expect(t.attrs.columns).toBe(1);
    expect(t.attrs.cols).toEqual([{ numeric: true }]);
    expect(deleteColumns(T(), 0, 1)).toEqual(T());
  });

  it("duplicates rows and columns with fresh ids", () => {
    const r = duplicateRow(T(), 1, ids());
    expect(texts(r)).toEqual([
      ["Name", "Score"],
      ["Ann", "9"],
      ["Ann", "9"],
      ["Bob", "10"],
    ]);
    expect(r.children[2].id).not.toBe(r.children[1].id);
    const c = duplicateColumn(T(), 0, ids());
    expect(texts(c)).toEqual([
      ["Name", "Name", "Score"],
      ["Ann", "Ann", "9"],
      ["Bob", "Bob", "10"],
    ]);
    expect(c.attrs.columns).toBe(3);
  });

  it("pads ragged rows", () => {
    const ragged = table([["a", "b"], ["c"]]);
    const t = normalizeTable(ragged, ids());
    expect(texts(t)).toEqual([
      ["a", "b"],
      ["c", ""],
    ]);
    expect(normalizeTable(t, ids())).toBe(t);
  });
});

describe("moving", () => {
  it("moves a span to a boundary", () => {
    expect(moveSpan([0, 1, 2, 3, 4], 1, 2, 5)).toEqual([0, 3, 4, 1, 2]);
    expect(moveSpan([0, 1, 2, 3, 4], 3, 3, 0)).toEqual([3, 0, 1, 2, 4]);
    expect(moveSpan([0, 1, 2], 1, 1, 2)).toEqual([0, 1, 2]);
    expect(movedIndex(1, 2, 5)).toBe(3);
    expect(movedIndex(3, 3, 0)).toBe(0);
  });

  it("moves rows, keeping their ids; a row moved to the top becomes the header", () => {
    const t = moveRows(T(), 2, 2, 0);
    expect(texts(t)).toEqual([
      ["Bob", "10"],
      ["Name", "Score"],
      ["Ann", "9"],
    ]);
    expect(t.children.map((r) => r.id)).toEqual(["blk_r2", "blk_r0", "blk_r1"]);
    expect(moveRows(T(), 1, 1, 2)).toEqual(T());
  });

  it("moves columns with their settings", () => {
    const t = moveColumns(setColumn(T(), 1, { numeric: true, width: 1 }), 1, 1, 0, ids());
    expect(texts(t)).toEqual([
      ["Score", "Name"],
      ["9", "Ann"],
      ["10", "Bob"],
    ]);
    expect(cellIds(t)[1]).toEqual(["blk_c11", "blk_c10"]);
    expect(t.attrs.cols).toEqual([{ numeric: true, width: 1 }, {}]);
  });
});

describe("cells", () => {
  it("sets and clears cell text, keeping cell ids", () => {
    const t = setCellText(T(), { r: 1, c: 1 }, "7", ids());
    expect(texts(t)[1]).toEqual(["Ann", "7"]);
    expect(setCellText(T(), { r: 1, c: 1 }, "9", ids())).toEqual(T());
    const cleared = clearRange(T(), { r0: 1, c0: 0, r1: 2, c1: 1 }, ids());
    expect(texts(cleared)).toEqual([
      ["Name", "Score"],
      ["", ""],
      ["", ""],
    ]);
    expect(cellIds(cleared)).toEqual(cellIds(T()));
  });

  it("resizes to a size", () => {
    expect(texts(resizeTable(T(), 4, 3, ids()))).toEqual([
      ["Name", "Score", ""],
      ["Ann", "9", ""],
      ["Bob", "10", ""],
      ["", "", ""],
    ]);
    expect(texts(resizeTable(T(), 1, 1, ids()))).toEqual([["Name"]]);
  });
});

describe("sorting", () => {
  it("compares numbers as numbers and text naturally", () => {
    expect(compareCells("9", "10")).toBeLessThan(0);
    expect(compareCells("1,200", "300")).toBeGreaterThan(0);
    expect(compareCells("-3", "2")).toBeLessThan(0);
    expect(compareCells("12%", "9%")).toBeGreaterThan(0);
    expect(compareCells("item 2", "item 10")).toBeLessThan(0);
    expect(compareCells("apple", "Banana")).toBeLessThan(0);
  });

  it("sorts the rows under the header, empty cells last", () => {
    const t = table([
      ["Name", "Score"],
      ["Ann", "9"],
      ["Cy", ""],
      ["Bob", "10"],
    ]);
    expect(texts(sortRows(t, 1, "asc")).map((r) => r[0])).toEqual(["Name", "Ann", "Bob", "Cy"]);
    expect(texts(sortRows(t, 1, "desc")).map((r) => r[0])).toEqual(["Name", "Bob", "Ann", "Cy"]);
    expect(texts(sortRows({ ...t, attrs: { ...t.attrs, header: "none" } }, 0, "desc")).map((r) => r[0])).toEqual([
      "Name",
      "Cy",
      "Bob",
      "Ann",
    ]);
  });
});

describe("widths", () => {
  it("sets, reads and clears relative widths", () => {
    const t = setWidths(T(), [1, 3]);
    expect(widthPercents(t)).toEqual([25, 75]);
    const cleared = setWidths(t, undefined);
    expect(cleared.attrs.cols).toBeUndefined();
    expect(widthPercents(cleared)).toBeUndefined();
  });

  it("drops column settings once nothing is set", () => {
    expect(setColumn(setColumn(T(), 0, { numeric: true }), 0, { numeric: false }).attrs.cols).toBeUndefined();
  });
});

describe("clipboard", () => {
  it("round-trips tab-separated text, quoting tabs, newlines and quotes", () => {
    const grid = [
      ["a", "b\tc"],
      ['say "hi"', "line\nbreak"],
    ];
    expect(toTsv(grid)).toBe('a\t"b\tc"\n"say ""hi"""\t"line\nbreak"');
    expect(parseTsv(toTsv(grid))).toEqual(grid);
    expect(parseTsv("x\ty\r\n1\t2\r\n")).toEqual([
      ["x", "y"],
      ["1", "2"],
    ]);
  });

  it("reads several cells, never a single one", () => {
    expect(clipboardGrid("a\tb\n1", undefined)).toEqual([
      ["a", "b"],
      ["1", ""],
    ]);
    expect(clipboardGrid("just text", undefined)).toBeNull();
    expect(clipboardGrid("one line\n", undefined)).toBeNull();
  });

  it("reads the copied range and pastes it, growing the table", () => {
    expect(rangeText(T(), { r0: 1, c0: 0, r1: 2, c1: 1 })).toEqual([
      ["Ann", "9"],
      ["Bob", "10"],
    ]);
    const t = pasteGrid(
      T(),
      { r: 2, c: 1 },
      [
        ["11", "x"],
        ["12", "y"],
      ],
      ids(),
    );
    expect(texts(t)).toEqual([
      ["Name", "Score", ""],
      ["Ann", "9", ""],
      ["Bob", "11", "x"],
      ["", "12", "y"],
    ]);
    expect(t.attrs.columns).toBe(3);
  });
});
