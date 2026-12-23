"use client";

import type { TableBlock } from "@block-editor/doc-model";
import {
  ArrowDown,
  ArrowDownAZ,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpAZ,
  ChevronDown,
  Copy,
  Eraser,
  GripVertical,
  Hash,
  PanelLeft,
  PanelTop,
  Plus,
  Trash2,
} from "lucide-react";
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { newBlockId } from "../state";
import {
  type CellPos,
  type CellRange,
  cellText,
  clearRange,
  clipboardGrid,
  columnCount,
  deleteColumns,
  deleteRows,
  duplicateColumn,
  duplicateRow,
  fillRange,
  headRowCount,
  insertColumn,
  insertRow,
  moveColumns,
  movedIndex,
  moveRows,
  pasteGrid,
  rangeOf,
  rangeText,
  rowsOf,
  setCellText,
  setColumn,
  setWidths,
  sortRows,
  toHtml,
  toTsv,
  widthPercents,
} from "./ops";

/** The narrowest a column is drawn before the table scrolls sideways. */
const MIN_COL_PX = 96;
/** The narrowest a column can be dragged, in % of the table. */
const MIN_COL_PCT = 5;
/** How far a press moves before it's a drag. */
const DRAG_SLOP = 4;

type Axis = "row" | "col";

/** What's selected as a block of cells (the focused cell alone is not a
 * selection: it's being edited). */
type Selection = { kind: "cells"; anchor: CellPos; focus: CellPos } | { kind: "row" | "col"; from: number; to: number };

/** Row and column positions in the stage (the scrolling content box). */
interface Geometry {
  left: number;
  top: number;
  width: number;
  height: number;
  rows: { top: number; height: number }[];
  cols: { left: number; width: number }[];
}

interface Press {
  axis: Axis;
  index: number;
  from: number;
  to: number;
  pointerId: number;
  start: { x: number; y: number };
  /** Pointer position in the stage, minus the dragged span's start. */
  grab: number;
  dragging: boolean;
}

interface Drag {
  axis: Axis;
  from: number;
  to: number;
  /** The pointer, in stage coordinates along the axis. */
  at: number;
  grab: number;
  /** The boundary the span would move to (0..count). */
  target: number;
}

interface MenuState {
  kind: Axis | "cell";
  /** The row or column (row/col menus) or the cell (cell menu). */
  index: number;
  cell?: CellPos;
  rect: { left: number; top: number; width: number; height: number };
}

const parseHtml = (html: string) => new DOMParser().parseFromString(html, "text/html");


function selectionRange(sel: Selection, rows: number, cols: number): CellRange {
  if (sel.kind === "cells") return rangeOf(sel.anchor, sel.focus);
  return sel.kind === "row" ? { r0: sel.from, r1: sel.to, c0: 0, c1: cols - 1 } : { r0: 0, r1: rows - 1, c0: sel.from, c1: sel.to };
}

const inRange = (range: CellRange | null, r: number, c: number) =>
  !!range && r >= range.r0 && r <= range.r1 && c >= range.c0 && c <= range.c1;

/** The nearest ancestor that scrolls vertically. */
function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if ((overflowY === "auto" || overflowY === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/** The table grid: cells as text areas, plus the chrome around them —
 * insert rails (the dots between rows and columns), row and column
 * handles (drag to move, click for a menu), column resizing, cell ranges
 * (drag or shift-click; copy, cut, paste, delete), and keyboard movement. */
export function TableGrid({ table: t, commit, readOnly }: { table: TableBlock; commit: (next: TableBlock) => void; readOnly: boolean }) {
  const rows = rowsOf(t);
  const nRows = rows.length;
  const nCols = columnCount(t);
  const headRows = headRowCount(t);
  const headCol = t.attrs.header === "firstColumn" || t.attrs.header === "both";

  const scrollerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const proxyRef = useRef<HTMLTextAreaElement>(null);
  /** A cell to focus; `after` is the table it waits to see replaced (by a
   * change that's on its way through the editor) before it applies. */
  const pendingFocus = useRef<{
    r: number;
    c: number;
    caret: "start" | "end";
    after: TableBlock | null;
  } | null>(null);
  const cellDrag = useRef<CellPos | null>(null);
  const press = useRef<Press | null>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);

  const [geo, setGeo] = useState<Geometry | null>(null);
  const [hover, setHover] = useState<{ r: number | null; c: number | null }>({
    r: null,
    c: null,
  });
  const [insertHover, setInsertHover] = useState<{
    axis: Axis;
    at: number;
  } | null>(null);
  const [focused, setFocused] = useState<CellPos | null>(null);
  const [sel, setSel] = useState<Selection | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [draftWidths, setDraftWidths] = useState<number[] | null>(null);
  const [shadows, setShadows] = useState({ left: false, right: false });

  const range = sel ? selectionRange(sel, nRows, nCols) : null;
  const widths = draftWidths ?? widthPercents(t) ?? Array.from({ length: nCols }, () => 100 / nCols);
  const newId = newBlockId;

  // ---- geometry -----------------------------------------------------------

  const measure = useCallback(() => {
    const stage = stageRef.current;
    const table = tableRef.current;
    const scroller = scrollerRef.current;
    if (!stage || !table) return;
    const s = stage.getBoundingClientRect();
    const tr = table.getBoundingClientRect();
    const trs = [...table.rows];
    const first = trs[0];
    setGeo({
      left: tr.left - s.left,
      top: tr.top - s.top,
      width: tr.width,
      height: tr.height,
      rows: trs.map((row) => {
        const b = row.getBoundingClientRect();
        return { top: b.top - s.top, height: b.height };
      }),
      cols: first
        ? [...first.cells].map((cell) => {
            const b = cell.getBoundingClientRect();
            return { left: b.left - s.left, width: b.width };
          })
        : [],
    });
    if (scroller) {
      setShadows({
        left: scroller.scrollLeft > 1,
        right: scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1,
      });
    }
  }, []);

  useLayoutEffect(measure, [measure, t, draftWidths]);
  useEffect(() => {
    const table = tableRef.current;
    if (!table) return;
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    return () => observer.disconnect();
  }, [measure]);

  /** Row boundary `i` (0..nRows) and column boundary `i` (0..nCols), in stage coordinates. */
  const rowEdge = (i: number) => (!geo ? 0 : i < geo.rows.length ? geo.rows[i].top : geo.top + geo.height);
  const colEdge = (i: number) => (!geo ? 0 : i < geo.cols.length ? geo.cols[i].left : geo.left + geo.width);

  // ---- focus --------------------------------------------------------------

  const cellEl = (r: number, c: number) => stageRef.current?.querySelector<HTMLTextAreaElement>(`textarea[data-cell="${r}:${c}"]`) ?? null;

  const focusCell = (r: number, c: number, caret: "start" | "end" = "end", afterCommit = false) => {
    setSel(null);
    pendingFocus.current = { r, c, caret, after: afterCommit ? t : null };
    applyFocus();
  };

  /** Commit a change, then focus a cell of the changed table. */
  const commitAndFocus = (next: TableBlock, r: number, c: number, caret: "start" | "end" = "end") => {
    if (readOnly) return;
    const changed = next !== t;
    if (changed) commit(next);
    focusCell(r, c, caret, changed);
  };

  const applyFocus = () => {
    const want = pendingFocus.current;
    if (!want || want.after === t) return;
    const el = cellEl(want.r, want.c);
    if (!el) return;
    pendingFocus.current = null;
    el.focus();
    const at = want.caret === "start" ? 0 : el.value.length;
    el.setSelectionRange(at, at);
  };

  // After a change re-renders the grid, the cell it targets takes the focus.
  useLayoutEffect(() => {
    applyFocus();
  });

  const focusProxy = () => proxyRef.current?.focus({ preventScroll: true });

  // The proxy holds the selected cells as text, all selected, so the
  // browser's own copy works too.
  useLayoutEffect(() => {
    const proxy = proxyRef.current;
    if (proxy && sel && document.activeElement === proxy) proxy.select();
  });

  // ---- structural edits ---------------------------------------------------

  const addRow = (at: number, c = 0) => commitAndFocus(insertRow(t, at, newId), at, c, "start");
  const addColumn = (at: number, r = 0) => commitAndFocus(insertColumn(t, at, newId), r, at, "start");

  /** The table with a span moved to boundary `target`, and where it lands. */
  const movedSpan = (axis: Axis, from: number, to: number, target: number) => {
    const count = axis === "row" ? nRows : nCols;
    if (readOnly || target < 0 || target > count) return null;
    const next = axis === "row" ? moveRows(t, from, to, target) : moveColumns(t, from, to, target, newId);
    const start = movedIndex(from, to, target);
    return { next, start, end: start + (to - from) };
  };

  /** Move a span one step (Alt+Shift+arrow, the menus), keeping the focused
   * cell or the selection on it. */
  const step = (axis: Axis, from: number, to: number, dir: -1 | 1, keep?: { r: number; c: number }) => {
    const moved = movedSpan(axis, from, to, dir < 0 ? from - 1 : to + 2);
    if (!moved) return;
    if (keep) {
      const shift = moved.start - from;
      commitAndFocus(moved.next, axis === "row" ? keep.r + shift : keep.r, axis === "col" ? keep.c + shift : keep.c);
    } else {
      commit(moved.next);
      setSel({ kind: axis, from: moved.start, to: moved.end });
    }
  };

  const removeSpan = (axis: Axis, from: number, to: number) => {
    if (readOnly) return;
    commit(axis === "row" ? deleteRows(t, from, to) : deleteColumns(t, from, to));
    setSel(null);
  };

  const toggleHeader = (axis: Axis) => {
    const row = headRows > 0;
    const col = headCol;
    const next = axis === "row" ? [!row, col] : [row, !col];
    commit({
      ...t,
      attrs: {
        ...t.attrs,
        header: next[0] && next[1] ? "both" : next[0] ? "firstRow" : next[1] ? "firstColumn" : "none",
      },
    });
  };

  // ---- cell keyboard ------------------------------------------------------

  const onCellKey = (e: KeyboardEvent<HTMLTextAreaElement>, r: number, c: number) => {
    const el = e.currentTarget;
    const collapsed = el.selectionStart === el.selectionEnd;
    const atStart = collapsed && el.selectionStart === 0;
    const atEnd = collapsed && el.selectionEnd === el.value.length;
    const oneLine = el.scrollHeight < 44;
    const mod = e.metaKey || e.ctrlKey;
    const arrow = e.key.startsWith("Arrow");

    if (arrow && e.altKey && e.shiftKey) {
      e.preventDefault();
      if (e.key === "ArrowUp" || e.key === "ArrowDown") step("row", r, r, e.key === "ArrowUp" ? -1 : 1, { r, c });
      else step("col", c, c, e.key === "ArrowLeft" ? -1 : 1, { r, c });
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const i = r * nCols + c + (e.shiftKey ? -1 : 1);
      if (i < 0) return;
      if (i >= nRows * nCols) addRow(nRows);
      else focusCell(Math.floor(i / nCols), i % nCols);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (mod) addRow(r + 1, c);
      else if (e.shiftKey) {
        if (r > 0) focusCell(r - 1, c);
      } else if (r + 1 < nRows) focusCell(r + 1, c);
      else addRow(nRows, c);
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      setSel({ kind: "cells", anchor: { r, c }, focus: { r, c } });
      focusProxy();
      return;
    }
    if (!arrow || e.altKey || mod) return;
    const dir = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    }[e.key] as [number, number] | undefined;
    if (!dir) return;
    const edge = dir[0] < 0 ? atStart || oneLine : dir[0] > 0 ? atEnd || oneLine : dir[1] < 0 ? atStart : atEnd;
    if (!edge) return;
    const nr = r + dir[0];
    const nc = c + dir[1];
    if (e.shiftKey) {
      // Shift+arrow off the edge of a cell starts a cell range.
      if (nr < 0 || nr >= nRows || nc < 0 || nc >= nCols) return;
      e.preventDefault();
      setSel({ kind: "cells", anchor: { r, c }, focus: { r: nr, c: nc } });
      focusProxy();
      return;
    }
    if (dir[1] !== 0) {
      // Left and right wrap to the previous or next row.
      const i = r * nCols + c + dir[1];
      if (i < 0 || i >= nRows * nCols) return;
      e.preventDefault();
      focusCell(Math.floor(i / nCols), i % nCols, dir[1] > 0 ? "start" : "end");
      return;
    }
    if (nr < 0 || nr >= nRows) return;
    e.preventDefault();
    focusCell(nr, c, dir[0] > 0 ? "start" : "end");
  };

  const onCellPaste = (e: ClipboardEvent<HTMLTextAreaElement>, r: number, c: number) => {
    if (readOnly) return;
    const grid = clipboardGrid(e.clipboardData.getData("text/plain"), e.clipboardData.getData("text/html") || undefined, parseHtml);
    if (!grid) return;
    e.preventDefault();
    commit(pasteGrid(t, { r, c }, grid, newId));
    setSel({
      kind: "cells",
      anchor: { r, c },
      focus: { r: r + grid.length - 1, c: c + grid[0].length - 1 },
    });
    focusProxy();
  };

  // ---- range keyboard and clipboard (the proxy) ----------------------------

  const onProxyKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!sel || !range) return;
    const mod = e.metaKey || e.ctrlKey;
    const anchor = sel.kind === "cells" ? sel.anchor : { r: range.r0, c: range.c0 };
    const focus = sel.kind === "cells" ? sel.focus : { r: range.r1, c: range.c1 };
    const arrow = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    }[e.key] as [number, number] | undefined;

    if ((e.key === "Delete" || e.key === "Backspace") && !readOnly) {
      e.preventDefault();
      commit(clearRange(t, range, newId));
    } else if (e.key === "Escape") {
      e.preventDefault();
      focusCell(anchor.r, anchor.c);
    } else if (e.key === "Enter" || e.key === "F2") {
      e.preventDefault();
      focusCell(anchor.r, anchor.c);
    } else if (arrow && e.altKey && e.shiftKey) {
      e.preventDefault();
      if (arrow[0] !== 0) step("row", range.r0, range.r1, arrow[0] as -1 | 1);
      else step("col", range.c0, range.c1, arrow[1] as -1 | 1);
    } else if (arrow) {
      e.preventDefault();
      const clamp = (p: CellPos) => ({
        r: Math.max(0, Math.min(nRows - 1, p.r)),
        c: Math.max(0, Math.min(nCols - 1, p.c)),
      });
      if (e.shiftKey)
        setSel({
          kind: "cells",
          anchor,
          focus: clamp({ r: focus.r + arrow[0], c: focus.c + arrow[1] }),
        });
      else {
        const next = clamp({ r: anchor.r + arrow[0], c: anchor.c + arrow[1] });
        setSel({ kind: "cells", anchor: next, focus: next });
      }
    } else if (e.key === "Tab") {
      e.preventDefault();
      focusCell(anchor.r, anchor.c);
    } else if (mod && e.key.toLowerCase() === "a") {
      e.preventDefault();
      setSel({
        kind: "cells",
        anchor: { r: 0, c: 0 },
        focus: { r: nRows - 1, c: nCols - 1 },
      });
    } else if (e.key.length === 1 && !mod && !e.altKey && !readOnly) {
      // Typing over a selected cell replaces its text, as in a spreadsheet.
      e.preventDefault();
      commitAndFocus(setCellText(t, anchor, e.key, newId), anchor.r, anchor.c, "end");
    }
  };

  const copyRange = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!range) return false;
    const grid = rangeText(t, range);
    e.clipboardData.setData("text/plain", toTsv(grid));
    e.clipboardData.setData("text/html", toHtml(grid));
    e.preventDefault();
    return true;
  };

  const onProxyPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!range || readOnly) return;
    e.preventDefault();
    const text = e.clipboardData.getData("text/plain");
    const grid = clipboardGrid(text, e.clipboardData.getData("text/html") || undefined, parseHtml);
    if (grid) {
      commit(pasteGrid(t, { r: range.r0, c: range.c0 }, grid, newId));
      setSel({
        kind: "cells",
        anchor: { r: range.r0, c: range.c0 },
        focus: {
          r: range.r0 + grid.length - 1,
          c: range.c0 + grid[0].length - 1,
        },
      });
    } else commit(fillRange(t, range, text.replace(/\r?\n$/, ""), newId));
  };

  // ---- cell ranges with the mouse -----------------------------------------

  useEffect(() => {
    const up = () => (cellDrag.current = null);
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, []);

  const onCellDown = (e: ReactPointerEvent, r: number, c: number) => {
    if (e.button !== 0) return;
    const from = sel?.kind === "cells" ? sel.anchor : focused;
    if (e.shiftKey && from) {
      e.preventDefault();
      setSel({ kind: "cells", anchor: from, focus: { r, c } });
      focusProxy();
      return;
    }
    cellDrag.current = { r, c };
  };

  const onCellEnter = (e: ReactPointerEvent, r: number, c: number) => {
    const from = cellDrag.current;
    if (!from || !(e.buttons & 1) || (from.r === r && from.c === c)) return;
    setSel({ kind: "cells", anchor: from, focus: { r, c } });
    if (document.activeElement !== proxyRef.current) focusProxy();
  };

  // ---- handles: drag to move, click for the menu ---------------------------

  const stagePoint = (clientX: number, clientY: number) => {
    const s = stageRef.current!.getBoundingClientRect();
    return { x: clientX - s.left, y: clientY - s.top };
  };

  const targetAt = (axis: Axis, at: number) => {
    if (!geo) return 0;
    const spans = axis === "row" ? geo.rows.map((r) => r.top + r.height / 2) : geo.cols.map((c) => c.left + c.width / 2);
    return spans.filter((mid) => mid < at).length;
  };

  const onHandleDown = (e: ReactPointerEvent<HTMLElement>, axis: Axis, index: number) => {
    if (e.button !== 0) return;
    // Not Radix's default (it would open the menu on press) and no focus
    // change: a press may become a drag.
    e.preventDefault();
    e.stopPropagation();
    if (readOnly) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const span = sel?.kind === axis && index >= sel.from && index <= sel.to ? [sel.from, sel.to] : [index, index];
    const p = stagePoint(e.clientX, e.clientY);
    press.current = {
      axis,
      index,
      from: span[0],
      to: span[1],
      pointerId: e.pointerId,
      start: { x: e.clientX, y: e.clientY },
      grab: axis === "row" ? p.y - rowEdge(span[0]) : p.x - colEdge(span[0]),
      dragging: false,
    };
  };

  const updateDrag = (clientX: number, clientY: number) => {
    const p = press.current;
    if (!p || !p.dragging || !stageRef.current) return;
    const at = p.axis === "row" ? stagePoint(clientX, clientY).y : stagePoint(clientX, clientY).x;
    setDrag({
      axis: p.axis,
      from: p.from,
      to: p.to,
      at,
      grab: p.grab,
      target: targetAt(p.axis, at),
    });
  };

  const onHandleMove = (e: ReactPointerEvent<HTMLElement>) => {
    const p = press.current;
    if (!p || p.pointerId !== e.pointerId) return;
    pointer.current = { x: e.clientX, y: e.clientY };
    if (!p.dragging && Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y) > DRAG_SLOP) {
      p.dragging = true;
      setMenu(null);
      setSel({ kind: p.axis, from: p.from, to: p.to });
    }
    updateDrag(e.clientX, e.clientY);
  };

  const endPress = (e: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
    const p = press.current;
    if (!p || p.pointerId !== e.pointerId) return;
    press.current = null;
    pointer.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!p.dragging) {
      if (!cancelled) openAxisMenu(p.axis, p.index, e.currentTarget);
      return;
    }
    const target = drag?.target;
    setDrag(null);
    if (cancelled || target === undefined) return;
    const moved = movedSpan(p.axis, p.from, p.to, target);
    if (moved) {
      commit(moved.next);
      setSel({ kind: p.axis, from: moved.start, to: moved.end });
    }
    focusProxy();
  };

  // Escape cancels a drag; the pointer near an edge scrolls.
  const dragging = !!drag;
  useEffect(() => {
    if (!dragging) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (press.current) press.current.dragging = false;
      press.current = null;
      setDrag(null);
    };
    window.addEventListener("keydown", onKey, true);
    let frame = 0;
    const outer = scrollParent(scrollerRef.current);
    const tick = () => {
      const pt = pointer.current;
      const scroller = scrollerRef.current;
      if (pt && scroller) {
        const edge = 32;
        const speed = 12;
        let moved = false;
        const push = (el: Element, dx: number, dy: number) => {
          const before = [el.scrollLeft, el.scrollTop];
          el.scrollBy(dx, dy);
          if (el.scrollLeft !== before[0] || el.scrollTop !== before[1]) moved = true;
        };
        const s = scroller.getBoundingClientRect();
        if (pt.x < s.left + edge) push(scroller, -speed, 0);
        else if (pt.x > s.right - edge) push(scroller, speed, 0);
        if (pt.y < s.top + edge) push(scroller, 0, -speed);
        else if (pt.y > s.bottom - edge) push(scroller, 0, speed);
        if (outer) {
          const o = outer.getBoundingClientRect();
          if (pt.y < o.top + edge) push(outer, 0, -speed);
          else if (pt.y > o.bottom - edge) push(outer, 0, speed);
        }
        if (moved) updateDrag(pt.x, pt.y);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      cancelAnimationFrame(frame);
    };
    // updateDrag reads refs and the latest geometry
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging]);

  // ---- menus --------------------------------------------------------------

  const openAxisMenu = (axis: Axis, index: number, anchor: HTMLElement) => {
    const r = anchor.getBoundingClientRect();
    if (!(sel?.kind === axis && index >= sel.from && index <= sel.to)) setSel({ kind: axis, from: index, to: index });
    setMenu({
      kind: axis,
      index,
      rect: { left: r.left, top: r.top, width: r.width, height: r.height },
    });
  };

  const openCellMenu = (cell: CellPos, anchor: HTMLElement) => {
    const r = anchor.getBoundingClientRect();
    setMenu({
      kind: "cell",
      index: 0,
      cell,
      rect: { left: r.left, top: r.top, width: r.width, height: r.height },
    });
  };

  const closeMenu = () => {
    setMenu(null);
    if (sel) focusProxy();
  };

  // ---- column widths ------------------------------------------------------

  const onResizeDown = (e: ReactPointerEvent<HTMLElement>, boundary: number) => {
    if (e.button !== 0 || readOnly || !geo) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const start = e.clientX;
    const base = [...widths];
    const total = geo.width;
    let latest = base;
    const move = (ev: PointerEvent) => {
      const delta = ((ev.clientX - start) / total) * 100;
      const pair = base[boundary - 1] + base[boundary];
      const left = Math.max(MIN_COL_PCT, Math.min(pair - MIN_COL_PCT, base[boundary - 1] + delta));
      latest = base.map((w, i) => (i === boundary - 1 ? left : i === boundary ? pair - left : w));
      setDraftWidths(latest);
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      setDraftWidths(null);
      if (latest !== base)
        commit(
          setWidths(
            t,
            latest.map((w) => Math.round(w * 10) / 10),
          ),
        );
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  // ---- hover --------------------------------------------------------------

  const onStageMove = (e: ReactPointerEvent) => {
    if (!geo || press.current) return;
    const p = stagePoint(e.clientX, e.clientY);
    const r = geo.rows.findIndex((row) => p.y >= row.top && p.y < row.top + row.height);
    const c = geo.cols.findIndex((col) => p.x >= col.left && p.x < col.left + col.width);
    const next = { r: r < 0 ? null : r, c: c < 0 ? null : c };
    if (next.r !== hover.r || next.c !== hover.c) setHover(next);
  };

  // ---- render -------------------------------------------------------------

  const draggedRow = (r: number) => drag?.axis === "row" && r >= drag.from && r <= drag.to;
  const draggedCol = (c: number) => drag?.axis === "col" && c >= drag.from && c <= drag.to;
  const chrome = !readOnly && geo && !drag;
  const showRowHandle = (r: number) =>
    hover.r === r || (sel?.kind === "row" && r >= sel.from && r <= sel.to) || (menu?.kind === "row" && menu.index === r);
  const showColHandle = (c: number) =>
    hover.c === c || (sel?.kind === "col" && c >= sel.from && c <= sel.to) || (menu?.kind === "col" && menu.index === c);
  const selectedAxis = (axis: Axis, i: number) => sel?.kind === axis && i >= sel.from && i <= sel.to;

  return (
    <div className="group/table relative mb-1" data-table-grid="" onKeyDown={(e) => e.stopPropagation()}>
      <div ref={scrollerRef} className="max-h-[32rem] overflow-auto" onScroll={() => measure()}>
        <div
          ref={stageRef}
          className="relative pt-5 pr-2 pb-2 pl-7"
          // Fits the card; scrolls sideways only when the columns can't
          // keep a usable width.
          style={{ minWidth: nCols * MIN_COL_PX + 32 }}
          onPointerMove={onStageMove}
          onPointerLeave={() => setHover({ r: null, c: null })}
        >
          <table
            ref={tableRef}
            className="w-full table-fixed border-collapse bg-white"
            data-table-editor=""
          >
            <colgroup>
              {widths.map((w, i) => (
                <col key={i} style={{ width: `${w}%` }} />
              ))}
            </colgroup>
            <tbody>
              {rows.map((row, r) => (
                <tr key={row.id} data-row={r} className={cn(draggedRow(r) && "opacity-40")}>
                  {Array.from({ length: nCols }, (_, c) => {
                    const cell = row.children[c];
                    const head = r < headRows;
                    const rowHead = !head && headCol && c === 0;
                    const numeric = !head && !rowHead && !!t.attrs.cols?.[c]?.numeric;
                    return (
                      <td
                        key={cell?.id ?? `missing-${c}`}
                        data-r={r}
                        data-c={c}
                        className={cn(
                          "relative border border-neutral-200 p-0 align-top",
                          head && "sticky top-0 z-[1] bg-neutral-100",
                          rowHead && "bg-neutral-50",
                          !cell && "bg-neutral-100/60",
                          inRange(range, r, c) && "bg-sky-100",
                          draggedCol(c) && "opacity-40",
                        )}
                        onPointerDown={(e) => onCellDown(e, r, c)}
                        onPointerEnter={(e) => onCellEnter(e, r, c)}
                      >
                        {cell && (
                          <CellText
                            r={r}
                            c={c}
                            text={cellText(cell)}
                            fit={`${widths.join()}|${Math.round(geo?.width ?? 0)}`}
                            strong={head || rowHead}
                            numeric={numeric}
                            readOnly={readOnly}
                            onChange={(text) => commit(setCellText(t, { r, c }, text, newId))}
                            onKeyDown={(e) => onCellKey(e, r, c)}
                            onPaste={(e) => onCellPaste(e, r, c)}
                            onFocus={() => {
                              setFocused({ r, c });
                              if (!cellDrag.current || (cellDrag.current.r === r && cellDrag.current.c === c)) setSel(null);
                            }}
                            onBlur={() => setFocused((f) => (f && f.r === r && f.c === c ? null : f))}
                          />
                        )}
                        {cell && !readOnly && focused?.r === r && focused.c === c && (
                          <button
                            type="button"
                            className="absolute top-1 right-1 rounded border border-neutral-200 bg-white p-0.5 text-neutral-500 shadow-sm hover:text-neutral-800"
                            aria-label="Cell options"
                            data-cell-menu-trigger=""
                            onPointerDown={(e) => e.preventDefault()}
                            onClick={(e) => openCellMenu({ r, c }, e.currentTarget)}
                          >
                            <ChevronDown className="size-3.5" />
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>

          {chrome && (
            <>
              {/* Insert rails: a dot on every boundary, a "+" and a guide line on hover. */}
              {Array.from({ length: nCols + 1 }, (_, i) => (
                <InsertDot
                  key={`col-${i}`}
                  axis="col"
                  label={
                    i === 0 ? "Insert column at the start" : i === nCols ? "Insert column at the end" : `Insert column after column ${i}`
                  }
                  x={colEdge(i)}
                  y={8}
                  onHover={(on) => setInsertHover(on ? { axis: "col", at: i } : null)}
                  onClick={() => addColumn(i)}
                />
              ))}
              {Array.from({ length: nRows + 1 }, (_, i) => (
                <InsertDot
                  key={`row-${i}`}
                  axis="row"
                  label={i === 0 ? "Insert row at the top" : i === nRows ? "Insert row at the bottom" : `Insert row after row ${i}`}
                  x={8}
                  y={rowEdge(i)}
                  onHover={(on) => setInsertHover(on ? { axis: "row", at: i } : null)}
                  onClick={() => addRow(i)}
                />
              ))}

              {/* Column resizing on the inner boundaries. */}
              {Array.from({ length: nCols - 1 }, (_, k) => k + 1).map((i) => (
                <div
                  key={`resize-${i}`}
                  className="group/resize absolute z-[2] w-1.5 -translate-x-1/2 cursor-col-resize"
                  style={{ left: colEdge(i), top: geo.top, height: geo.height }}
                  data-col-resize={i}
                  title="Drag to resize; double-click for equal widths"
                  onPointerDown={(e) => onResizeDown(e, i)}
                  onDoubleClick={() => commit(setWidths(t, undefined))}
                >
                  <div
                    className={cn("mx-auto h-full w-0.5 bg-sky-500 opacity-0 group-hover/resize:opacity-100", draftWidths && "opacity-100")}
                  />
                </div>
              ))}
            </>
          )}

          {!readOnly && geo && (
            <>
              {/* Handles: the pill above a column, the grip beside a row. */}
              {geo.cols.map((col, c) => (
                <button
                  key={`col-handle-${c}`}
                  type="button"
                  className={cn(
                    "absolute z-[3] h-2 w-6 -translate-x-1/2 cursor-grab rounded-full border border-white shadow-sm transition-opacity",
                    selectedAxis("col", c) ? "bg-sky-500" : "bg-neutral-300 hover:bg-neutral-400",
                    showColHandle(c) || draggedCol(c) ? "opacity-100" : "pointer-events-none opacity-0",
                  )}
                  style={{ left: col.left + col.width / 2, top: geo.top - 13 }}
                  aria-label={`Column ${c + 1}: drag to move, click for options`}
                  data-col-handle={c}
                  onPointerDown={(e) => onHandleDown(e, "col", c)}
                  onPointerMove={onHandleMove}
                  onPointerUp={(e) => endPress(e, false)}
                  onPointerCancel={(e) => endPress(e, true)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openAxisMenu("col", c, e.currentTarget);
                    }
                  }}
                />
              ))}
              {geo.rows.map((row, r) => (
                <button
                  key={`row-handle-${r}`}
                  type="button"
                  className={cn(
                    "absolute z-[3] flex h-5 w-4 -translate-y-1/2 cursor-grab items-center justify-center rounded transition-opacity",
                    selectedAxis("row", r) ? "bg-sky-500 text-white" : "text-neutral-400 hover:bg-neutral-200 hover:text-neutral-700",
                    showRowHandle(r) || draggedRow(r) ? "opacity-100" : "pointer-events-none opacity-0",
                  )}
                  style={{
                    left: 12,
                    top: row.top + Math.min(row.height / 2, 16),
                  }}
                  aria-label={`Row ${r + 1}: drag to move, click for options`}
                  data-row-handle={r}
                  onPointerDown={(e) => onHandleDown(e, "row", r)}
                  onPointerMove={onHandleMove}
                  onPointerUp={(e) => endPress(e, false)}
                  onPointerCancel={(e) => endPress(e, true)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openAxisMenu("row", r, e.currentTarget);
                    }
                  }}
                >
                  <GripVertical className="pointer-events-none size-3.5" />
                </button>
              ))}
            </>
          )}

          {/* Guide lines: where an insert or a drop goes. */}
          {geo && insertHover && !drag && (
            <GuideLine
              axis={insertHover.axis}
              at={insertHover.axis === "row" ? rowEdge(insertHover.at) : colEdge(insertHover.at)}
              geo={geo}
            />
          )}
          {geo && drag && (
            <>
              <GuideLine axis={drag.axis} at={drag.axis === "row" ? rowEdge(drag.target) : colEdge(drag.target)} geo={geo} />
              <div
                className="pointer-events-none absolute z-[4] rounded border-2 border-sky-500 bg-sky-500/10 shadow-lg"
                data-drag-ghost=""
                style={
                  drag.axis === "row"
                    ? {
                        left: geo.left,
                        width: geo.width,
                        top: drag.at - drag.grab,
                        height: rowEdge(drag.to + 1) - rowEdge(drag.from),
                      }
                    : {
                        top: geo.top,
                        height: geo.height,
                        left: drag.at - drag.grab,
                        width: colEdge(drag.to + 1) - colEdge(drag.from),
                      }
                }
              />
            </>
          )}
        </div>
      </div>
      {shadows.left && <div className="pointer-events-none absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-black/10 to-transparent" />}
      {shadows.right && (
        <div className="pointer-events-none absolute inset-y-0 right-0 w-4 bg-gradient-to-l from-black/10 to-transparent" />
      )}

      {/* Holds the selected cells while a range is selected (copy, cut,
          paste, delete, arrows); an input, so Lexical leaves its keys alone. */}
      <textarea
        ref={proxyRef}
        className="pointer-events-none absolute top-0 left-0 h-px w-px resize-none overflow-hidden opacity-0"
        aria-label="Selected cells"
        data-table-proxy=""
        readOnly
        tabIndex={-1}
        value={sel && range ? toTsv(rangeText(t, range)) : ""}
        onKeyDown={onProxyKey}
        onCopy={copyRange}
        onCut={(e) => {
          if (copyRange(e) && range && !readOnly) commit(clearRange(t, range, newId));
        }}
        onPaste={onProxyPaste}
        onBlur={() => {
          if (!menu && !press.current) setSel(null);
        }}
      />

      {menu && (
        <TableMenu
          menu={menu}
          onClose={closeMenu}
          table={t}
          sel={sel}
          nRows={nRows}
          nCols={nCols}
          headRow={headRows > 0}
          headCol={headCol}
          act={{
            insertRow: addRow,
            insertColumn: addColumn,
            step,
            remove: removeSpan,
            duplicate: (axis, i) => {
              commit(axis === "row" ? duplicateRow(t, i, newId) : duplicateColumn(t, i, newId));
              setSel({ kind: axis, from: i + 1, to: i + 1 });
            },
            clear: (cells) => commit(clearRange(t, cells, newId)),
            sort: (c, dir) => commit(sortRows(t, c, dir)),
            numeric: (c, on) => commit(setColumn(t, c, { numeric: on })),
            toggleHeader,
          }}
        />
      )}
    </div>
  );
}

/** A cell's text: a text area that grows with its content. */
function CellText({
  r,
  c,
  text,
  fit,
  strong,
  numeric,
  readOnly,
  onChange,
  onKeyDown,
  onPaste,
  onFocus,
  onBlur,
}: {
  r: number;
  c: number;
  text: string;
  /** Changes when the cell's width may have: it measures its height again. */
  fit: string;
  strong: boolean;
  numeric: boolean;
  readOnly: boolean;
  onChange: (text: string) => void;
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
  onFocus: () => void;
  onBlur: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [text, fit]);
  return (
    <textarea
      ref={ref}
      rows={1}
      className={cn(
        "block w-full resize-none overflow-hidden bg-transparent px-2 py-1.5 pr-6 text-sm leading-5 outline-none focus:bg-white/60",
        strong && "font-semibold",
        numeric && "text-right tabular-nums",
      )}
      aria-label={`Row ${r + 1}, column ${c + 1}`}
      data-cell={`${r}:${c}`}
      value={text}
      readOnly={readOnly}
      spellCheck
      onChange={(e) => onChange(e.target.value.replace(/[\r\n]+/g, " "))}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onFocus={onFocus}
      onBlur={onBlur}
    />
  );
}

function InsertDot({
  axis,
  label,
  x,
  y,
  onHover,
  onClick,
}: {
  axis: Axis;
  label: string;
  x: number;
  y: number;
  onHover: (on: boolean) => void;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="group/dot absolute z-[3] flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center opacity-0 transition-opacity group-focus-within/table:opacity-100 group-hover/table:opacity-100 focus-visible:opacity-100"
      style={{ left: x, top: y }}
      aria-label={label}
      title={label}
      data-insert={axis}
      onPointerDown={(e) => e.preventDefault()}
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
      onFocus={() => onHover(true)}
      onBlur={() => onHover(false)}
      onClick={onClick}
    >
      <span className="size-1.5 rounded-full bg-neutral-300 group-hover/dot:hidden group-focus-visible/dot:hidden" />
      <span className="hidden size-4 items-center justify-center rounded-full bg-sky-600 text-white shadow group-hover/dot:flex group-focus-visible/dot:flex">
        <Plus className="size-3" strokeWidth={3} />
      </span>
    </button>
  );
}

function GuideLine({ axis, at, geo }: { axis: Axis; at: number; geo: Geometry }) {
  return (
    <div
      className="pointer-events-none absolute z-[4] bg-sky-600"
      data-guide-line={axis}
      style={
        axis === "row"
          ? { left: geo.left, width: geo.width, top: at - 1, height: 2 }
          : { top: geo.top, height: geo.height, left: at - 1, width: 2 }
      }
    />
  );
}

interface MenuActions {
  insertRow: (at: number, c?: number) => void;
  insertColumn: (at: number, r?: number) => void;
  step: (axis: Axis, from: number, to: number, dir: -1 | 1) => void;
  remove: (axis: Axis, from: number, to: number) => void;
  duplicate: (axis: Axis, index: number) => void;
  clear: (cells: CellRange) => void;
  sort: (c: number, dir: "asc" | "desc") => void;
  numeric: (c: number, on: boolean) => void;
  toggleHeader: (axis: Axis) => void;
}

/** The row, column and cell menus. */
function TableMenu({
  menu,
  onClose,
  table,
  sel,
  nRows,
  nCols,
  headRow,
  headCol,
  act,
}: {
  menu: MenuState;
  onClose: () => void;
  table: TableBlock;
  sel: Selection | null;
  nRows: number;
  nCols: number;
  headRow: boolean;
  headCol: boolean;
  act: MenuActions;
}) {
  const item = (icon: ReactNode, label: string, onSelect: () => void, opts: { disabled?: boolean; destructive?: boolean } = {}) => (
    <DropdownMenuItem key={label} disabled={opts.disabled} variant={opts.destructive ? "destructive" : "default"} onSelect={onSelect}>
      {icon} {label}
    </DropdownMenuItem>
  );
  const span = (axis: Axis, i: number): [number, number] =>
    sel?.kind === axis && i >= sel.from && i <= sel.to ? [sel.from, sel.to] : [i, i];
  const plural = (n: number, one: string, many: string) => (n > 1 ? `${many}` : one);

  let items: ReactNode;
  if (menu.kind === "row") {
    const [from, to] = span("row", menu.index);
    const n = to - from + 1;
    items = (
      <>
        {item(<ArrowUp />, "Insert row above", () => act.insertRow(from))}
        {item(<ArrowDown />, "Insert row below", () => act.insertRow(to + 1))}
        <DropdownMenuSeparator />
        {item(<ArrowUp />, plural(n, "Move row up", "Move rows up"), () => act.step("row", from, to, -1), { disabled: from === 0 })}
        {item(<ArrowDown />, plural(n, "Move row down", "Move rows down"), () => act.step("row", from, to, 1), {
          disabled: to === nRows - 1,
        })}
        {n === 1 && item(<Copy />, "Duplicate row", () => act.duplicate("row", from))}
        {item(<Eraser />, plural(n, "Clear row", "Clear rows"), () => act.clear({ r0: from, r1: to, c0: 0, c1: nCols - 1 }))}
        {from === 0 && (
          <DropdownMenuCheckboxItem checked={headRow} onCheckedChange={() => act.toggleHeader("row")}>
            Header row
          </DropdownMenuCheckboxItem>
        )}
        <DropdownMenuSeparator />
        {item(<Trash2 />, plural(n, "Delete row", `Delete ${n} rows`), () => act.remove("row", from, to), {
          destructive: true,
          disabled: n >= nRows,
        })}
      </>
    );
  } else if (menu.kind === "col") {
    const [from, to] = span("col", menu.index);
    const n = to - from + 1;
    const numeric = !!table.attrs.cols?.[from]?.numeric;
    items = (
      <>
        {item(<ArrowLeft />, "Insert column left", () => act.insertColumn(from))}
        {item(<ArrowRight />, "Insert column right", () => act.insertColumn(to + 1))}
        <DropdownMenuSeparator />
        {item(<ArrowLeft />, plural(n, "Move column left", "Move columns left"), () => act.step("col", from, to, -1), {
          disabled: from === 0,
        })}
        {item(<ArrowRight />, plural(n, "Move column right", "Move columns right"), () => act.step("col", from, to, 1), {
          disabled: to === nCols - 1,
        })}
        {n === 1 && item(<Copy />, "Duplicate column", () => act.duplicate("col", from))}
        {n === 1 && item(<ArrowDownAZ />, "Sort A → Z", () => act.sort(from, "asc"))}
        {n === 1 && item(<ArrowUpAZ />, "Sort Z → A", () => act.sort(from, "desc"))}
        {item(<Eraser />, plural(n, "Clear column", "Clear columns"), () => act.clear({ r0: 0, r1: nRows - 1, c0: from, c1: to }))}
        {n === 1 && (
          <DropdownMenuCheckboxItem checked={numeric} onCheckedChange={(on) => act.numeric(from, on === true)}>
            <Hash className="size-4" /> Numbers
          </DropdownMenuCheckboxItem>
        )}
        {from === 0 && (
          <DropdownMenuCheckboxItem checked={headCol} onCheckedChange={() => act.toggleHeader("col")}>
            <PanelLeft className="size-4" /> Header column
          </DropdownMenuCheckboxItem>
        )}
        <DropdownMenuSeparator />
        {item(<Trash2 />, plural(n, "Delete column", `Delete ${n} columns`), () => act.remove("col", from, to), {
          destructive: true,
          disabled: n >= nCols,
        })}
      </>
    );
  } else {
    const { r, c } = menu.cell!;
    items = (
      <>
        {item(<ArrowUp />, "Insert row above", () => act.insertRow(r, c))}
        {item(<ArrowDown />, "Insert row below", () => act.insertRow(r + 1, c))}
        {item(<ArrowLeft />, "Insert column left", () => act.insertColumn(c, r))}
        {item(<ArrowRight />, "Insert column right", () => act.insertColumn(c + 1, r))}
        <DropdownMenuSeparator />
        {r === 0 && (
          <DropdownMenuCheckboxItem checked={headRow} onCheckedChange={() => act.toggleHeader("row")}>
            <PanelTop className="size-4" /> Header row
          </DropdownMenuCheckboxItem>
        )}
        {c === 0 && (
          <DropdownMenuCheckboxItem checked={headCol} onCheckedChange={() => act.toggleHeader("col")}>
            <PanelLeft className="size-4" /> Header column
          </DropdownMenuCheckboxItem>
        )}
        {item(<Eraser />, "Clear cell", () => act.clear({ r0: r, r1: r, c0: c, c1: c }))}
        <DropdownMenuSeparator />
        {item(<Trash2 />, "Delete row", () => act.remove("row", r, r), {
          destructive: true,
          disabled: nRows <= 1,
        })}
        {item(<Trash2 />, "Delete column", () => act.remove("col", c, c), {
          destructive: true,
          disabled: nCols <= 1,
        })}
      </>
    );
  }

  return (
    <DropdownMenu open onOpenChange={(open) => !open && onClose()}>
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden
          className="pointer-events-none fixed"
          style={{
            left: menu.rect.left,
            top: menu.rect.top,
            width: menu.rect.width,
            height: menu.rect.height,
          }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        side={menu.kind === "row" ? "right" : "bottom"}
        sideOffset={6}
        className="w-56"
        data-table-menu={menu.kind}
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        {items}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
