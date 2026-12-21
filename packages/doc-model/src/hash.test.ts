import { describe, expect, it } from "vitest";
import { canonicalJson, contentHash } from "./hash";
import { validDoc } from "./fixtures";

describe("canonicalJson", () => {
  it("produces the same output regardless of key order", () => {
    const a = { x: 1, y: 2, z: { b: 1, a: 2 } };
    const b = { z: { a: 2, b: 1 }, y: 2, x: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
  });

  it("preserves array order", () => {
    expect(canonicalJson([1, 2, 3])).toBe("[1,2,3]");
    expect(canonicalJson([3, 2, 1])).not.toBe(canonicalJson([1, 2, 3]));
  });

  it("produces deterministic output for nested docs with different key orders", () => {
    const doc1 = validDoc();
    const doc2 = JSON.parse(JSON.stringify(doc1));
    // reorder keys
    const reordered = { regions: { back: doc2.regions.back, front: doc2.regions.front, body: doc2.regions.body }, schemaVersion: doc2.schemaVersion };
    expect(canonicalJson(doc1)).toBe(canonicalJson(reordered));
  });
});

describe("contentHash", () => {
  it("is deterministic for the same doc", () => {
    const doc = validDoc();
    expect(contentHash(doc)).toBe(contentHash(doc));
  });

  it("is deterministic regardless of object key order", () => {
    const doc1 = validDoc();
    const doc2 = { regions: { body: doc1.regions.body, back: doc1.regions.back, front: doc1.regions.front }, schemaVersion: doc1.schemaVersion };
    expect(contentHash(doc1)).toBe(contentHash(doc2 as any));
  });

  it("has the sha256: prefix and a 64-char hex digest", () => {
    const hash = contentHash(validDoc());
    expect(hash).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("changes when content changes", () => {
    const doc1 = validDoc();
    const doc2 = validDoc();
    (doc2.regions.front.blocks[0] as any).text = [{ text: "different content" }];
    expect(contentHash(doc1)).not.toBe(contentHash(doc2));
  });
});
