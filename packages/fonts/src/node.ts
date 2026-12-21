import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { familyOfFile, FONT_FAMILIES } from "./index";

// Resolve through this package's own name, so the lookup also works when
// this file is bundled into another package (render-pdf's Node entry).
const fontsRequire = createRequire(createRequire(import.meta.url).resolve("@block-editor/fonts/package.json"));

/** Absolute path of a bundled face file, or undefined for an unknown name. */
export function fontFilePath(file: string): string | undefined {
  const family = familyOfFile(file);
  return family && fontsRequire.resolve(`${family.package}/files/${file}`);
}

/** The bytes of a bundled face file. */
export async function readFontFile(file: string): Promise<Buffer> {
  const path = fontFilePath(file);
  if (!path) throw new Error(`Unknown font file "${file}"`);
  return readFile(path);
}

/** A face file as a data URL, for self-contained HTML (the PDF). */
export async function fontDataUrl(file: string): Promise<string> {
  return `data:font/woff2;base64,${(await readFontFile(file)).toString("base64")}`;
}

/** Package versions of the bundled fonts, for `engineVersion`. */
export const FONTS_VERSION: string = FONT_FAMILIES.map((f) => {
  const pkg = JSON.parse(readFileSync(fontsRequire.resolve(`${f.package}/package.json`), "utf8")) as { version: string };
  return `${f.package.replace("@fontsource/", "")}@${pkg.version}`;
}).join(",");
