import { describe, expect, it } from "vitest";
import {
  type Block,
  type BlockId,
  BlockSchema,
  type Inline,
  validateContentTree,
} from "@block-editor/doc-model";
import { canonicalInlines, contentToLexical, lexicalToContent } from "./convert";
import type { SerializedEditorState, SerializedElement, SerializedNode } from "./serialized";

const ids = () => {
  let n = 0;
  return () => `blk_new${n++}` as BlockId;
};
const roundTrip = (blocks: Block[]) => lexicalToContent(JSON.parse(JSON.stringify(contentToLexical(blocks))), ids());

const p = (id: string, text: Inline[] = [{ text: id }], attrs: Record<string, unknown> = {}): Block =>
  ({ id, type: "paragraph", attrs, text }) as Block;
const section = (id: string, title: string, children: Block[] = [], attrs: Record<string, unknown> = {}): Block =>
  ({ id, type: "section", attrs: { title: [{ text: title }], numbered: true, ...attrs }, children }) as Block;
const item = (id: string, children: Block[]): Block => ({ id, type: "listItem", attrs: {}, children }) as Block;
const list = (id: string, ordered: boolean, items: Block[], attrs: Record<string, unknown> = {}): Block =>
  ({ id, type: "list", attrs: { ordered, ...attrs }, children: items }) as Block;

const FIGURE = {
  id: "blk_fig",
  type: "figure",
  attrs: { assetId: "ast_1", title: [{ text: "Architecture", marks: [{ t: "italic" }] }], alt: "Boxes", numbered: true, labelKey: "fig:a" },
} as Block;
const TABLE = {
  id: "blk_tbl",
  type: "table",
  attrs: { title: [{ text: "Parts" }], numbered: true, header: "firstRow", columns: 1 },
  children: [{ id: "blk_tr", type: "tableRow", attrs: {}, children: [{ id: "blk_td", type: "tableCell", attrs: {}, children: [p("blk_tdp")] }] }],
} as Block;

const RICH: Inline[] = [
  { text: "Bold ", marks: [{ t: "bold" }] },
  { text: "both", marks: [{ t: "bold" }, { t: "italic" }] },
  { text: " plain " },
  { text: "link", marks: [{ t: "link", href: "https://example.com" }] },
  { text: " linked bold", marks: [{ t: "bold" }, { t: "link", href: "https://example.com" }] },
  { type: "break" },
  { text: "Bonjour", marks: [{ t: "lang", tag: "fr" }] },
  { text: " H" },
  { text: "2", marks: [{ t: "sub" }] },
  { text: "O x" },
  { text: "2", marks: [{ t: "sup" }] },
  { text: " ", marks: [] },
  { text: "code", marks: [{ t: "code" }, { t: "underline" }, { t: "strike" }] },
  { type: "ref", target: "fig:a", display: "full" },
  { type: "abbr", short: "CNN", expansion: "Convolutional Neural Network" },
  { type: "footnote", content: [{ text: "See " }, { text: "also", marks: [{ t: "italic" }] }] },
];

const DOC: Block[] = [
  p("blk_intro_text", [{ text: "Before any heading." }], { role: "abstract" }),
  section("blk_s1", "Introduction", [
    p("blk_p1", RICH),
    section("blk_s11", "Background", [
      p("blk_p2"),
      section("blk_s111", "Detail", [p("blk_p3")]),
    ], { labelKey: "sec:bg" }),
    section("blk_s12", "Scope", [], { numbered: false }),
  ]),
  section("blk_s2", "Design", [
    list("blk_l1", false, [
      item("blk_i1", [p("blk_i1p", [{ text: "One", marks: [{ t: "bold" }] }])]),
      item("blk_i2", [
        p("blk_i2p", [{ text: "Two" }]),
        list("blk_l2", true, [item("blk_i21", [p("blk_i21p", [{ text: "Two.one" }])])]),
        p("blk_i2p2", [{ text: "Second paragraph of two" }]),
      ]),
    ], { variant: "tight" }),
    { id: "blk_q", type: "quote", attrs: { attribution: "Someone" }, children: [p("blk_qp1"), p("blk_qp2"), list("blk_ql", false, [item("blk_qi", [p("blk_qip")])])] } as Block,
    FIGURE,
    TABLE,
    { id: "blk_eq", type: "equation", attrs: { latex: "e=mc^2", numbered: true } } as Block,
    { id: "blk_code", type: "code", attrs: { code: "let x = 1;\n", language: "ts" } } as Block,
    { id: "blk_field", type: "field", attrs: { fieldKey: "title" } } as Block,
  ]),
  { id: "blk_gen", type: "generated", attrs: { generatedId: "gen_toc" } } as Block,
];

/** The normal form: inlines canonical (marks ordered, runs merged). */
function canonical(blocks: Block[]): Block[] {
  return blocks.map((b) => {
    const out = JSON.parse(JSON.stringify(b)) as Record<string, any>;
    if (Array.isArray(out.text)) out.text = canonicalInlines(out.text);
    if (Array.isArray(out.attrs?.title)) out.attrs.title = canonicalInlines(out.attrs.title);
    if (Array.isArray(out.children)) out.children = canonical(out.children);
    return out as Block;
  });
}

describe("contentToLexical / lexicalToContent", () => {
  it("round-trips every block type, mark, and atom", () => {
    expect(roundTrip(DOC)).toEqual(canonical(DOC));
  });

  it("produces valid content", () => {
    const blocks = roundTrip(DOC);
    for (const b of blocks) {
      const parsed = BlockSchema.safeParse(b);
      expect(parsed.success, `${b.id}: ${parsed.success ? "" : JSON.stringify(parsed.error.issues).slice(0, 400)}`).toBe(true);
    }
    expect(validateContentTree({ schemaVersion: 1, regions: { main: { blocks } } }).errors).toEqual([]);
  });

  it("lays sections out flat, as headings at their depth", () => {
    const nodes = contentToLexical(DOC).root.children;
    expect(nodes.filter((n) => n.type === "heading").map((n) => n.tag)).toEqual(["h1", "h2", "h3", "h2", "h1"]);
    expect(nodes.map((n) => n.type).slice(0, 6)).toEqual(["paragraph", "heading", "paragraph", "heading", "paragraph", "heading"]);
  });

  it("keeps marks in Lexical's own format bits, links as link elements", () => {
    const para = contentToLexical([p("blk_x", RICH)]).root.children[0] as SerializedElement;
    const [bold, both] = para.children;
    expect([bold.format, both.format]).toEqual([1, 3]);
    expect(para.children.filter((n) => n.type === "link").map((n) => (n as SerializedElement).children.length)).toEqual([2]);
    expect(para.children.map((n) => n.type)).toContain("be-footnote");
  });

  it("keeps locked-skeleton slots on sections, paragraphs and cards", () => {
    const blocks = [
      { id: "blk_p", type: "paragraph", attrs: { slot: "note" }, text: [{ text: "x" }] },
      { id: "blk_f", type: "field", attrs: { fieldKey: "title", slot: "title" } },
      { id: "blk_s", type: "section", attrs: { title: [{ text: "Abstract" }], numbered: false, slot: "abstract" }, children: [] },
    ] as Block[];
    expect(roundTrip(blocks)).toEqual(canonical(blocks));
  });

  it("round-trips an empty region", () => {
    expect(contentToLexical([]).root.children.map((n) => [n.type, n.$])).toEqual([["paragraph", undefined]]);
    expect(roundTrip([])).toEqual([]);
  });
});

describe("editing in Lexical", () => {
  const heading = (tag: string, text: string, meta?: object): SerializedNode => ({
    type: "heading",
    version: 1,
    tag,
    children: [{ type: "text", version: 1, text, format: 0, detail: 0, mode: "normal", style: "" }],
    direction: null,
    format: "",
    indent: 0,
    ...(meta ? { $: { meta } } : {}),
  });
  const para = (text: string, meta?: object): SerializedNode => ({
    type: "paragraph",
    version: 1,
    children: text ? [{ type: "text", version: 1, text, format: 0, detail: 0, mode: "normal", style: "" }] : [],
    direction: null,
    format: "",
    indent: 0,
    textFormat: 0,
    textStyle: "",
    ...(meta ? { $: { meta } } : {}),
  });
  const state = (children: SerializedNode[]): SerializedEditorState => ({
    root: { type: "root", version: 1, children, direction: null, format: "", indent: 0 },
  });

  it("gives new nodes fresh ids and new headings numbered sections", () => {
    const out = lexicalToContent(state([heading("h1", "New"), para("Text")]), ids());
    expect(out).toEqual([
      { id: "blk_new0", type: "section", attrs: { numbered: true, title: [{ text: "New" }] }, children: [
        { id: "blk_new1", type: "paragraph", attrs: {}, text: [{ text: "Text" }] },
      ] },
    ]);
  });

  it("re-ids pasted copies so block ids stay unique", () => {
    const meta = { id: "blk_a", attrs: {} };
    const out = lexicalToContent(state([para("one", meta), para("copy", meta)]), ids());
    expect(out.map((b) => b.id)).toEqual(["blk_a", "blk_new0"]);
  });

  it("stores no variant on sections (their type comes from their level)", () => {
    const out = lexicalToContent(state([heading("h1", "Intro", { id: "blk_c", attrs: { numbered: true, variant: "chapter" } })]), ids());
    expect(out[0].attrs).toEqual({ numbered: true, title: [{ text: "Intro" }] });
  });

  it("nests by heading level, even when a level is skipped", () => {
    const out = lexicalToContent(state([heading("h1", "A"), heading("h3", "A.x"), para("in A.x"), heading("h2", "B"), heading("h1", "C")]), ids());
    const shape = (b: Block): unknown =>
      b.type === "section" ? [(b.attrs.title[0] as { text: string }).text, b.children.map(shape)] : b.type;
    expect(out.map(shape)).toEqual([["A", [["A.x", ["paragraph"]], ["B", []]]], ["C", []]]);
  });

  it("drops empty paragraphs that were never saved, keeps saved ones", () => {
    const out = lexicalToContent(state([para(""), para("", { id: "blk_kept", attrs: {} })]), ids());
    expect(out).toEqual([{ id: "blk_kept", type: "paragraph", attrs: {}, text: [] }]);
  });

  it("keeps the text of node types it doesn't model", () => {
    const out = lexicalToContent(
      state([{ type: "mystery", version: 1, children: [{ type: "text", version: 1, text: "kept", format: 2, detail: 0, mode: "normal", style: "" }] }]),
      ids()
    );
    expect(out).toEqual([{ id: "blk_new0", type: "paragraph", attrs: {}, text: [{ text: "kept", marks: [{ t: "italic" }] }] }]);
  });
});

// A small seeded generator instead of a property-testing dependency: many
// random documents, each must survive the round trip unchanged.
describe("random documents", () => {
  function rng(seed: number) {
    let s = seed;
    return () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  }

  function generate(seed: number): Block[] {
    const r = rng(seed);
    const pick = <T,>(xs: T[]): T => xs[Math.floor(r() * xs.length)];
    let n = 0;
    const id = () => `blk_g${seed}_${n++}` as BlockId;
    const MARKS = [{ t: "bold" }, { t: "italic" }, { t: "underline" }, { t: "strike" }, { t: "code" }, { t: "sup" }, { t: "sub" }, { t: "link", href: "https://x.test/" + Math.floor(r() * 3) }, { t: "lang", tag: "de" }];
    const inlines = (): Inline[] =>
      Array.from({ length: 1 + Math.floor(r() * 5) }, (): Inline => {
        const k = r();
        if (k < 0.08) return { type: "break" };
        if (k < 0.14) return { type: "ref", target: "sec:x", display: pick(["full", "numberOnly", "page"] as const) };
        if (k < 0.2) return { type: "abbr", short: "API", ...(r() < 0.5 ? { expansion: "Application Programming Interface" } : {}) };
        if (k < 0.24) return { type: "footnote", content: [{ text: "note" }] };
        const marks = MARKS.filter(() => r() < 0.2) as Inline extends infer _ ? any[] : never;
        return marks.length ? { text: pick(["a", "word", "two words", "x "]), marks } : { text: pick(["a", "word", " b"]) };
      });
    const para = (): Block => ({ id: id(), type: "paragraph", attrs: {}, text: inlines() }) as Block;
    const listOf = (depth: number): Block =>
      ({
        id: id(),
        type: "list",
        attrs: { ordered: r() < 0.5 },
        children: Array.from({ length: 1 + Math.floor(r() * 3) }, () => ({
          id: id(),
          type: "listItem",
          attrs: {},
          children: [para(), ...(depth < 2 && r() < 0.3 ? [listOf(depth + 1)] : [])],
        })),
      }) as Block;
    const leaf = (): Block => {
      const k = r();
      if (k < 0.5) return para();
      if (k < 0.7) return listOf(0);
      if (k < 0.8) return { id: id(), type: "quote", attrs: {}, children: [para(), ...(r() < 0.5 ? [para()] : [])] } as Block;
      if (k < 0.9) return { id: id(), type: "code", attrs: { code: "x" } } as Block;
      return { id: id(), type: "equation", attrs: { latex: "a", numbered: r() < 0.5 } } as Block;
    };
    const sectionAt = (depth: number): Block =>
      ({
        id: id(),
        type: "section",
        attrs: { title: inlines().filter((i) => "text" in i || i.type !== "footnote"), numbered: r() < 0.8 },
        children: [
          ...Array.from({ length: Math.floor(r() * 3) }, leaf),
          ...(depth < 4 ? Array.from({ length: Math.floor(r() * 2.5) }, () => sectionAt(depth + 1)) : []),
        ],
      }) as Block;
    return [...Array.from({ length: Math.floor(r() * 2) }, leaf), ...Array.from({ length: 1 + Math.floor(r() * 3) }, () => sectionAt(1))];
  }

  it("round-trips 300 random documents", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const doc = generate(seed);
      expect(roundTrip(doc), `seed ${seed}`).toEqual(canonical(doc));
    }
  });
});
