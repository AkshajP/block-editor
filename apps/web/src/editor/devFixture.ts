import type { ContentDoc } from "@block-editor/doc-model";

/** Sample content for the dev editor harness (REPORT_V1's regions). */
export const DEV_CONTENT: ContentDoc = {
  schemaVersion: 1,
  regions: {
    prelims: {
      role: "front",
      blocks: [
        {
          id: "blk_ack",
          type: "section",
          attrs: { title: [{ text: "Acknowledgements" }], numbered: false },
          children: [{ id: "blk_ack_p", type: "paragraph", attrs: {}, text: [{ text: "We thank the platform team." }] }],
        },
      ],
    },
    main: {
      role: "body",
      blocks: [
        {
          id: "blk_intro",
          type: "section",
          attrs: { title: [{ text: "Introduction" }], numbered: true },
          children: [
            {
              id: "blk_intro_p",
              type: "paragraph",
              attrs: {},
              text: [
                { text: "This document presents a " },
                { text: "collaborative", marks: [{ t: "italic" }] },
                { text: " editor with live PDF preview. The design is in " },
                { type: "ref", target: "sec:design", display: "full" },
                { text: ", built on an " },
                { type: "abbr", short: "API", expansion: "Application Programming Interface" },
                { text: "." },
              ],
            },
          ],
        },
        {
          id: "blk_design",
          type: "section",
          attrs: { title: [{ text: "System Design" }], numbered: true, labelKey: "sec:design" },
          children: [
            {
              id: "blk_arch",
              type: "section",
              attrs: { title: [{ text: "Architecture" }], numbered: true },
              children: [
                { id: "blk_arch_p", type: "paragraph", attrs: {}, text: [{ text: "The platform follows a modular, real-time architecture." }] },
                { id: "blk_fig", type: "figure", attrs: { assetId: "ast_pending", title: [], alt: "", numbered: true } },
              ],
            },
            {
              id: "blk_components",
              type: "section",
              attrs: { title: [{ text: "Key Components" }], numbered: true },
              children: [
                {
                  id: "blk_list",
                  type: "list",
                  attrs: { ordered: false },
                  children: [
                    { id: "blk_li_0", type: "listItem", attrs: {}, children: [{ id: "blk_li_0p", type: "paragraph", attrs: {}, text: [{ text: "Real-time editor", marks: [{ t: "bold" }] }, { text: ": the block editor." }] }] },
                    { id: "blk_li_1", type: "listItem", attrs: {}, children: [{ id: "blk_li_1p", type: "paragraph", attrs: {}, text: [{ text: "Renderer", marks: [{ t: "bold" }] }, { text: ": content to PDF." }] }] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    end: { role: "back", blocks: [] },
  },
};

export const DEV_FIELDS = {
  title: [{ text: "System Design Report" }],
  authors: "Team Platform",
  institution: "Institute of Things",
  reportDate: "2026-12-19",
};
