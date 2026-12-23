import type { TemplateSpec } from "../types";

/**
 * System thesis template (version 1). Extends core/base@1 and:
 *  - lays the document out as regions: a template-owned cover (unnumbered),
 *    prelims (i, ii, …), main (1, 2, …; chapters start recto), and end
 *    matter that continues the main numbering;
 *  - switches on every MVP macro (contents, figures, tables, abbreviations);
 *  - adds a "Chapter" block: every top-level section in the main matter is
 *    one (`levels`), a centred title that always starts on a new
 *    right-hand page, labelled "Chapter N" in italics. Authors can't apply
 *    marks to a chapter title, so the template alone decides how it looks;
 *  - requires every image to have a caption and alt text;
 *  - computes the figure count and body word count;
 *  - provisions a locked Abstract and Acknowledgements in the prelims:
 *    authors write their content but can't delete or retitle them.
 *
 * Stored as an *authored* spec (only what differs from the base); flatten
 * it against core/base@1 before use. Published versions are immutable —
 * changes ship as THESIS_V2.
 */
export const THESIS_V1: TemplateSpec = {
  specVersion: 1,
  extends: { id: "core-base", version: 1 },
  page: {
    size: "A4",
    margins: { top: 85, bottom: 85, inner: 99, outer: 64 },
    facing: true,
  },
  regions: [
    {
      id: "cover",
      label: "Title page",
      kind: "template",
      role: "front",
      lines: [
        { style: "coverTitle", runs: [{ field: "title" }] },
        { style: "coverLine", runs: [{ field: "author" }] },
        { style: "coverNote", runs: [{ lit: "A thesis submitted for the degree of Doctor of Philosophy" }] },
        { style: "coverLine", runs: [{ field: "institution" }] },
        { style: "coverLine", runs: [{ field: "submittedOn" }] },
      ],
      pageNumbering: null,
    },
    {
      id: "prelims",
      label: "Preliminaries",
      kind: "content",
      role: "front",
      pageNumbering: { numeral: "lowerRoman", start: 1 },
      footer: { style: "footer", center: [{ pageNumber: true }] },
    },
    {
      id: "main",
      label: "Chapters",
      kind: "content",
      role: "body",
      topLevel: ["section"],
      levels: ["chapter"],
      pageNumbering: { numeral: "decimal", start: 1 },
      footer: { style: "footer", left: [{ field: "institution" }], right: [{ pageNumber: true }] },
      startOnPage: "recto",
    },
    {
      id: "end",
      label: "End matter",
      kind: "content",
      role: "back",
      pageNumbering: { numeral: "decimal", start: "continue" },
      footer: { style: "footer", left: [{ field: "institution" }], right: [{ pageNumber: true }] },
    },
  ],
  fields: {
    author: { type: "string", required: true, label: "Candidate" },
    supervisor: { type: "string", required: true, label: "Supervisor" },
    institution: { type: "string", required: true, label: "Institution" },
    submittedOn: { type: "date", required: true, label: "Submission date", format: "MMMM yyyy" },
    figureCount: { type: "number", label: "Number of figures", computed: { fn: "count", of: { types: ["figure"], where: { numbered: true } } } },
    bodyWords: { type: "number", label: "Word count", computed: { fn: "wordCount", of: { role: "body" } } },
  },
  counters: {
    // Only chapters are numbered at the top level.
    section1: {
      incrementOn: { types: ["section"], depth: 1, role: "body", where: { numbered: true, variant: "chapter" } },
      resetBy: null,
      startAt: 1,
      numeral: "decimal",
    },
  },
  styles: {
    chapterTitle: { inherit: "base", size: 24, bold: true, align: "center", spaceAfter: 28 },
    chapterLabel: { inherit: "base", size: 13, italic: true, align: "center", color: "#6b6b6b", spaceAfter: 6 },
    tocTitle: { inherit: "base", size: 18, bold: true, spaceAfter: 18 },
    abbrEntry: { inherit: "base", size: 11, spaceBefore: 4 },
    abbrShort: { bold: true },
    captionTitle: { italic: true },
    coverTitle: { inherit: "base", size: 26, bold: true, align: "center", spaceBefore: 144, spaceAfter: 36 },
    coverLine: { inherit: "base", size: 13, align: "center", spaceAfter: 10 },
    coverNote: { inherit: "base", size: 11, italic: true, align: "center", spaceBefore: 48, spaceAfter: 48 },
    footer: { inherit: "base", size: 9, color: "#555555" },
  },
  blocks: {
    // Every generated page (contents, lists) starts on a right-hand page.
    generated: { style: "tocTitle", startOnPage: "recto" },
    figure: {
      label: {
        runs: [
          { lit: "Figure ", style: "captionNum" },
          { counter: "section1", style: "captionNum" },
          { lit: ".", style: "captionNum" },
          { counter: "figure", style: "captionNum" },
          { lit: ": " },
          { field: "self.title", style: "captionTitle" },
        ],
      },
    },
    table: {
      label: {
        runs: [
          { lit: "Table ", style: "captionNum" },
          { counter: "section1", style: "captionNum" },
          { lit: ".", style: "captionNum" },
          { counter: "table", style: "captionNum" },
          { lit: ": " },
          { field: "self.title", style: "captionTitle" },
        ],
      },
    },
    "section#chapter": {
      style: "chapterTitle",
      startOnPage: "recto",
      labelPlacement: "above",
      label: { style: "chapterLabel", runs: [{ lit: "Chapter " }, { counter: "section1" }] },
    },
  },
  refs: {
    figure: {
      full: { runs: [{ lit: "Figure " }, { counter: "section1" }, { lit: "." }, { counter: "figure" }] },
      numberOnly: { runs: [{ counter: "section1" }, { lit: "." }, { counter: "figure" }] },
    },
    table: {
      full: { runs: [{ lit: "Table " }, { counter: "section1" }, { lit: "." }, { counter: "table" }] },
      numberOnly: { runs: [{ counter: "section1" }, { lit: "." }, { counter: "table" }] },
    },
    "section#chapter": {
      full: { runs: [{ lit: "Chapter " }, { counter: "section1" }] },
    },
  },
  authoring: {
    palette: {
      chapter: {
        label: "Chapter",
        base: "section",
        variant: "chapter",
        require: ["title"],
        marks: [],
        focus: "title",
        children: ["paragraph"],
      },
      figure: { label: "Image", base: "figure", focus: "title", require: ["title", "alt"] },
      code: null,
    },
  },
  skeleton: [
    { slot: "abstract", region: "prelims", palette: "heading", title: "Abstract" },
    { slot: "acknowledgements", region: "prelims", palette: "heading", title: "Acknowledgements" },
  ],
  generated: [
    {
      id: "gen_toc",
      macro: "toc",
      title: "Contents",
      place: { region: "prelims", order: 30 },
      options: { maxDepth: 2 },
      entries: {
        "1": {
          style: "tocEntry1",
          leader: "dots",
          showPage: true,
          runs: [{ counter: "section1" }, { lit: "  " }, { field: "self.title" }],
          unnumbered: { runs: [{ field: "self.title" }] },
        },
        "2": {
          style: "tocEntry2",
          leader: "dots",
          showPage: true,
          runs: [
            { counter: "section1" },
            { lit: "." },
            { counter: "section2" },
            { lit: "  " },
            { field: "self.title" },
          ],
        },
      },
    },
    {
      id: "gen_lof",
      macro: "listOfFigures",
      title: "List of Figures",
      place: { region: "prelims", order: 40 },
      entries: {
        "1": {
          style: "tocEntry1",
          leader: "dots",
          showPage: true,
          runs: [
            { counter: "section1" },
            { lit: "." },
            { counter: "figure" },
            { lit: "  " },
            { field: "self.title" },
          ],
        },
      },
    },
    {
      id: "gen_lot",
      macro: "listOfTables",
      title: "List of Tables",
      place: { region: "prelims", order: 50 },
      entries: {
        "1": {
          style: "tocEntry1",
          leader: "dots",
          showPage: true,
          runs: [
            { counter: "section1" },
            { lit: "." },
            { counter: "table" },
            { lit: "  " },
            { field: "self.title" },
          ],
        },
      },
    },
    {
      id: "gen_abbr",
      macro: "abbreviations",
      title: "List of Abbreviations",
      place: { region: "prelims", order: 60 },
      options: { sort: "alpha", showPage: "none" },
      entries: {
        "1": {
          style: "abbrEntry",
          leader: "none",
          runs: [{ field: "self.short", style: "abbrShort" }, { lit: "  " }, { field: "self.expansion" }],
        },
      },
    },
  ],
  onUnknownBlock: "error",
};
