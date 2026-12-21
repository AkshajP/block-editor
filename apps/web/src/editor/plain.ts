import type { Inline } from "@block-editor/doc-model";

/** Inline content as plain text (atoms shown by their short form). */
export function plainText(inlines: Inline[] | undefined): string {
  return (inlines ?? [])
    .map((i) => ("text" in i ? i.text : i.type === "abbr" ? i.short : i.type === "break" ? "\n" : ""))
    .join("");
}

/** Edited plain text back to inlines, keeping the previous runs (and their
 * marks) when the text didn't change. */
export function fromPlainText(text: string, previous: Inline[] | undefined): Inline[] {
  if (previous && plainText(previous) === text) return previous;
  return text === "" ? [] : [{ text }];
}
