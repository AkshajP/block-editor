import type { Block, BlockId, ContentDoc } from "@block-editor/doc-model";

const para = (id: BlockId, text: string, ref?: { target: string; display: "full" | "page" }): Block => ({
  id,
  type: "paragraph",
  attrs: {},
  text: ref ? [{ text }, { type: "ref", target: ref.target, display: ref.display }, { text: "." }] : [{ text }],
});

const LOREM =
  "The platform follows a modular, real-time architecture. Authors write semantic content; the template decides " +
  "how it looks and prints, from fonts and spacing to page numbering, running footers, and borders. ";

/** Roughly `pages` pages of A4 body text. */
const filler = (prefix: string, pages: number): Block[] =>
  Array.from({ length: pages * 6 }, (_, i) => para(`blk_${prefix}_${i}`, LOREM.repeat(3)));

const section = (id: BlockId, title: string, children: Block[], labelKey?: string): Block => ({
  id,
  type: "section",
  attrs: { title: [{ text: title }], numbered: true, ...(labelKey ? { labelKey } : {}) },
  children,
});

/** A multi-page report for REPORT_V1: acknowledgements and contents in the
 * prelims, three chapters over several pages, an appendix in the end pages,
 * and a page reference. */
export const LONG_REPORT: ContentDoc = {
  schemaVersion: 1,
  regions: {
    prelims: {
      blocks: [
        {
          id: "blk_ack",
          type: "section",
          attrs: { title: [{ text: "Acknowledgements" }], numbered: false },
          children: filler("ack", 1),
        },
      ],
    },
    main: {
      blocks: [
        section("blk_intro", "Introduction", [
          para("blk_see", "The design is on page ", { target: "sec:design", display: "page" }),
          ...filler("intro", 2),
        ]),
        section("blk_design", "System Design", [section("blk_arch", "Architecture", filler("arch", 2))], "sec:design"),
        section("blk_results", "Results", [
          {
            id: "blk_list",
            type: "list",
            attrs: { ordered: false },
            children: ["Real-time editor", "Renderer", "Storage"].map((t, i) => ({
              id: `blk_li_${i}`,
              type: "listItem",
              attrs: {},
              text: [{ text: t, marks: [{ t: "bold" }] }, { text: ": one part of the system." }],
              children: [],
            })),
          } as Block,
          {
            id: "blk_tbl",
            type: "table",
            attrs: { title: [{ text: "Components" }], numbered: true, header: "firstRow", columns: 2 },
            children: [
              ["Component", "Role"],
              ["Editor", "Authoring"],
              ["Renderer", "PDF output"],
            ].map((cells, r) => ({
              id: `blk_tr_${r}`,
              type: "tableRow",
              attrs: {},
              children: cells.map((c, i) => ({
                id: `blk_td_${r}_${i}`,
                type: "tableCell",
                attrs: {},
                children: [para(`blk_td_${r}_${i}_p`, c)],
              })),
            })),
          } as Block,
          ...filler("res", 1),
        ]),
      ],
    },
    end: { blocks: [section("blk_appendix", "Appendix", filler("app", 1))] },
  },
};

export const REPORT_FIELDS = {
  title: [{ text: "System Design Report" }],
  authors: "Team Platform",
  institution: "Institute of Things",
  reportDate: "2026-12-19",
};
