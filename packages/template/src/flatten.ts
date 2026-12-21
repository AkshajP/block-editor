import type { TemplateSpec } from "./types";

/**
 * Resolves the (id, version) pair for a template's parent to its stored
 * TemplateSpec. Returns null/undefined when there's no such parent (callers
 * should not be called in that case, but we tolerate it defensively).
 */
export type ResolveParent = (
  id: string,
  version: number
) => TemplateSpec | null | undefined;

/**
 * Deep-merges `override` on top of `base`:
 * - plain objects are merged key-by-key, recursively.
 * - arrays are replaced wholesale (never concatenated/merged element-wise).
 * - any other value (primitives, null) in `override` replaces the value in
 *   `base`.
 */
export function deepMerge<T>(base: T, override: T): T {
  if (Array.isArray(base) || Array.isArray(override)) {
    // Arrays replace wholesale.
    return override === undefined ? base : override;
  }

  if (isPlainObject(base) && isPlainObject(override)) {
    const result: Record<string, unknown> = { ...(base as Record<string, unknown>) };
    for (const key of Object.keys(override as Record<string, unknown>)) {
      const overrideValue = (override as Record<string, unknown>)[key];
      const baseValue = (base as Record<string, unknown>)[key];
      if (
        key in (base as Record<string, unknown>) &&
        isMergeable(baseValue) &&
        isMergeable(overrideValue)
      ) {
        result[key] = deepMerge(baseValue, overrideValue);
      } else {
        result[key] = overrideValue;
      }
    }
    return result as T;
  }

  return override === undefined ? base : override;
}

function isMergeable(value: unknown): boolean {
  return isPlainObject(value) || Array.isArray(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

/**
 * Flattens a TemplateSpec by walking its `extends` chain (via `resolveParent`)
 * and deep-merging each ancestor's spec (oldest ancestor first) with the
 * descendant's own spec applied last (so descendants win on conflicts).
 *
 * Detects cycles in the extends chain and throws if one is found.
 */
export function flattenTemplate(
  spec: TemplateSpec,
  resolveParent: ResolveParent
): TemplateSpec {
  const chain: TemplateSpec[] = [spec];
  const seen = new Set<string>();

  let current: TemplateSpec = chain[0];
  while (current.extends) {
    const { id, version } = current.extends;
    const key = `${id}@${version}`;
    if (seen.has(key)) {
      throw new Error(
        `Cycle detected in template extends chain at ${key}`
      );
    }
    seen.add(key);

    const parent = resolveParent(id, version);
    if (!parent) {
      throw new Error(
        `Cannot resolve template extends chain: ${id}@${version} not found`
      );
    }

    chain.push(parent);
    current = parent;
  }

  // chain is [spec, parent, grandparent, ...]; merge oldest-first so later
  // (more specific) specs win.
  chain.reverse();

  let flat: TemplateSpec = chain[0];
  for (let i = 1; i < chain.length; i++) {
    flat = deepMerge(flat, chain[i]);
  }

  return flat;
}
