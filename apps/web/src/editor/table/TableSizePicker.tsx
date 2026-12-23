"use client";

import { ArrowLeft } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

const MAX = 8;

/** Pick a new table's size on a grid: hover or arrow keys, then click or
 * Enter. Rows count the header row. */
export function TableSizePicker({
  label,
  initial,
  onPick,
  onBack,
}: {
  label: string;
  initial: { rows: number; cols: number };
  onPick: (size: { rows: number; cols: number }) => void;
  onBack: () => void;
}) {
  const [size, setSize] = useState(initial);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);

  const onKeyDown = (e: KeyboardEvent) => {
    const clamp = (n: number) => Math.max(1, Math.min(MAX, n));
    const moves: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    const move = moves[e.key];
    if (move) {
      e.preventDefault();
      setSize((s) => ({
        rows: clamp(s.rows + move[0]),
        cols: clamp(s.cols + move[1]),
      }));
    } else if (e.key === "Enter") {
      e.preventDefault();
      onPick(size);
    } else if (e.key === "Backspace") {
      e.preventDefault();
      onBack();
    }
  };

  return (
    <div className="p-2" data-table-size-picker="">
      <div className="mb-2 flex items-center gap-1 text-sm">
        <button type="button" className="rounded p-1 text-neutral-500 hover:bg-neutral-100" aria-label="Back" onClick={onBack}>
          <ArrowLeft className="size-4" />
        </button>
        <span className="font-medium">{label}</span>
        <span className="ml-auto text-xs text-neutral-500 tabular-nums" data-table-size="">
          {size.rows} × {size.cols}
        </span>
      </div>
      <div
        ref={ref}
        tabIndex={0}
        role="grid"
        aria-label={`Table size: ${size.rows} rows by ${size.cols} columns`}
        className="grid w-fit gap-0.5 rounded outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        style={{ gridTemplateColumns: `repeat(${MAX}, 1rem)` }}
        onKeyDown={onKeyDown}
      >
        {Array.from({ length: MAX * MAX }, (_, i) => {
          const r = Math.floor(i / MAX) + 1;
          const c = (i % MAX) + 1;
          return (
            <button
              key={i}
              type="button"
              tabIndex={-1}
              aria-label={`${r} × ${c}`}
              className={cn(
                "size-4 rounded-sm border",
                r <= size.rows && c <= size.cols ? "border-sky-500 bg-sky-100" : "border-neutral-200 bg-white",
              )}
              onPointerEnter={() => setSize({ rows: r, cols: c })}
              onClick={() => onPick({ rows: r, cols: c })}
            />
          );
        })}
      </div>
      <p className="mt-2 text-xs text-neutral-500">Rows include the header row.</p>
    </div>
  );
}
