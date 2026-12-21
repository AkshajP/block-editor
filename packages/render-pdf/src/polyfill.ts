import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// pagedjs exports no subpaths, so find its root from the main entry.
function pagedjsRoot(): string {
  let dir = dirname(createRequire(import.meta.url).resolve("pagedjs"));
  while (dirname(dir) !== dir) {
    try {
      const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: string };
      if (pkg.name === "pagedjs") return dir;
    } catch {
      // no package.json here; keep walking up
    }
    dir = dirname(dir);
  }
  throw new Error("pagedjs package root not found");
}

const ROOT = pagedjsRoot();

export const PAGEDJS_VERSION: string = (
  JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string }
).version;

/** Path of the Paged.js polyfill shipped with this package. */
export function pagedPolyfillPath(): string {
  return join(ROOT, "dist", "paged.polyfill.js");
}

let cached: Promise<string> | undefined;

/** The Paged.js polyfill source, for inlining into the paged HTML or
 * serving to the live preview. */
export function pagedPolyfillSource(): Promise<string> {
  cached ??= readFile(pagedPolyfillPath(), "utf8");
  return cached;
}
