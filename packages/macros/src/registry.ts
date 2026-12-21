import type { MacroDef } from "./defineMacro";
import { abbreviations } from "./builtins/abbreviations";
import { listOfFigures } from "./builtins/listOfFigures";
import { listOfTables } from "./builtins/listOfTables";
import { toc } from "./builtins/toc";

/**
 * Every macro a template can use. To add one: create `builtins/<name>.ts`
 * with `defineMacro`, list it here, add `builtins/<name>.test.ts`, and bump
 * the resolver's RESOLVER_VERSION. Nothing else needs to change.
 */
export const builtInMacros: readonly MacroDef<any>[] = [
  toc,
  listOfFigures,
  listOfTables,
  abbreviations,
];

const byName = new Map<string, MacroDef<any>>();
for (const macro of builtInMacros) {
  if (byName.has(macro.name)) throw new Error(`Duplicate macro name "${macro.name}"`);
  byName.set(macro.name, macro);
}

export function getMacro(name: string): MacroDef<unknown> | undefined {
  return byName.get(name);
}

export function listMacros(): readonly MacroDef<unknown>[] {
  return builtInMacros;
}
