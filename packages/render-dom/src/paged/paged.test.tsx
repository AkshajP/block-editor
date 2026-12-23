import { describe, expect, it } from "vitest";
import { resolve, type PageLayout, type ResolveResult } from "@block-editor/resolver";
import { flattenTemplate, CORE_BASE, REPORT_V1 } from "@block-editor/template";
import type { ContentDoc } from "@block-editor/doc-model";
import { paginate, pagedCss, renderPagedHtml, usedAssets, usedFonts } from "./index";
import { styleToCss } from "../styleToCss";

const parent = (id: string, v: number) => (id === "core-base" && v === 1 ? CORE_BASE : null);
const report = flattenTemplate(REPORT_V1, parent);

const CONTENT: ContentDoc = {
  schemaVersion: 1,
  regions: {
    prelims: {
      blocks: [
        {
          id: "blk_ack",
          type: "section",
          attrs: { title: [{ text: "Acknowledgements" }], numbered: false },
          children: [{ id: "blk_p1", type: "paragraph", attrs: {}, text: [{ text: "Thanks." }] }],
        },
      ],
    },
    main: {
      blocks: [
        {
          id: "blk_intro",
          type: "section",
          attrs: { title: [{ text: "Introduction" }], numbered: true },
          children: [{ id: "blk_p2", type: "paragraph", attrs: {}, text: [{ text: "Hello." }] }],
        },
      ],
    },
    end: { blocks: [{ id: "blk_p3", type: "paragraph", attrs: {}, text: [{ text: "The end." }] }] },
  },
};

const FIELDS = { title: [{ text: "System Design Report" }], authors: "Team Platform", institution: "Institute of Things", reportDate: "2026-12-19" };

const pass1 = resolve(CONTENT, FIELDS, report);
const fontUrl = (file: string) => `/vendor/fonts/${file}`;
const html = (r: ResolveResult = pass1) => renderPagedHtml(r, { polyfill: { src: "/vendor/paged.polyfill.js" }, fontUrl });

describe("pagedCss", () => {
  it("sizes and margins pages from the template", () => {
    const css = pagedCss(pass1);
    expect(css).toContain("@page { size: 595.28pt 841.89pt; margin: 72pt 72pt 72pt 72pt; }");
    expect(css).not.toContain("@page :left");
  });

  it("mirrors inner and outer margins on facing pages", () => {
    const css = pagedCss({ ...pass1, page: { size: "Letter", margins: { top: 85, bottom: 85, inner: 99, outer: 64 }, facing: true } });
    expect(css).toContain("@page { size: 612pt 792pt; margin: 85pt 64pt 85pt 99pt; }");
    expect(css).toContain("@page :left { margin-left: 64pt; margin-right: 99pt; }");
    expect(css).toContain("@page :right { margin-left: 99pt; margin-right: 64pt; }");
  });

  it("borders only the regions that have one, inset from the page edge", () => {
    const css = pagedCss(pass1);
    expect(css).toContain(
      '.pagedjs_page[data-page-region="main"]:not(.pagedjs_blank_page) .pagedjs_sheet::after { position: absolute; top: 24pt; right: 24pt; bottom: 24pt; left: 24pt; content: ""; pointer-events: none; border: 0.75pt solid #333333; }'
    );
    expect(css).not.toMatch(/data-page-region="(cover|prelims|end)"/);
  });
});

describe("fonts", () => {
  it("finds the families the document's styles use", () => {
    expect(usedFonts(pass1)).toEqual(["Source Serif 4"]);
  });

  it("declares every face of those families, from the caller's URLs", () => {
    const out = html();
    const faces = out.match(/@font-face \{[^}]*\}/g) ?? [];
    expect(faces).toHaveLength(8);
    expect(faces.every((f) => f.includes('font-family: "Source Serif 4"'))).toBe(true);
    expect(out).toContain('src: url("/vendor/fonts/source-serif-4-latin-700-italic.woff2") format("woff2")');
    expect(out.indexOf("@font-face")).toBeLessThan(out.indexOf("@page"));
  });
});

describe("renderPagedHtml", () => {
  it("is one self-contained document: page CSS, runtime, polyfill, content", () => {
    const out = html();
    expect(out.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(out).toContain("window.PagedConfig");
    expect(out).toContain('<script src="/vendor/paged.polyfill.js"></script>');
    expect(out.indexOf("window.PagedConfig")).toBeLessThan(out.indexOf("paged.polyfill.js"));
    expect(out).toContain("Introduction");
    expect(out).toContain('data-region="cover"');
  });

  it("tags the layout message with the pass token", () => {
    expect(renderPagedHtml(pass1, { polyfill: { src: "/p.js" }, fontUrl, token: "pass-2" })).toContain('window.__pagedToken = "pass-2";');
  });

  it("inlines the polyfill safely", () => {
    const out = renderPagedHtml(pass1, { polyfill: { inline: 'var s = "</script>";' }, fontUrl });
    expect(out).toContain('var s = "<\\/script>";');
  });

  it("emits each region's running bands with page-number placeholders", () => {
    const out = html();
    const bands = out.match(/<template data-band="[a-z]+" data-region="[a-z]+">/g);
    expect(bands).toEqual([
      '<template data-band="footer" data-region="prelims">',
      '<template data-band="footer" data-region="main">',
      '<template data-band="footer" data-region="end">',
    ]);
    const prelims = out.slice(out.indexOf('data-region="prelims">'), out.indexOf("</template>"));
    expect(prelims).toContain("Institute of Things");
    expect(prelims).toContain("font-style:italic");
    expect(prelims).toMatch(/<div data-slot="right"><span[^>]*data-page-number=""><\/span><\/div>/);
  });

  it("starts every region on a new page", () => {
    const out = html();
    for (const id of ["prelims", "main", "end"]) {
      expect(out).toMatch(new RegExp(`data-region="${id}"[^>]*style="break-before:page"`));
    }
    expect(out).not.toMatch(/data-region="cover"[^>]*style=/);
  });

  it("puts no visual CSS on elements beyond the template's styles and layout mechanics", () => {
    // Every inline declaration must be one styleToCss can produce from the
    // resolved styles, or a documented layout mechanic.
    const MECHANICS = new Set([
      "break-before:page",
      "break-before:right",
      "display:flex",
      "align-items:baseline",
      "flex:1 1 auto",
      "border-bottom:1px dotted currentColor",
      "margin:0 0.4em",
      "color:inherit",
      "text-decoration:none",
      "display:block",
      "caption-side:bottom",
    ]);
    const fromTemplate = new Set<string>();
    const collect = (style: unknown) => {
      const css = styleToCss(style as never) ?? {};
      for (const [k, v] of Object.entries(css)) {
        fromTemplate.add(`${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${v}`);
      }
    };
    const walk = (value: unknown) => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === "object") {
        for (const [k, v] of Object.entries(value)) {
          if (/^(style|frameStyle|labelStyle|valueStyle)$/.test(k)) collect(v);
          // Author-set column widths (relative, normalised by the resolver).
          if (k === "colWidths" && Array.isArray(v)) v.forEach((w) => fromTemplate.add(`width:${w}%`));
          walk(v);
        }
      }
    };
    walk(pass1);

    const declarations = [...html().matchAll(/style="([^"]*)"/g)].flatMap((m) =>
      m[1].replace(/&quot;/g, '"').split(";").filter(Boolean)
    );
    const stray = declarations.filter((d) => !MECHANICS.has(d) && !fromTemplate.has(d));
    expect(stray).toEqual([]);
  });
});

describe("paginate", () => {
  const layoutOf = (tocPages: number): PageLayout => {
    // cover, prelims (ack + toc, `tocPages` long), main, end
    const pages = [{ region: "cover" }, { region: "prelims" }];
    for (let i = 0; i < tocPages; i++) pages.push({ region: "prelims" });
    const main = pages.length;
    pages.push({ region: "main" }, { region: "end" });
    return { pages, blocks: { blk_ack: 1, blk_intro: main, blk_p3: main + 1 } };
  };

  it("fills the contents page from the layout and stops when stable", async () => {
    const seen: ResolveResult[] = [];
    const out = await paginate(pass1, async (r) => {
      seen.push(r);
      return layoutOf(1);
    });
    expect(out.passes).toBe(2);
    expect(seen[0].generated[0].entries[0].pages).toBeNull();
    expect(out.result.generated[0].entries.map((e) => e.pages)).toEqual([["1"]]);
    expect(out.map.pages).toEqual([null, "i", "ii", "1", "2"]);
    expect(out.result.diagnostics.map((d) => d.code)).not.toContain("PAGE_MAP_UNSTABLE");
  });

  it("gives up after three passes with a warning", async () => {
    let n = 0;
    const out = await paginate(pass1, async () => layoutOf(++n));
    expect(out.passes).toBe(3);
    expect(out.result.diagnostics.map((d) => d.code)).toContain("PAGE_MAP_UNSTABLE");
  });

  it("needs one pass when nothing waits on pages", async () => {
    const plain = resolve(CONTENT, FIELDS, flattenTemplate({ ...REPORT_V1, generated: [] }, parent));
    const out = await paginate(plain, async () => layoutOf(0));
    expect(out.passes).toBe(1);
  });
});

describe("images and watermarks", () => {
  const withFigure: ContentDoc = {
    schemaVersion: 1,
    regions: {
      ...CONTENT.regions,
      end: {
        blocks: [
          { id: "blk_fig", type: "figure", attrs: { assetId: "ast_chart", title: [{ text: "Chart" }], alt: "A chart", numbered: true } },
          { id: "blk_fig2", type: "figure", attrs: { assetId: "ast_pending", title: [], alt: "", numbered: true } },
        ],
      },
    },
  } as ContentDoc;
  const marked = {
    ...report,
    styles: { ...report.styles, mark: { inherit: "base", size: 60, color: "#cc0000" } },
    watermark: { items: [{ text: "DRAFT", style: "mark", rotate: -45 }] },
    regions: report.regions.map((r) =>
      r.id === "cover"
        ? { ...r, watermark: null }
        : r.id === "end"
          ? { ...r, watermark: { items: [{ image: { assetId: "ast_logo", width: 40 }, opacity: 0.2 }, { text: "CONFIDENTIAL", style: "mark", position: "bottom-right" as const, offset: { x: -6, y: 4 }, layer: "front" as const }] } }
          : r
    ),
  };
  const result = resolve(withFigure, FIELDS, marked);
  const assetUrl = (id: string) => (id === "ast_pending" ? undefined : `/api/assets/${id}`);
  const out = renderPagedHtml(result, { polyfill: { src: "/p.js" }, fontUrl, assetUrl });

  it("lists the assets a document shows", () => {
    expect(usedAssets(result)).toEqual(["ast_chart", "ast_logo"]);
  });

  it("puts template image lines in the flow, aligned by the line's style", () => {
    const withCrest = {
      ...marked,
      regions: marked.regions.map((r) => (r.id === "cover" ? { ...r, lines: [{ style: "coverTitle", image: { assetId: "ast_crest", width: 20 } }, { image: { assetId: "ast_pending" } }, ...(r.lines ?? [])] } : r)),
    };
    const html = renderPagedHtml(resolve(withFigure, FIELDS, withCrest), { polyfill: { src: "/p.js" }, fontUrl, assetUrl });
    expect(html).toMatch(/<div data-region-line="0" style="[^"]*text-align:center[^"]*"><img data-line-image="" src="\/api\/assets\/ast_crest" alt="" style="width:20%"\/><\/div>/);
    expect(html).toContain('<div data-region-line="1"><span data-line-image="" data-asset-missing="ast_pending" style="width:30%"></span></div>');
    expect(usedAssets(resolve(withFigure, FIELDS, withCrest))).toContain("ast_crest");
  });

  it("renders figure images from the asset URL, and a placeholder before upload", () => {
    expect(out).toContain('<img src="/api/assets/ast_chart" alt="A chart"/>');
    expect(out).toContain('data-asset-missing="ast_pending"');
  });

  it("stamps a watermark template per region that has one, items in paint order", () => {
    expect(out).not.toContain('data-watermark-for="cover"');
    expect(out).toMatch(
      /<template data-watermark-for="main"><div data-watermark="behind"><div data-watermark-item="" style="left:50%;top:50%;transform:translate\(-50%, -50%\) rotate\(-45deg\);opacity:0.15"><div style="[^"]*font-size:60pt[^"]*color:#cc0000[^"]*">DRAFT<\/div><\/div><\/div><\/template>/
    );
    // An image behind the text, and text in front, nudged from the bottom-right corner.
    expect(out).toContain('<template data-watermark-for="end"><div data-watermark="behind"><div data-watermark-item="" style="left:50%;top:50%;transform:translate(-50%, -50%);opacity:0.2"><img src="/api/assets/ast_logo" alt="" style="width:238.11pt"/>');
    expect(out).toContain('<div data-watermark="front"><div data-watermark-item="" style="left:100%;top:100%;transform:translate(calc(-100% + -6pt), calc(-100% + 4pt));opacity:0.15">');
    const css = pagedCss(result);
    expect(css).toContain('.pagedjs_page[data-page-region="prelims"]:not(.pagedjs_blank_page) .pagedjs_sheet { position: relative; z-index: 0; }');
    expect(css).toContain("[data-watermark] { position: absolute; top: 72pt; right: 72pt; bottom: 72pt; left: 72pt; pointer-events: none; }");
  });
});
