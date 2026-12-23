import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { Block, ContentDoc } from "@block-editor/doc-model";
import { resolve, type ResolveResult, type ResolvedBlock, type ResolvedRegion } from "@block-editor/resolver";
import { CORE_BASE, flattenTemplate, REPORT_V1, THESIS_V1 } from "@block-editor/template";
import { DocumentView } from "./DocumentView";

function block(partial: Partial<ResolvedBlock> & Pick<ResolvedBlock, "id" | "type">): ResolvedBlock {
  return { attrs: {}, region: "body", depth: 0, counters: {}, ...partial };
}

function region(id: string, blocks: ResolvedBlock[], extra: Partial<ResolvedRegion> = {}): ResolvedRegion {
  return { id, label: id, kind: "content", blocks, pageNumbering: null, breakBefore: "page", ...extra };
}

function buildFixture(): ResolveResult {
  return {
    resolverVersion: "test",
    page: { size: "A4", margins: { top: 72, bottom: 72, inner: 72, outer: 72 }, facing: false },
    fields: {},
    diagnostics: [],
    pageRefsPending: [],
    regions: [
      region("front", [
        block({
          id: "title-1",
          type: "paragraph",
          style: { bold: true, size: 24 },
          text: [{ text: "Collaborative Editor Spec" }],
        }),
      ]),
      region("body", [
        block({
          id: "section-1",
          type: "section",
          depth: 1,
          label: { placement: "before", runs: [{ text: "1  " }], text: "1  ", includesTitle: false },
          style: { size: 22 },
          text: [{ text: "Introduction" }],
          children: [
            block({
              id: "para-1",
              type: "paragraph",
              depth: 1,
              text: [
                { text: "Hello " },
                { text: "world", marks: [{ t: "bold" }] },
                { text: " " },
                { type: "abbr", short: "CNN", expansion: "Convolutional Neural Network" },
              ],
            }),
            block({
              id: "list-1",
              type: "list",
              depth: 1,
              attrs: { ordered: true },
              children: [block({ id: "item-1", type: "listItem", text: [{ text: "First item" }] })],
            }),
            block({ id: "gen-ref-1", type: "generated", attrs: { generatedId: "toc" } }),
          ],
        }),
      ]),
      region("back", [block({ id: "footer-1", type: "paragraph", text: [{ text: "End of document" }] })]),
    ],
    generated: [
      {
        id: "toc",
        macro: "toc",
        title: "Contents",
        place: { region: "front", order: 0 },
        entries: [
          {
            depth: 1,
            targetId: "section-1",
            runs: [{ text: "1  Introduction" }],
            leader: "dots",
            showPage: true,
            pageKeys: ["section-1"],
            pages: null,
          },
        ],
      },
    ],
  };
}

describe("DocumentView", () => {
  it("renders front, body, and back blocks", () => {
    render(<DocumentView doc={buildFixture()} />);

    expect(screen.getByText("Collaborative Editor Spec")).toBeTruthy();
    expect(screen.getByText("Introduction")).toBeTruthy();
    expect(screen.getByText("First item")).toBeTruthy();
    expect(screen.getByText("End of document")).toBeTruthy();
  });

  it("renders a section as a heading at its depth, label before the title", () => {
    const { container } = render(<DocumentView doc={buildFixture()} />);

    const heading = container.querySelector('[data-block-id="section-1"] > h1');
    expect(heading?.textContent).toBe("1  Introduction");
    // the heading style stays on the heading, not on the section's body
    expect((heading as HTMLElement).style.fontSize).toBe("22pt");
    expect(container.querySelector<HTMLElement>('[data-block-id="section-1"]')?.style.fontSize).toBe("");
  });

  it("applies resolved inline marks", () => {
    render(<DocumentView doc={buildFixture()} />);

    expect(screen.getByText("world").tagName).toBe("STRONG");
  });

  it("renders abbreviations with their expansion as a tooltip", () => {
    render(<DocumentView doc={buildFixture()} />);

    const abbr = screen.getByText("CNN");
    expect(abbr.tagName).toBe("ABBR");
    expect(abbr.getAttribute("title")).toBe("Convolutional Neural Network");
  });

  it("renders a generated page where its block sits, entries linking to targets", () => {
    const { container } = render(<DocumentView doc={buildFixture()} />);

    const page = container.querySelector('[data-generated-id="toc"]')!;
    expect(page.querySelector("h1")?.textContent).toBe("Contents");
    const entry = page.querySelector<HTMLElement>("[data-generated-entry]")!;
    expect(entry.querySelector("a")?.getAttribute("href")).toBe("#section-1");
    expect(entry.textContent).toBe("1  Introduction");
    expect(entry.querySelector('[data-leader="dots"]')).toBeTruthy();
    expect(entry.querySelector('[data-page-keys="section-1"]')?.textContent).toBe(""); // filled in pass 2
    expect(container.querySelector("#section-1")).toBeTruthy(); // the link target exists
  });

  it("maps template styles to CSS", () => {
    render(<DocumentView doc={buildFixture()} />);

    const title = screen.getByText("Collaborative Editor Spec").closest("p");
    expect(title?.style.fontWeight).toBe("700");
    expect(title?.style.fontSize).toBe("24pt");
  });
});

describe("DocumentView × resolver × core/base@1", () => {
  const content: ContentDoc = {
    schemaVersion: 1,
    regions: {
      body: {
        blocks: [
          {
            id: "blk_intro",
            type: "section",
            attrs: { title: [{ text: "Introduction" }], numbered: true },
            children: [
              {
                id: "blk_arch",
                type: "section",
                attrs: { title: [{ text: "Architecture" }], numbered: true },
                children: [
                  {
                    id: "blk_p",
                    type: "paragraph",
                    attrs: {},
                    text: [{ text: "As " }, { type: "ref", target: "fig:a", display: "full" }, { text: " shows." }],
                  },
                  {
                    id: "blk_fig",
                    type: "figure",
                    attrs: {
                      assetId: "ast_a",
                      title: [{ text: "The " }, { text: "stack", marks: [{ t: "italic" }] }],
                      alt: "stack",
                      numbered: true,
                      labelKey: "fig:a",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    },
  };
  const doc = resolve(content, { title: [{ text: "T" }] }, CORE_BASE);

  it("renders numbered headings, captions, and refs end to end", () => {
    const { container } = render(<DocumentView doc={doc} assetUrl={(id) => `/api/assets/${id}`} />);

    expect(container.querySelector('[data-block-id="blk_intro"] > h1')?.textContent).toBe("1  Introduction");
    expect(container.querySelector('[data-block-id="blk_arch"] > h2')?.textContent).toBe("1.1  Architecture");
    expect(container.querySelector('[data-inline-type="ref"]')?.textContent).toBe("Figure 1");

    const caption = container.querySelector('[data-block-id="blk_fig"] figcaption');
    // label includes the title → rendered once
    expect(caption?.textContent).toBe("Figure 1: The stack");
    expect(caption?.querySelector("em")?.textContent).toBe("stack");
    // caption is below the image per core-base
    expect(caption?.previousElementSibling?.tagName).toBe("IMG");
    expect(caption?.previousElementSibling?.getAttribute("src")).toBe("/api/assets/ast_a");
  });
});

describe("DocumentView × thesis template", () => {
  const thesis = flattenTemplate(THESIS_V1, (id, v) => (id === "core-base" && v === 1 ? CORE_BASE : null));
  const content: ContentDoc = {
    schemaVersion: 1,
    regions: {
      main: {
        blocks: [
          {
            id: "blk_ch",
            type: "section",
            attrs: { title: [{ text: "Introduction", marks: [{ t: "bold" }] }], numbered: true, variant: "chapter" },
            children: [{ id: "blk_p", type: "paragraph", attrs: {}, text: [{ text: "Body text." }] }],
          },
        ],
      },
    },
  };
  const doc = resolve(content, {}, thesis);

  it("puts template pagination on the block root and the label above the title", () => {
    const { container } = render(<DocumentView doc={doc} />);
    const chapter = container.querySelector<HTMLElement>('[data-block-id="blk_ch"]')!;

    expect(chapter.dataset.variant).toBe("chapter");
    expect(chapter.style.breakBefore).toBe("right");

    const heading = chapter.querySelector("h1")!;
    expect(heading.style.textAlign).toBe("center");
    const label = heading.querySelector<HTMLElement>('[data-block-label="above"]')!;
    expect(label.textContent).toBe("Chapter 1");
    expect(label.querySelector<HTMLElement>("span")!.style.fontStyle).toBe("italic");
    // the author's bold mark was stripped by the template
    expect(heading.querySelector("strong")).toBeNull();
    expect(heading.textContent).toBe("Chapter 1Introduction");
  });
});

describe("DocumentView × thesis generated pages", () => {
  const thesis = flattenTemplate(THESIS_V1, (id, v) => (id === "core-base" && v === 1 ? CORE_BASE : null));
  const chapter = (id: string, title: string): Block =>
    ({
      id,
      type: "section",
      attrs: { title: [{ text: title }], numbered: true, variant: "chapter" },
      children: [],
    }) as never;
  const doc = resolve(
    { schemaVersion: 1, regions: { main: { blocks: [chapter("blk_a", "Introduction"), chapter("blk_b", "Method")] } } },
    {},
    thesis,
  );

  it("renders the template-placed contents page with numbered entries", () => {
    const { container } = render(<DocumentView doc={doc} />);
    const toc = container.querySelector<HTMLElement>('[data-generated-id="gen_toc"]')!;

    expect(toc.style.breakBefore).toBe("right");
    expect(toc.querySelector("h1")?.textContent).toBe("Contents");
    expect([...toc.querySelectorAll("[data-generated-entry] a")].map((a) => a.textContent)).toEqual([
      "1  Introduction",
      "2  Method",
    ]);
    // generated pages come after front matter content, before the body
    const order = [...container.querySelectorAll("[data-block-id]")].map((e) => e.getAttribute("data-block-id"));
    expect(order.indexOf("gen_toc")).toBeLessThan(order.indexOf("blk_a"));
  });
});

describe("DocumentView × report template regions", () => {
  const report = flattenTemplate(REPORT_V1, (id, v) => (id === "core-base" && v === 1 ? CORE_BASE : null));
  const doc = resolve(
    {
      schemaVersion: 1,
      regions: {
        prelims: {
          blocks: [
            {
              id: "blk_ack",
              type: "section",
              attrs: { title: [{ text: "Acknowledgements" }], numbered: true },
              children: [],
            },
          ],
        },
        main: { blocks: [] },
      },
    },
    { title: [{ text: "Bridge Study" }], authors: "K. Girish", institution: "IIT Madras", reportDate: "2026-12-19" },
    report,
  );

  it("renders regions in template order, the cover from template lines", () => {
    const { container } = render(<DocumentView doc={doc} />);
    const regions = [...container.querySelectorAll<HTMLElement>("[data-region]")];

    expect(regions.map((r) => [r.dataset.region, r.dataset.regionKind])).toEqual([
      ["cover", "template"],
      ["prelims", "content"],
      ["main", "content"],
      ["end", "content"],
    ]);
    expect([...regions[0].querySelectorAll("[data-region-line]")].map((l) => l.textContent)).toEqual([
      "Bridge Study",
      "AuthorsK. GirishInstitute nameIIT MadrasDate19 December 2026",
    ]);
    // each line carries its index in the region's lines (the studio picks by it)
    expect([...regions[0].querySelectorAll("[data-region-line]")].map((l) => l.getAttribute("data-region-line"))).toEqual(["0", "1"]);
    // every region after the first starts a new page
    expect(regions.map((r) => r.style.breakBefore)).toEqual(["", "page", "page", "page"]);
  });

  it("frames figures and tables apart from their captions", () => {
    const doc = buildFixture();
    doc.regions[1].blocks.push(
      block({ id: "fig-1", type: "figure", style: { size: 9 }, frameStyle: { border: { width: 1 } }, text: [{ text: "A" }] }),
      block({ id: "tbl-1", type: "table", style: { size: 9 }, frameStyle: { width: 100 }, text: [{ text: "B" }], children: [] })
    );
    const { container } = render(<DocumentView doc={doc} />);
    const fig = container.querySelector<HTMLElement>('[data-block-id="fig-1"]')!;
    expect(fig.style.border).toBe("1pt solid currentcolor");
    expect(fig.style.fontSize).toBe("");
    expect(fig.querySelector("figcaption")!.style.fontSize).toBe("9pt");
    const table = container.querySelector<HTMLElement>('[data-block-id="tbl-1"]')!;
    expect(table.style.width).toBe("100%");
    expect(table.style.fontSize).toBe("");
    expect(table.querySelector("caption")!.style.fontSize).toBe("9pt");
  });

  it("renders table headings and column widths (core-base)", () => {
    const p = (id: string, text: string) => ({ id, type: "paragraph", attrs: {}, text: [{ text }] });
    const row = (id: string, cells: string[]) => ({
      id,
      type: "tableRow",
      attrs: {},
      children: cells.map((t, i) => ({ id: `${id}_${i}`, type: "tableCell", attrs: {}, children: [p(`${id}_${i}_p`, t)] })),
    });
    const content = {
      schemaVersion: 1,
      regions: {
        front: {
          blocks: [
            {
              id: "blk_t",
              type: "table",
              attrs: {
                title: [{ text: "Scores" }],
                numbered: true,
                header: "both",
                columns: 2,
                cols: [{ width: 3 }, { width: 1, numeric: true }],
              },
              children: [row("blk_r0", ["Model", "BLEU"]), row("blk_r1", ["Base", "31.2"]), row("blk_r2", ["Big", "33.0"])],
            },
          ],
        },
      },
    } as unknown as ContentDoc;
    const { container } = render(<DocumentView doc={resolve(content, { title: [{ text: "T" }] }, CORE_BASE)} />);
    const table = container.querySelector<HTMLElement>('[data-block-id="blk_t"]')!;
    expect([...table.querySelectorAll("col")].map((c) => c.style.width)).toEqual(["75%", "25%"]);
    expect([...table.querySelectorAll("thead th")].map((c) => [c.getAttribute("scope"), c.textContent])).toEqual([
      ["col", "Model"],
      ["col", "BLEU"],
    ]);
    const body = [...table.querySelectorAll("tbody tr")].map((r) => [...r.children].map((c) => `${c.tagName}:${c.getAttribute("scope") ?? ""}`));
    expect(body).toEqual([
      ["TH:row", "TD:"],
      ["TH:row", "TD:"],
    ]);
    expect(table.querySelector<HTMLElement>("tbody td")!.style.textAlign).toBe("right");
  });

  it("renders a field table line as label and value rows", () => {
    const doc = buildFixture();
    doc.regions[0].lines = [
      {
        style: { border: { width: 0.5 } },
        fieldTable: {
          labelStyle: { bold: true },
          rows: [{ field: "authors", label: [{ text: "Author" }], value: [{ text: "Team Platform" }] }],
        },
      },
    ];
    const { container } = render(<DocumentView doc={doc} />);
    const row = container.querySelector('[data-field-table] tr[data-field-key="authors"]')!;
    expect(row.querySelector("th")!.textContent).toBe("Author");
    expect((row.querySelector("th") as HTMLElement).style.fontWeight).toBe("700");
    expect(row.querySelector("td")!.textContent).toBe("Team Platform");
  });
});

