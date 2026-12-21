import { BLOCK_TYPES } from "@block-editor/doc-model";
import { deepMerge } from "./flatten";

/**
 * Keys of the per-block tables (`blocks`, `refs`) a block draws from, most
 * general first. Keys have the form `type[#variant][@region][.depth]`:
 *
 *   section → section@end → section.2 → section@end.2 →
 *   section#chapter → section#chapter@end → section#chapter.2 → …
 *
 * `.N` (nesting depth) applies to sections only; `#variant` to blocks with
 * `attrs.variant`; `@region` to blocks in that template region.
 */
export function ruleKeys(type: string, depth: number, variant?: string, region?: string): string[] {
  const keys: string[] = [];
  const depths = type === "section" ? ["", `.${depth}`] : [""];
  for (const v of variant ? ["", `#${variant}`] : [""]) {
    for (const d of depths) {
      keys.push(`${type}${v}${d}`);
      if (region) keys.push(`${type}${v}@${region}${d}`);
    }
  }
  return keys;
}

/** Merge every matching rule, general to specific (objects merge key-by-key,
 * arrays — e.g. label runs — replace). Undefined when nothing matches. */
export function resolveRule<T>(
  table: Record<string, T>,
  type: string,
  depth: number,
  variant?: string,
  region?: string
): T | undefined {
  let merged: T | undefined;
  for (const key of ruleKeys(type, depth, variant, region)) {
    const rule = table[key];
    if (rule === undefined) continue;
    merged = merged === undefined ? rule : deepMerge(merged, rule);
  }
  return merged;
}

/** True when some rule key in `table` targets this type + variant. */
export function hasVariantRule(table: Record<string, unknown>, type: string, variant: string): boolean {
  return Object.keys(table).some((k) => {
    const m = RULE_KEY.exec(k);
    return m?.[1] === type && m[2] === variant;
  });
}

const RULE_KEY = /^([A-Za-z]+)(?:#([A-Za-z0-9_-]+))?(?:@([a-z][A-Za-z0-9_-]*))?(?:\.(\d+))?$/;

/** Publish-time check of a `blocks`/`refs` key. Returns an error or null.
 * `regions` (declared region ids) enables the `@region` check. */
export function checkRuleKey(key: string, regions?: readonly string[]): string | null {
  const m = RULE_KEY.exec(key);
  if (!m) return `malformed key "${key}" (expected type[#variant][@region][.depth])`;
  const [, type, , region, depth] = m;
  if (!(BLOCK_TYPES as readonly string[]).includes(type)) return `"${key}" names unknown block type "${type}"`;
  if (region !== undefined && regions && !regions.includes(region)) return `"${key}" names undeclared region "${region}"`;
  if (depth !== undefined && type !== "section") return `"${key}": depth suffix is only valid for sections`;
  if (depth !== undefined && Number(depth) < 1) return `"${key}": depth must be ≥ 1`;
  return null;
}
