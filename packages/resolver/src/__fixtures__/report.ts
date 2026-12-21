import type { ContentDoc } from "@block-editor/doc-model";

/** "System Design Report" from docs/MVP-example-look.png, extended with a
 * figure, a table, cross-references, and an unnumbered back-matter section. */
export const REPORT_CONTENT: ContentDoc = {
  schemaVersion: 1,
  regions: {
    front: {
      blocks: [
        { id: "blk_f_title", type: "field", attrs: { fieldKey: "title" } },
        { id: "blk_f_author", type: "field", attrs: { fieldKey: "author" } },
        {
          id: "blk_abstract",
          type: "section",
          attrs: { title: [{ text: "Abstract" }], numbered: true },
          children: [
            {
              id: "blk_p_abs",
              type: "paragraph",
              attrs: { role: "abstract" },
              text: [{ text: "A collaborative editor with live PDF preview." }],
            },
          ],
        },
      ],
    },
    body: {
      blocks: [
        {
          id: "blk_intro",
          type: "section",
          attrs: { title: [{ text: "Introduction" }], numbered: true, labelKey: "sec:intro" },
          children: [
            {
              id: "blk_p_intro",
              type: "paragraph",
              attrs: {},
              text: [
                { text: "This document presents the design. The architecture is in " },
                { type: "ref", target: "sec:arch", display: "full" },
                { text: " and shown in " },
                { type: "ref", target: "fig:arch", display: "full" },
                { text: "." },
              ],
            },
          ],
        },
        {
          id: "blk_design",
          type: "section",
          attrs: { title: [{ text: "System Design" }], numbered: true },
          children: [
            {
              id: "blk_arch",
              type: "section",
              attrs: { title: [{ text: "Architecture" }], numbered: true, labelKey: "sec:arch" },
              children: [
                {
                  id: "blk_p_arch",
                  type: "paragraph",
                  attrs: {},
                  text: [
                    { text: "The platform follows a " },
                    { text: "modular, real-time architecture", marks: [{ t: "bold" }] },
                    { text: "." },
                  ],
                },
                {
                  id: "blk_fig_arch",
                  type: "figure",
                  attrs: {
                    assetId: "ast_arch",
                    title: [{ text: "High-level " }, { text: "architecture", marks: [{ t: "italic" }] }],
                    alt: "Clients, collaboration service, renderer, storage",
                    numbered: true,
                    labelKey: "fig:arch",
                  },
                },
              ],
            },
            {
              id: "blk_components",
              type: "section",
              attrs: { title: [{ text: "Key Components" }], numbered: true },
              children: [
                {
                  id: "blk_tbl_comp",
                  type: "table",
                  attrs: {
                    title: [{ text: "Components" }],
                    numbered: true,
                    labelKey: "tbl:comp",
                    header: "firstRow",
                    columns: 2,
                  },
                  children: [],
                },
                {
                  id: "blk_fig_unnumbered",
                  type: "figure",
                  attrs: {
                    assetId: "ast_logo",
                    title: [{ text: "Logo" }],
                    alt: "Logo",
                    numbered: false,
                  },
                },
                {
                  id: "blk_fig_second",
                  type: "figure",
                  attrs: {
                    assetId: "ast_flow",
                    title: [{ text: "Data flow" }],
                    alt: "Data flow",
                    numbered: true,
                  },
                },
              ],
            },
          ],
        },
      ],
    },
    back: {
      blocks: [
        {
          id: "blk_ack",
          type: "section",
          attrs: { title: [{ text: "Acknowledgements" }], numbered: false },
          children: [
            {
              id: "blk_p_ack",
              type: "paragraph",
              attrs: {},
              text: [{ text: "See " }, { type: "ref", target: "tbl:comp", display: "numberOnly" }],
            },
          ],
        },
      ],
    },
  },
};
