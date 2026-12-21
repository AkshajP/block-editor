import type { TemplateSpec } from "../types";

/**
 * System report template (version 1), extending core/base@1. Four
 * regions, each with its own page treatment:
 *
 *  - cover:   the title, then a framed table of the authors, institution,
 *             and date fields. No page number, no border, no footer.
 *  - prelims: acknowledgements, abstract, contents. Roman numerals (i, ii, …)
 *             with an italic footer: institution left, page number right.
 *  - main:    the report itself. Decimal numbering from 1, a ruled page
 *             border, the same footer in regular weight under a rule;
 *             chapters on tinted bands, figures framed.
 *  - end:     appendices and references. Numbering continues from main;
 *             smaller body text and a centred page number.
 *
 * Authors may override any region's first page number per document; it's
 * parsed in that region's numeral style.
 */
export const REPORT_V1: TemplateSpec = {
  specVersion: 1,
  extends: { id: "core-base", version: 1 },
  page: {
    size: "A4",
    margins: { top: 72, bottom: 72, inner: 72, outer: 72 },
    facing: false,
  },
  regions: [
    {
      id: "cover",
      label: "Cover",
      kind: "template",
      role: "front",
      lines: [
        { style: "coverTitle", runs: [{ field: "title" }] },
        {
          style: "fieldsFrame",
          fieldTable: { fields: ["authors", "institution", "reportDate"], labelStyle: "fieldKey", valueStyle: "fieldValue" },
        },
      ],
      pageNumbering: null,
      header: null,
      footer: null,
      border: null,
    },
    {
      id: "prelims",
      label: "Preliminaries",
      kind: "content",
      role: "front",
      pageNumbering: { numeral: "lowerRoman", start: 1 },
      footer: { style: "footerPrelims", left: [{ field: "institution" }], right: [{ pageNumber: true }] },
      border: null,
    },
    {
      id: "main",
      label: "Report",
      kind: "content",
      role: "body",
      topLevel: ["section"],
      pageNumbering: { numeral: "decimal", start: 1 },
      footer: { style: "footerMain", left: [{ field: "institution" }], right: [{ pageNumber: true }] },
      border: { width: 0.75, color: "#333333", style: "solid", inset: 24 },
    },
    {
      id: "end",
      label: "End pages",
      kind: "content",
      role: "back",
      pageNumbering: { numeral: "decimal", start: "continue" },
      footer: { style: "footerMain", center: [{ pageNumber: true }] },
      border: null,
    },
  ],
  fields: {
    authors: { type: "string", required: true, label: "Authors" },
    institution: { type: "string", required: true, label: "Institute name" },
    reportDate: { type: "date", required: true, label: "Date", format: "d MMMM yyyy" },
  },
  counters: {},
  styles: {
    coverTitle: { inherit: "base", size: 28, bold: true, align: "center", spaceBefore: 160, spaceAfter: 32 },
    fieldsFrame: { width: 80, align: "center", border: { width: 0.75, color: "#555555" } },
    fieldKey: {
      inherit: "base",
      size: 11,
      bold: true,
      align: "left",
      width: 30,
      background: "#e8ecf3",
      padding: { top: 4, right: 8, bottom: 4, left: 8 },
      borderBottom: { width: 0.5, color: "#555555" },
    },
    fieldValue: {
      inherit: "base",
      size: 11,
      align: "left",
      padding: { top: 4, right: 8, bottom: 4, left: 8 },
      borderBottom: { width: 0.5, color: "#555555" },
    },
    footerPrelims: { inherit: "base", size: 9, italic: true, color: "#555555", spaceBefore: 12 },
    footerMain: { inherit: "base", size: 9, color: "#333333", spaceBefore: 12, padding: { top: 4 }, borderTop: { width: 0.5, color: "#333333" } },
    chapterBand: { inherit: "h1", size: 18, spaceBefore: 18, background: "#e8ecf3", padding: { top: 3, right: 6, bottom: 3, left: 6 }, borderBottom: { width: 0.75, color: "#555555" } },
    figureFrame: { width: 90, align: "center", spaceBefore: 6, spaceAfter: 12, padding: 8, border: { width: 0.5, color: "#999999" } },
    endBody: { inherit: "body", size: 10 },
    tocTitle: { inherit: "base", size: 18, bold: true, spaceAfter: 18 },
  },
  blocks: {
    "paragraph@end": { style: "endBody" },
    "section@main": { style: "chapterBand" },
    figure: { frameStyle: "figureFrame" },
    generated: { style: "tocTitle", startOnPage: "next" },
  },
  refs: {},
  generated: [
    {
      id: "gen_toc",
      macro: "toc",
      title: "Contents",
      place: { region: "prelims", order: 10 },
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
          runs: [{ counter: "section1" }, { lit: "." }, { counter: "section2" }, { lit: "  " }, { field: "self.title" }],
        },
      },
    },
  ],
  onUnknownBlock: "fallbackParagraph",
};
