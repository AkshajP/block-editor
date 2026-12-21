import { createHash } from "crypto";
import type { ContentDoc } from "./types";

/**
 * canonicalJson: deterministic JSON stringify. Object keys are sorted
 * recursively so that semantically identical objects always serialize to
 * the same string regardless of key insertion order. Arrays preserve order
 * (array order is semantically meaningful in the content model).
 */
export function canonicalJson(value: unknown): string {
  return stringify(value);
}

function stringify(value: unknown): string {
  if (value === undefined) {
    return "null";
  }
  if (value === null || typeof value === "number" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stringify(v)).join(",")}]`;
  }
  if (typeof value === "object") {
    const keys = Object.keys(value as Record<string, unknown>).sort();
    const entries = keys.map(
      (key) => `${JSON.stringify(key)}:${stringify((value as Record<string, unknown>)[key])}`
    );
    return `{${entries.join(",")}}`;
  }
  // functions, symbols, etc. — not expected in a ContentDoc
  return "null";
}

/** `sha256:<hex>` of a value's canonical JSON. */
export function jsonHash(value: unknown): string {
  const digest = createHash("sha256").update(canonicalJson(value)).digest("hex");
  return `sha256:${digest}`;
}

export function contentHash(doc: ContentDoc): string {
  return jsonHash(doc);
}
