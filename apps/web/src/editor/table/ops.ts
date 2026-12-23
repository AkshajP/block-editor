import type { Block, BlockId, Inline, TableBlock, TableColumn } from "@block-editor/doc-model";

import { fromPlainText, plainText } from "../plain";

/** Pure edits of a table block. Every function returns a new block and
 * keeps the ids of the rows and cells it moves, so diagnostics and the
 * caret follow them; inserted rows and cells get ids from `newId`. Header
 * rows and columns are positional: whatever row is first is the header
 * row. */

export type NewId = () => BlockId;
type Row = Block & { type: "tableRow"; children: Block[] };

export interface CellPos {
  r: number;
  c: number;
}

/** A rectangle of cells, inclusive, with r0 ≤ r1 and c0 ≤ c1. */
export interface CellRange {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

export function rangeOf(a: CellPos, b: CellPos): CellRange {
  return {
    r0: Math.min(a.r, b.r),
    c0: Math.min(a.c, b.c),
    r1: Math.max(a.r, b.r),
    c1: Math.max(a.c, b.c),
  };
}

export function rowsOf(t: TableBlock): Row[] {
  return t.children as Row[];
}

/** The number of columns the table shows: its declared count, or more when
 * a row is longer. */
export function columnCount(t: TableBlock): number {
  return Math.max(t.attrs.columns, ...rowsOf(t).map((r) => r.children.length), 1);
}

const paragraph = (newId: NewId, text: Inline[] = []): Block => ({ id: newId(), type: "paragraph", attrs: {}, text }) as Block;

export const emptyCell = (newId: NewId): Block =>
  ({
    id: newId(),
    type: "tableCell",
    attrs: {},
    children: [paragraph(newId)],
  }) as Block;

const newRow = (newId: NewId, columns: number): Row =>
  ({
    id: newId(),
    type: "tableRow",
    attrs: {},
    children: Array.from({ length: columns }, () => emptyCell(newId)),
  }) as Row;

/** A cell's text: its first paragraph, as plain text. */
export function cellText(cell: Block | undefined): string {
  const p = (cell as { children?: Block[] } | undefined)?.children?.[0];
  return p && p.type === "paragraph" ? plainText(p.text) : "";
}

/** The cell with its first paragraph's text replaced (other content kept). */
export function withCellText(cell: Block, text: string, newId: NewId): Block {
  const children = (cell as { children?: Block[] }).children ?? [];
  const first = children[0];
  if (first && first.type === "paragraph") {
    const next = fromPlainText(text, first.text);
    return next === first.text
      ? cell
      : ({
          ...cell,
          children: [{ ...first, text: next }, ...children.slice(1)],
        } as Block);
  }
  return {
    ...cell,
    children: [paragraph(newId, fromPlainText(text, undefined)), ...children],
  } as Block;
}

function withRows(t: TableBlock, rows: Block[], attrs: Partial<TableBlock["attrs"]> = {}): TableBlock {
  const next = { ...t.attrs, ...attrs };
  if (next.cols && next.cols.every((c) => c.width === undefined && !c.numeric)) delete next.cols;
  if ("cols" in attrs && attrs.cols === undefined) delete next.cols;
  return { ...t, attrs: next, children: rows };
}

/** Column settings as a full list (one entry per column), or undefined
 * when the table has none. */
function colsOf(t: TableBlock): TableColumn[] | undefined {
  if (!t.attrs.cols) return undefined;
  const n = columnCount(t);
  return Array.from({ length: n }, (_, i) => t.attrs.cols?.[i] ?? {});
}

/** Every row padded to the column count, and column settings to match. */
export function normalizeTable(t: TableBlock, newId: NewId): TableBlock {
  const n = columnCount(t);
  const rows = rowsOf(t).map((r) =>
    r.children.length >= n
      ? r
      : ({
          ...r,
          children: [...r.children, ...Array.from({ length: n - r.children.length }, () => emptyCell(newId))],
        } as Row),
  );
  const cols = colsOf(t);
  const same = n === t.attrs.columns && rows.every((r, i) => r === rowsOf(t)[i]) && (!t.attrs.cols || t.attrs.cols.length === n);
  return same ? t : withRows(t, rows, { columns: n, ...(cols ? { cols } : {}) });
}

export function insertRow(t: TableBlock, at: number, newId: NewId): TableBlock {
  const rows = [...rowsOf(t)];
  rows.splice(Math.max(0, Math.min(at, rows.length)), 0, newRow(newId, columnCount(t)));
  return withRows(t, rows);
}

export function insertColumn(t: TableBlock, at: number, newId: NewId): TableBlock {
  const n = columnCount(t);
  const i = Math.max(0, Math.min(at, n));
  const rows = rowsOf(t).map((r) => {
    const children = [...r.children];
    while (children.length < n) children.push(emptyCell(newId));
    children.splice(i, 0, emptyCell(newId));
    return { ...r, children } as Row;
  });
  const cols = colsOf(t);
  if (cols) {
    // A new column takes an average share when the author set widths.
    const widths = cols.map((c) => c.width).filter((w): w is number => w !== undefined);
    const avg = widths.length ? widths.reduce((a, b) => a + b, 0) / widths.length : undefined;
    cols.splice(i, 0, avg !== undefined ? { width: avg } : {});
  }
  return withRows(t, rows, { columns: n + 1, ...(cols ? { cols } : {}) });
}

/** Delete rows r0..r1; the table keeps at least one row. */
export function deleteRows(t: TableBlock, r0: number, r1: number): TableBlock {
  const rows = rowsOf(t);
  if (r1 - r0 + 1 >= rows.length) return t;
  return withRows(
    t,
    rows.filter((_, i) => i < r0 || i > r1),
  );
}

/** Delete columns c0..c1; the table keeps at least one column. */
export function deleteColumns(t: TableBlock, c0: number, c1: number): TableBlock {
  const n = columnCount(t);
  if (c1 - c0 + 1 >= n) return t;
  const keep = (_: unknown, i: number) => i < c0 || i > c1;
  const rows = rowsOf(t).map((r) => ({ ...r, children: r.children.filter(keep) }) as Row);
  const cols = colsOf(t)?.filter(keep);
  return withRows(t, rows, {
    columns: n - (c1 - c0 + 1),
    ...(cols ? { cols } : {}),
  });
}

/** Move items from..to (inclusive) so they sit at boundary `target`
 * (0..length, counted before the move). */
export function moveSpan<T>(items: T[], from: number, to: number, target: number): T[] {
  if (target >= from && target <= to + 1) return items;
  const span = items.slice(from, to + 1);
  const rest = [...items.slice(0, from), ...items.slice(to + 1)];
  const at = target > to ? target - span.length : target;
  rest.splice(at, 0, ...span);
  return rest;
}

/** Where a span moved to `target` starts after the move. */
export function movedIndex(from: number, to: number, target: number): number {
  if (target >= from && target <= to + 1) return from;
  return target > to ? target - (to - from + 1) : target;
}

export function moveRows(t: TableBlock, from: number, to: number, target: number): TableBlock {
  const rows = rowsOf(t);
  const moved = moveSpan(rows, from, to, target);
  return moved === rows ? t : withRows(t, moved);
}

export function moveColumns(t: TableBlock, from: number, to: number, target: number, newId: NewId): TableBlock {
  if (target >= from && target <= to + 1) return t;
  t = normalizeTable(t, newId);
  const rows = rowsOf(t).map((r) => ({ ...r, children: moveSpan(r.children, from, to, target) }) as Row);
  const cols = colsOf(t);
  return withRows(t, rows, cols ? { cols: moveSpan(cols, from, to, target) } : {});
}

/** A deep copy of a block with fresh ids. */
function copyBlock(b: Block, newId: NewId): Block {
  const children = (b as { children?: Block[] }).children;
  const attrs = { ...(b.attrs as Record<string, unknown>) };
  delete attrs.slot;
  return {
    ...b,
    id: newId(),
    attrs,
    ...(children ? { children: children.map((c) => copyBlock(c, newId)) } : {}),
  } as Block;
}

export function duplicateRow(t: TableBlock, r: number, newId: NewId): TableBlock {
  const rows = [...rowsOf(t)];
  rows.splice(r + 1, 0, copyBlock(rows[r], newId) as Row);
  return withRows(t, rows);
}

export function duplicateColumn(t: TableBlock, c: number, newId: NewId): TableBlock {
  const n = columnCount(t);
  const rows = rowsOf(t).map((r) => {
    const children = [...r.children];
    while (children.length < n) children.push(emptyCell(newId));
    children.splice(c + 1, 0, copyBlock(children[c], newId));
    return { ...r, children } as Row;
  });
  const cols = colsOf(t);
  cols?.splice(c + 1, 0, { ...cols[c] });
  return withRows(t, rows, { columns: n + 1, ...(cols ? { cols } : {}) });
}

/** Empty every cell in the range (cells keep their ids; extra content in
 * them goes). */
export function clearRange(t: TableBlock, range: CellRange, newId: NewId): TableBlock {
  let changed = false;
  const rows = rowsOf(t).map((r, i) => {
    if (i < range.r0 || i > range.r1) return r;
    return {
      ...r,
      children: r.children.map((cell, j) => {
        if (j < range.c0 || j > range.c1) return cell;
        const children = (cell as { children?: Block[] }).children ?? [];
        if (children.length === 1 && children[0].type === "paragraph" && children[0].text.length === 0) return cell;
        changed = true;
        const first = children[0];
        return {
          ...cell,
          children: [first?.type === "paragraph" ? { ...first, text: [] } : paragraph(newId)],
        } as Block;
      }),
    } as Row;
  });
  return changed ? withRows(t, rows) : t;
}

/** The table's header row count (0 or 1). */
export function headRowCount(t: TableBlock): number {
  return t.attrs.header === "firstRow" || t.attrs.header === "both" ? 1 : 0;
}

/** Numbers compare as numbers ("9" < "10", "1,200" = 1200, "12%"), text
 * by its natural order; empty cells always sort last. */
export function compareCells(a: string, b: string): number {
  const ta = a.trim();
  const tb = b.trim();
  if (!ta || !tb) return !ta && !tb ? 0 : ta ? -1 : 1;
  const num = (s: string) => {
    const m = /^[-+−]?[$€£¥]?\s*[-+−]?\d[\d,]*(\.\d+)?\s*%?$/.exec(s);
    return m ? Number(s.replace(/[^\d.\-+−]/g, "").replace("−", "-")) : NaN;
  };
  const na = num(ta);
  const nb = num(tb);
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
  return ta.localeCompare(tb, undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

/** Sort the rows below the header row by one column. Stable; empty cells
 * last in both directions. */
export function sortRows(t: TableBlock, c: number, direction: "asc" | "desc"): TableBlock {
  const rows = rowsOf(t);
  const head = headRowCount(t);
  const body = rows.slice(head).map((r, i) => ({ r, i, text: cellText(r.children[c]) }));
  body.sort((x, y) => {
    const xe = !x.text.trim();
    const ye = !y.text.trim();
    if (xe || ye) return xe === ye ? x.i - y.i : xe ? 1 : -1;
    const d = compareCells(x.text, y.text);
    return (direction === "asc" ? d : -d) || x.i - y.i;
  });
  const sorted = [...rows.slice(0, head), ...body.map((b) => b.r)];
  return sorted.every((r, i) => r === rows[i]) ? t : withRows(t, sorted);
}

/** Grow or shrink to `rows` × `cols` (keeping at least one of each). */
export function resizeTable(t: TableBlock, rows: number, cols: number, newId: NewId): TableBlock {
  let next = normalizeTable(t, newId);
  while (columnCount(next) < cols) next = insertColumn(next, columnCount(next), newId);
  if (columnCount(next) > cols) next = deleteColumns(next, Math.max(cols, 1), columnCount(next) - 1);
  while (rowsOf(next).length < rows) next = insertRow(next, rowsOf(next).length, newId);
  if (rowsOf(next).length > rows) next = deleteRows(next, Math.max(rows, 1), rowsOf(next).length - 1);
  return next;
}

/** Change one column's settings (numeric, width). */
export function setColumn(t: TableBlock, c: number, patch: Partial<TableColumn>): TableBlock {
  const cols = colsOf(t) ?? Array.from({ length: columnCount(t) }, (): TableColumn => ({}));
  const entry = { ...cols[c], ...patch };
  for (const k of Object.keys(entry) as (keyof TableColumn)[]) if (entry[k] === undefined || entry[k] === false) delete entry[k];
  cols[c] = entry;
  return withRows(t, t.children, { cols });
}

/** Set every column's relative width, or clear them all (`undefined`). */
export function setWidths(t: TableBlock, widths: number[] | undefined): TableBlock {
  const cols = (colsOf(t) ?? Array.from({ length: columnCount(t) }, (): TableColumn => ({}))).map((c, i) => {
    const next = { ...c };
    if (widths) next.width = widths[i];
    else delete next.width;
    return next;
  });
  return withRows(t, t.children, { cols });
}

/** The author's widths as percentages of the table (summing to 100), or
 * undefined when none are set. Mirrors the resolver's `colWidths`. */
export function widthPercents(t: TableBlock): number[] | undefined {
  const cols = colsOf(t);
  if (!cols) return undefined;
  const given = cols.map((c) => c.width).filter((w): w is number => w !== undefined && w > 0);
  if (given.length === 0) return undefined;
  const fill = given.reduce((a, b) => a + b, 0) / given.length;
  const weights = cols.map((c) => (c.width !== undefined && c.width > 0 ? c.width : fill));
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => (w / total) * 100);
}

// ---------------------------------------------------------------------------
// Clipboard
// ---------------------------------------------------------------------------

/** The text of a range of cells, row by row. */
export function rangeText(t: TableBlock, range: CellRange): string[][] {
  return rowsOf(t)
    .slice(range.r0, range.r1 + 1)
    .map((r) => Array.from({ length: range.c1 - range.c0 + 1 }, (_, j) => cellText(r.children[range.c0 + j])));
}

/** Tab-separated values, quoting cells that hold tabs, newlines or quotes. */
export function toTsv(grid: string[][]): string {
  const cell = (s: string) => (/[\t\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return grid.map((row) => row.map(cell).join("\t")).join("\n");
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function toHtml(grid: string[][]): string {
  return `<table>${grid.map((row) => `<tr>${row.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`).join("")}</table>`;
}

/** Tab-separated text as rows of cells (spreadsheets quote cells holding
 * tabs, newlines or quotes). */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let i = 0;
  const s = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  let atStart = true;
  while (i < s.length) {
    const ch = s[i];
    if (atStart && ch === '"') {
      // A quoted cell runs to the next lone quote.
      let j = i + 1;
      let value = "";
      while (j < s.length) {
        if (s[j] === '"' && s[j + 1] === '"') {
          value += '"';
          j += 2;
        } else if (s[j] === '"') break;
        else value += s[j++];
      }
      if (j < s.length && (s[j + 1] === "\t" || s[j + 1] === "\n" || j + 1 === s.length)) {
        cell = value;
        i = j + 1;
        atStart = false;
        continue;
      }
    }
    atStart = false;
    if (ch === "\t") {
      row.push(cell);
      cell = "";
      atStart = true;
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      atStart = true;
    } else cell += ch;
    i++;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

/** The cells of the first HTML table in a clipboard fragment (Excel,
 * Google Sheets, Word, web pages), as plain text; null without one. */
export function parseHtmlTable(html: string, parse: (html: string) => Document): string[][] | null {
  const table = parse(html).querySelector("table");
  if (!table) return null;
  const rows = [...table.querySelectorAll("tr")].map((tr) =>
    [...tr.querySelectorAll("th, td")].flatMap((cell) => {
      const text = (cell.textContent ?? "").replace(/\s+/g, " ").trim();
      const span = Math.max(1, Math.min(Number(cell.getAttribute("colspan")) || 1, 50));
      return [text, ...Array.from({ length: span - 1 }, () => "")];
    }),
  );
  return rows.length ? rows : null;
}

/** What a paste brings: a grid of cells when it holds more than one cell
 * (an HTML table, or text with tabs or line breaks), else null (an
 * ordinary paste into one cell). */
export function clipboardGrid(text: string, html: string | undefined, parse?: (html: string) => Document): string[][] | null {
  const fromHtml = html && parse ? parseHtmlTable(html, parse) : null;
  const grid = fromHtml ?? (/[\t\n]/.test(text.replace(/\r?\n$/, "")) ? parseTsv(text) : null);
  if (!grid || (grid.length === 1 && grid[0].length === 1)) return null;
  const width = Math.max(...grid.map((r) => r.length));
  return grid.map((r) => [...r, ...Array.from({ length: width - r.length }, () => "")]);
}

/** Write a grid of text into the table from `at`, growing it to fit. */
export function pasteGrid(t: TableBlock, at: CellPos, grid: string[][], newId: NewId): TableBlock {
  const height = grid.length;
  const width = Math.max(...grid.map((r) => r.length), 0);
  let next = resizeTable(t, Math.max(rowsOf(t).length, at.r + height), Math.max(columnCount(t), at.c + width), newId);
  const rows = rowsOf(next).map((r, i) => {
    const line = grid[i - at.r];
    if (!line) return r;
    return {
      ...r,
      children: r.children.map((cell, j) => (j >= at.c && j - at.c < line.length ? withCellText(cell, line[j - at.c], newId) : cell)),
    } as Row;
  });
  next = withRows(next, rows);
  return next;
}

/** Write one text into every cell of a range. */
export function fillRange(t: TableBlock, range: CellRange, text: string, newId: NewId): TableBlock {
  const rows = rowsOf(t).map((r, i) =>
    i < range.r0 || i > range.r1
      ? r
      : ({
          ...r,
          children: r.children.map((cell, j) => (j < range.c0 || j > range.c1 ? cell : withCellText(cell, text, newId))),
        } as Row),
  );
  return withRows(t, rows);
}

/** Set one cell's text. */
export function setCellText(t: TableBlock, at: CellPos, text: string, newId: NewId): TableBlock {
  const rows = rowsOf(t);
  const row = rows[at.r];
  const cell = row?.children[at.c];
  if (!cell) return t;
  const next = withCellText(cell, text, newId);
  if (next === cell) return t;
  return withRows(
    t,
    rows.map((r, i) =>
      i === at.r
        ? ({
            ...r,
            children: r.children.map((c, j) => (j === at.c ? next : c)),
          } as Row)
        : r,
    ),
  );
}
