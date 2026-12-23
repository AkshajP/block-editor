import type { Block, ContentDoc } from "@block-editor/doc-model";

const p = (id: string, text: unknown[]): Block => ({ id, type: "paragraph", attrs: {}, text }) as Block;

/** A small thesis in the thesis template's regions (the cover is
 * template-owned, so it has no content here; prelims start at page iii).
 * Exercises: chapters with nested
 * sections, an unnumbered top-level section (a chapter, by its level, with
 * `numbered: false`), numbered and unnumbered
 * figures (one missing its caption), a table, forward and backward refs,
 * and abbreviations with a conflicting and a missing expansion. */
export const THESIS_CONTENT: ContentDoc = {
  schemaVersion: 1,
  regions: {
    prelims: {
      role: "front",
      pageStart: "iii",
      blocks: [
        {
          id: "blk_abstract",
          type: "section",
          attrs: { title: [{ text: "Abstract" }], numbered: true },
          children: [
            p("blk_p_abs", [
              { text: "We study " },
              { type: "abbr", short: "MT", expansion: "machine translation" },
              { text: " in low-resource settings." },
            ]),
          ],
        },
      ],
    },
    main: {
      role: "body",
      blocks: [
        {
          id: "blk_ch_intro",
          type: "section",
          attrs: { title: [{ text: "Introduction" }], numbered: true, labelKey: "ch:intro" },
          children: [
            p("blk_p_intro", [
              { text: "A " },
              { type: "abbr", short: "CNN", expansion: "Convolutional Neural Network" },
              { text: " encoder (" },
              { type: "ref", target: "fig:enc", display: "full" },
              { text: ") is described in " },
              { type: "ref", target: "ch:method", display: "full" },
              { text: "." },
            ]),
            {
              id: "blk_s_motivation",
              type: "section",
              attrs: { title: [{ text: "Motivation" }], numbered: true },
              children: [p("blk_p_mot", [{ text: "Data is scarce." }])],
            },
          ],
        },
        {
          id: "blk_ch_method",
          type: "section",
          attrs: { title: [{ text: "Method" }], numbered: true, labelKey: "ch:method" },
          children: [
            {
              id: "blk_s_arch",
              type: "section",
              attrs: { title: [{ text: "Architecture" }], numbered: true, labelKey: "sec:arch" },
              children: [
                {
                  id: "blk_fig_enc",
                  type: "figure",
                  attrs: {
                    assetId: "ast_enc",
                    title: [{ text: "Encoder stack" }],
                    alt: "Six stacked encoder layers",
                    numbered: true,
                    labelKey: "fig:enc",
                  },
                },
                {
                  id: "blk_tbl_res",
                  type: "table",
                  attrs: {
                    title: [{ text: "Results" }],
                    numbered: true,
                    labelKey: "tbl:res",
                    header: "none",
                    columns: 1,
                  },
                  children: [
                    {
                      id: "blk_tr",
                      type: "tableRow",
                      attrs: {},
                      children: [
                        {
                          id: "blk_tc",
                          type: "tableCell",
                          attrs: {},
                          children: [p("blk_p_cell", [{ text: "BLEU 31.2" }])],
                        },
                      ],
                    },
                  ],
                },
                {
                  id: "blk_fig_nocap",
                  type: "figure",
                  attrs: { assetId: "ast_raw", title: [], alt: "", numbered: true },
                },
              ],
            },
            p("blk_p_method", [
              { text: "Unlike a " },
              { type: "abbr", short: "CNN", expansion: "Cable News Network" },
              { text: ", an " },
              { type: "abbr", short: "RNN" },
              { text: " is recurrent; see " },
              { type: "ref", target: "tbl:res", display: "full" },
              { text: "." },
            ]),
          ],
        },
        {
          id: "blk_interlude",
          type: "section",
          attrs: { title: [{ text: "Interlude" }], numbered: false },
          children: [p("blk_p_interlude", [{ text: "A short aside." }])],
        },
      ],
    },
    end: {
      role: "back",
      blocks: [
        {
          id: "blk_ack",
          type: "section",
          attrs: { title: [{ text: "Acknowledgements" }], numbered: false },
          children: [p("blk_p_ack", [{ text: "Thanks to my supervisor." }])],
        },
      ],
    },
  },
};

export const THESIS_FIELDS = {
  title: [{ text: "Attention in Low-Resource " }, { text: "MT", marks: [{ t: "italic" }] }],
  author: "A. G. Pattanshetty",
  supervisor: "Dr. R. Mehta",
  institution: "University of Edinburgh",
  submittedOn: "2026-04-02",
};
