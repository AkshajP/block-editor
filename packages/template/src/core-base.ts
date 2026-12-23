import type { TemplateSpec } from "./types";

/**
 * core/base@1: the system template every other template extends (SCHEMA.md
 * §4.2). Three content regions — front (i, ii, …), body (1, 2, …; sections
 * only at the top level), back (continues the body's numbering) — plus
 * title/author fields, section/figure/table counters, a small style sheet
 * (including list markers and ruled tables, since renderers add no defaults),
 * caption/heading labels, and the basic authoring palette (nothing required,
 * every mark allowed). No running headers/footers, borders, or generated
 * pages; templates add those.
 *
 * Section rendering is depth-specific: `blocks["section.2"]` applies to
 * second-level sections and merges over `blocks.section`.
 */
export const CORE_BASE: TemplateSpec = {
  specVersion: 1,
  extends: null,
  page: {
    size: "A4",
    margins: { top: 72, bottom: 72, inner: 72, outer: 72 },
    facing: false,
  },
  regions: [
    {
      id: "front",
      label: "Front matter",
      kind: "content",
      role: "front",
      pageNumbering: { numeral: "lowerRoman", start: 1 },
    },
    {
      id: "body",
      label: "Body",
      kind: "content",
      role: "body",
      topLevel: ["section"],
      pageNumbering: { numeral: "decimal", start: 1 },
    },
    {
      id: "back",
      label: "Back matter",
      kind: "content",
      role: "back",
      pageNumbering: { numeral: "decimal", start: "continue" },
    },
  ],
  fields: {
    title: {
      type: "richText",
      required: true,
      label: "Title",
    },
    author: {
      type: "string",
      required: false,
      label: "Author",
      default: "",
    },
  },
  counters: {
    section1: {
      incrementOn: { types: ["section"], depth: 1, role: "body", where: { numbered: true } },
      resetBy: null,
      startAt: 1,
      numeral: "decimal",
    },
    section2: {
      incrementOn: { types: ["section"], depth: 2, where: { numbered: true } },
      resetBy: "section1",
      startAt: 1,
      numeral: "decimal",
    },
    figure: {
      incrementOn: { types: ["figure"], where: { numbered: true } },
      resetBy: "section1",
      startAt: 1,
      numeral: "decimal",
    },
    table: {
      incrementOn: { types: ["table"], where: { numbered: true } },
      resetBy: "section1",
      startAt: 1,
      numeral: "decimal",
    },
  },
  styles: {
    base: { font: "Source Serif 4", size: 11, leading: 1.45, color: "#111111" },
    body: {
      inherit: "base",
      align: "justify",
      spaceAfter: 0,
      indentFirstLine: 18,
      widows: 2,
      orphans: 2,
    },
    h1: { inherit: "base", size: 22, bold: true, spaceBefore: 0, spaceAfter: 18, keepWithNext: true },
    h2: { inherit: "base", size: 15, bold: true, spaceBefore: 18, spaceAfter: 8, keepWithNext: true },
    caption: { inherit: "base", size: 9.5, leading: 1.3, align: "center", spaceBefore: 6 },
    captionNum: { bold: true },
    tocEntry1: { inherit: "base", size: 11, spaceBefore: 8 },
    tocEntry2: { inherit: "base", size: 10.5, indentLeft: 18 },
    list: { inherit: "body", indentFirstLine: 0, indentLeft: 18, spaceAfter: 6, bullet: "disc", listNumber: "decimal" },
    tableFrame: { width: 100, spaceBefore: 6, spaceAfter: 12, borderTop: { width: 0.75 }, borderBottom: { width: 0.75 } },
    tableBoxedFrame: { inherit: "tableFrame", border: { width: 0.75 } },
    tableCell: {
      inherit: "base",
      size: 10,
      padding: { top: 3, right: 6, bottom: 3, left: 6 },
      borderBottom: { width: 0.25, color: "#999999" },
      keepTogether: true,
    },
    tableHead: { inherit: "tableCell", bold: true, borderBottom: { width: 0.5 } },
    tableRowHead: { inherit: "tableCell", bold: true },
    tableNumeric: { inherit: "tableCell", align: "right" },
    tableText: {},
  },
  blocks: {
    paragraph: { style: "body" },
    list: { style: "list" },
    tableCell: { style: "tableCell" },
    // Header and numeric cells, and paragraphs inside cells, are told apart
    // by the resolver (SCHEMA.md §3.5, "Table cells").
    "tableCell#head": { style: "tableHead" },
    "tableCell#rowHead": { style: "tableRowHead" },
    "tableCell#numeric": { style: "tableNumeric" },
    "paragraph#cell": { style: "tableText" },
    section: {
      style: "h1",
      numbering: { counter: "section1" },
      tocDepth: 1,
      label: { runs: [{ counter: "section1" }, { lit: "  " }] },
      labelPlacement: "before",
    },
    "section.2": {
      style: "h2",
      numbering: { counter: "section2" },
      tocDepth: 2,
      label: { runs: [{ counter: "section1" }, { lit: "." }, { counter: "section2" }, { lit: "  " }] },
      labelPlacement: "before",
    },
    figure: {
      style: "caption",
      numbering: { counter: "figure" },
      labelPlacement: "below",
      label: {
        runs: [
          { lit: "Figure ", style: "captionNum" },
          { counter: "figure", style: "captionNum" },
          { lit: ": " },
          { field: "self.title" },
        ],
      },
    },
    table: {
      style: "caption",
      frameStyle: "tableFrame",
      numbering: { counter: "table" },
      labelPlacement: "above",
      label: {
        runs: [
          { lit: "Table ", style: "captionNum" },
          { counter: "table", style: "captionNum" },
          { lit: ": " },
          { field: "self.title" },
        ],
      },
    },
    "table#boxed": { frameStyle: "tableBoxedFrame" },
  },
  refs: {
    section: {
      full: { runs: [{ lit: "Section " }, { counter: "section1" }] },
      numberOnly: { runs: [{ counter: "section1" }] },
    },
    "section.2": {
      full: { runs: [{ lit: "Section " }, { counter: "section1" }, { lit: "." }, { counter: "section2" }] },
      numberOnly: { runs: [{ counter: "section1" }, { lit: "." }, { counter: "section2" }] },
    },
    figure: {
      full: { runs: [{ lit: "Figure " }, { counter: "figure" }] },
      numberOnly: { runs: [{ counter: "figure" }] },
    },
    table: {
      full: { runs: [{ lit: "Table " }, { counter: "table" }] },
      numberOnly: { runs: [{ counter: "table" }] },
    },
  },
  generated: [],
  authoring: {
    palette: {
      paragraph: { label: "Text", base: "paragraph", focus: "text" },
      heading: { label: "Heading", base: "section", focus: "title", children: ["paragraph"] },
      list: { label: "List", base: "list" },
      figure: { label: "Image", base: "figure", focus: "title" },
      table: { label: "Table", base: "table", focus: "title" },
      tableBoxed: { label: "Table (boxed)", base: "table", variant: "boxed", focus: "title" },
      code: { label: "Code", base: "code", focus: "code" },
      quote: { label: "Quote", base: "quote" },
      equation: { label: "Equation", base: "equation", focus: "latex" },
    },
  },
  onUnknownBlock: "fallbackParagraph",
};

