import type { Block, ContentDoc, ParagraphBlock, SectionBlock } from "./types";

export function paragraph(id: string, text = "hello"): ParagraphBlock {
  return {
    id: id as any,
    type: "paragraph",
    attrs: {},
    text: [{ text }],
  };
}

export function section(id: string, title = "Title", children: Block[] = [], labelKey?: string): SectionBlock {
  return {
    id: id as any,
    type: "section",
    attrs: { title: [{ text: title }], numbered: true, ...(labelKey ? { labelKey } : {}) },
    children,
  };
}

export function validDoc(): ContentDoc {
  return {
    schemaVersion: 1,
    regions: {
      front: { blocks: [paragraph("blk_front1")] },
      body: { blocks: [section("blk_sec1", "Intro", [paragraph("blk_p1")])] },
      back: { blocks: [paragraph("blk_back1")], pageStart: "iii" },
    },
  };
}

/** Test shorthand: a document with regions front, body, and back. */
export function docOf(parts: { front?: Block[]; body?: Block[]; back?: Block[] }): ContentDoc {
  return {
    schemaVersion: 1,
    regions: {
      front: { blocks: parts.front ?? [] },
      body: { blocks: parts.body ?? [] },
      back: { blocks: parts.back ?? [] },
    },
  };
}
