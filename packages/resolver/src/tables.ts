import type { Block, Inline, TableBlock, TableColumn } from "@block-editor/doc-model";

/** What the resolver knows about a block from the table around it. */
export interface TableContext {
  /** A row of this table, at this index. */
  table?: { attrs: TableBlock["attrs"]; row: number };
  /** A cell: its role, which picks its rule (`tableCell#head`, …). */
  cell?: { role?: CellRole; scope?: "col" | "row" };
  /** Somewhere inside a cell: paragraphs take `paragraph#cell`. */
  inCell?: boolean;
}

export type CellRole = "head" | "rowHead" | "numeric";

/** A cell's role from its position: a column heading (header row), a row
 * heading (header column), a number (numeric column), or plain. */
export function cellRole(attrs: TableBlock["attrs"], row: number, col: number): TableContext["cell"] {
  const headRow = (attrs.header === "firstRow" || attrs.header === "both") && row === 0;
  const headCol = (attrs.header === "firstColumn" || attrs.header === "both") && col === 0;
  if (headRow) return { role: "head", scope: "col" };
  if (headCol) return { role: "rowHead", scope: "row" };
  return attrs.cols?.[col]?.numeric ? { role: "numeric" } : {};
}

/** The author's relative column widths as percentages summing to 100, or
 * undefined when none are set or they don't fit the table. Columns without
 * a width get the average of the others. */
export function colWidths(attrs: TableBlock["attrs"]): number[] | undefined {
  const cols: (TableColumn | undefined)[] | undefined = attrs.cols;
  if (!cols || cols.length !== attrs.columns || attrs.columns < 1) return undefined;
  const set = cols.map((c) => (c?.width !== undefined && c.width > 0 && Number.isFinite(c.width) ? c.width : undefined));
  const given = set.filter((w): w is number => w !== undefined);
  if (given.length === 0) return undefined;
  const fill = given.reduce((a, b) => a + b, 0) / given.length;
  const weights = set.map((w) => w ?? fill);
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => Math.round((w / total) * 10000) / 100);
}

function cellText(cell: Block): string {
  const parts: string[] = [];
  const visit = (b: Block) => {
    const text = (b as { text?: Inline[] }).text;
    if (Array.isArray(text)) for (const i of text) parts.push("text" in i ? i.text : i.type === "abbr" ? i.short : "x");
    if (b.type === "figure") parts.push("x");
    for (const c of (b as { children?: Block[] }).children ?? []) visit(c);
  };
  visit(cell);
  return parts.join("").trim();
}

/** Problems with a table's shape and headings, as warning messages. */
export function tableProblems(table: TableBlock): { code: "TABLE_SHAPE" | "TABLE_EMPTY_HEADER"; message: string }[] {
  const out: { code: "TABLE_SHAPE" | "TABLE_EMPTY_HEADER"; message: string }[] = [];
  const { attrs } = table;
  const rows = table.children.map((r) => (r as { children?: Block[] }).children ?? []);
  rows.forEach((cells, r) => {
    if (cells.length !== attrs.columns) {
      out.push({ code: "TABLE_SHAPE", message: `Row ${r + 1} has ${cells.length} cells; the table has ${attrs.columns} columns` });
    }
  });
  if (attrs.cols && attrs.cols.length !== attrs.columns) {
    out.push({ code: "TABLE_SHAPE", message: `Column settings list ${attrs.cols.length} columns, but the table has ${attrs.columns}; widths are ignored` });
  }
  const headRow = attrs.header === "firstRow" || attrs.header === "both";
  if (headRow && rows.length === 1) out.push({ code: "TABLE_SHAPE", message: "The table has a header row but no other rows" });
  if (headRow && rows[0]) {
    const empty = rows[0].flatMap((cell, c) => (!cellText(cell) && !(c === 0 && attrs.header === "both") ? [c + 1] : []));
    if (empty.length) out.push({ code: "TABLE_EMPTY_HEADER", message: emptyHeadings("column", empty) });
  }
  if (attrs.header === "firstColumn" || attrs.header === "both") {
    const empty = rows.flatMap((cells, r) => ((r > 0 || attrs.header !== "both") && cells[0] && !cellText(cells[0]) ? [r + 1] : []));
    if (empty.length) out.push({ code: "TABLE_EMPTY_HEADER", message: emptyHeadings("row", empty) });
  }
  return out;
}

/** "The heading of column 2 is empty", "The headings of columns 1, 2 and 4 are empty". */
function emptyHeadings(what: "column" | "row", n: number[]): string {
  if (n.length === 1) return `The heading of ${what} ${n[0]} is empty`;
  return `The headings of ${what}s ${n.slice(0, -1).join(", ")} and ${n[n.length - 1]} are empty`;
}
