import type { Numeral } from "@block-editor/template";

const ROMAN: [number, string][] = [
  [1000, "M"],
  [900, "CM"],
  [500, "D"],
  [400, "CD"],
  [100, "C"],
  [90, "XC"],
  [50, "L"],
  [40, "XL"],
  [10, "X"],
  [9, "IX"],
  [5, "V"],
  [4, "IV"],
  [1, "I"],
];

function toRoman(value: number): string {
  let rest = value;
  let out = "";
  for (const [n, glyph] of ROMAN) {
    while (rest >= n) {
      out += glyph;
      rest -= n;
    }
  }
  return out;
}

/** Bijective base-26: 1 → A, 26 → Z, 27 → AA (same as CSS `upper-alpha`). */
function toAlpha(value: number): string {
  let rest = value;
  let out = "";
  while (rest > 0) {
    rest -= 1;
    out = String.fromCharCode(65 + (rest % 26)) + out;
    rest = Math.floor(rest / 26);
  }
  return out;
}

/** Format a counter value per its numeral kind. Values outside a numeral's
 * representable range (≤ 0 for all non-decimal kinds, > 3999 for roman)
 * fall back to decimal, as CSS does. */
export function formatNumeral(value: number, numeral: Numeral): string {
  if (numeral === "decimal" || !Number.isInteger(value) || value <= 0) {
    return String(value);
  }
  switch (numeral) {
    case "upperRoman":
      return value > 3999 ? String(value) : toRoman(value);
    case "lowerRoman":
      return value > 3999 ? String(value) : toRoman(value).toLowerCase();
    case "upperAlpha":
      return toAlpha(value);
    case "lowerAlpha":
      return toAlpha(value).toLowerCase();
  }
}

const ROMAN_PATTERN = /^(M{0,3})(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;

function parseRoman(input: string): number | null {
  const upper = input.toUpperCase();
  if (!upper || !ROMAN_PATTERN.test(upper)) return null;
  const values: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let total = 0;
  for (let i = 0; i < upper.length; i++) {
    const v = values[upper[i]];
    const next = values[upper[i + 1]] ?? 0;
    total += v < next ? -v : v;
  }
  return total;
}

function parseAlpha(input: string): number | null {
  if (!/^[a-z]+$/i.test(input)) return null;
  let total = 0;
  for (const ch of input.toUpperCase()) total = total * 26 + (ch.charCodeAt(0) - 64);
  return total;
}

/**
 * Parse an author-entered number — "3", "iii", "III", "c" — into its value,
 * in the region's numeral style. Digits always work. Otherwise only that
 * style is accepted (either case): roman for roman regions, letters for
 * alpha regions; decimal regions also accept roman, as people often type
 * page numbers that way. Returns null if the input doesn't fit.
 */
export function parseNumeral(input: string, style: Numeral): number | null {
  const text = input.trim();
  if (/^\d+$/.test(text)) return Number(text);
  const value =
    style === "lowerAlpha" || style === "upperAlpha" ? parseAlpha(text) : parseRoman(text);
  return value !== null && value > 0 ? value : null;
}
