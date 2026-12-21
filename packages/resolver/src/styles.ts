import type { StyleSpec } from "@block-editor/template";
import type { ResolvedStyle } from "./types";

/** Resolves named styles through their `inherit` chains, child overriding
 * parent. Results are memoised per name. Unknown names resolve to
 * `undefined`; the caller decides whether that's worth a diagnostic. */
export class StyleResolver {
  private cache = new Map<string, ResolvedStyle | undefined>();

  constructor(private readonly styles: Record<string, StyleSpec>) {}

  has(name: string): boolean {
    return name in this.styles;
  }

  resolve(name: string | undefined): ResolvedStyle | undefined {
    if (!name) return undefined;
    if (this.cache.has(name)) return this.cache.get(name);

    const chain: StyleSpec[] = [];
    const seen = new Set<string>();
    let current: string | undefined = name;
    while (current && this.styles[current] && !seen.has(current)) {
      seen.add(current);
      const spec: StyleSpec = this.styles[current];
      chain.unshift(spec);
      current = spec.inherit;
    }

    const merged = chain.length === 0 ? undefined : mergeStyles(...chain);
    this.cache.set(name, merged);
    return merged;
  }
}

/** Shallow-merge styles left to right, dropping `inherit` and undefined values. */
export function mergeStyles(
  ...specs: (StyleSpec | ResolvedStyle | undefined)[]
): ResolvedStyle | undefined {
  const merged: Record<string, unknown> = {};
  let any = false;
  for (const spec of specs) {
    if (!spec) continue;
    for (const [k, v] of Object.entries(spec)) {
      if (k === "inherit" || v === undefined) continue;
      merged[k] = v;
      any = true;
    }
  }
  return any ? (merged as ResolvedStyle) : undefined;
}

/** Order-insensitive structural key, used to decide whether two runs can merge. */
export function styleKey(value: unknown): string {
  if (value === undefined) return "";
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v
  );
}
