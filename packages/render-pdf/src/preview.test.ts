import { existsSync } from "node:fs";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { resolve, type PageMap } from "@block-editor/resolver";
import { CORE_BASE, flattenTemplate, REPORT_V1 } from "@block-editor/template";
import { readFontFile } from "@block-editor/fonts/node";
import { pagedPolyfillSource } from "./polyfill";
import { renderToPdf } from "./renderToPdf";
import { LONG_REPORT, REPORT_FIELDS } from "./__fixtures__/report";

// See renderToPdf.test.ts: runs only with PUPPETEER_EXECUTABLE_PATH set.
const browserPath = process.env.PUPPETEER_EXECUTABLE_PATH;
const hasBrowser = !!browserPath && existsSync(browserPath);

/** The live preview's code (render-dom/paged's iframe host), bundled for the
 * browser exactly as the web app uses it. */
async function previewBundle(): Promise<string> {
  const out = await build({
    stdin: {
      contents: `
        import { createIframeLayout, paginate } from "@block-editor/render-dom/paged";
        window.runPreview = async (result) => {
          const host = createIframeLayout(document.querySelector("iframe"), {
            polyfillSrc: "/paged.polyfill.js",
            fontUrl: (file) => "/fonts/" + file,
          });
          const { map } = await paginate(result, host.layout);
          host.applyPageLabels(map.pages);
          return map;
        };`,
      resolveDir: __dirname,
      loader: "ts",
    },
    bundle: true,
    platform: "browser",
    format: "iife",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    // doc-model's content hashing imports Node's crypto; nothing here
    // hashes, so stand it in (Next shims it the same way for the web app).
    plugins: [
      {
        name: "no-node-crypto",
        setup(b) {
          b.onResolve({ filter: /^crypto$/ }, () => ({ path: "crypto", namespace: "stub" }));
          b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const createHash = undefined;" }));
        },
      },
    ],
    write: false,
    logLevel: "silent",
  });
  return out.outputFiles[0].text;
}

describe.skipIf(!hasBrowser)("live preview (Chromium)", () => {
  const spec = flattenTemplate(REPORT_V1, (id, v) => (id === "core-base" && v === 1 ? CORE_BASE : null));
  const pass1 = resolve(LONG_REPORT, REPORT_FIELDS, spec);

  it("paginates in an iframe exactly as the PDF does", async () => {
    const [bundle, polyfill, pdf] = await Promise.all([previewBundle(), pagedPolyfillSource(), renderToPdf(pass1)]);

    const { default: puppeteer } = await import("puppeteer");
    const browser = await puppeteer.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.setRequestInterception(true);
      page.on("request", async (req) => {
        const path = new URL(req.url()).pathname;
        if (path.startsWith("/fonts/")) {
          return void req.respond({ status: 200, contentType: "font/woff2", body: await readFontFile(path.slice(7)) });
        }
        const body =
          path === "/paged.polyfill.js" ? polyfill : path === "/preview.js" ? bundle : `<!DOCTYPE html><iframe></iframe><script src="/preview.js"></script>`;
        void req.respond({ status: 200, contentType: path.endsWith(".js") ? "text/javascript" : "text/html", body });
      });
      await page.goto("http://preview.test/");
      const map = (await page.evaluate(`window.runPreview(${JSON.stringify(pass1)})`)) as PageMap;

      expect(map).toEqual(pdf.map);
      // The template's font loaded before layout; nothing fell back.
      const fonts = await page.evaluate(`(() => {
        const doc = document.querySelector("iframe").contentDocument;
        const loaded = [...doc.fonts].filter((f) => f.status === "loaded").map((f) => f.family + " " + f.weight + " " + f.style);
        return { loaded, body: getComputedStyle(doc.querySelector("[data-block-id=blk_intro_0]")).fontFamily };
      })()`);
      expect(fonts).toMatchObject({ body: '"Source Serif 4", serif' });
      expect((fonts as { loaded: string[] }).loaded).toEqual(
        expect.arrayContaining(["Source Serif 4 400 normal", "Source Serif 4 700 normal", "Source Serif 4 400 italic"])
      );
      // Footers carry each page's number: none on the cover, on the right in
      // the prelims and main pages, centred on the end pages.
      const footers = (await page.evaluate(`
        [...document.querySelector("iframe").contentDocument.querySelectorAll(".pagedjs_page")].map((p) => {
          const band = p.querySelector('[data-band="footer"]');
          return band && [...band.querySelectorAll("[data-slot]")].map((s) => s.textContent).join("|");
        })
      `)) as (string | null)[];
      expect(footers[0]).toBeNull();
      expect(footers[1]).toBe("Institute of Things||i");
      expect(footers[map.pages.indexOf("1")]).toBe("Institute of Things||1");
      expect(footers[footers.length - 1]).toBe(`|${map.pages[map.pages.length - 1]}|`);
    } finally {
      await browser.close();
    }
  });

  it("repeats a long table's header row and column widths on every page", async () => {
    const cells = (id: string, texts: string[]) => ({
      id,
      type: "tableRow",
      attrs: {},
      children: texts.map((t, i) => ({ id: `${id}_${i}`, type: "tableCell", attrs: {}, children: [{ id: `${id}_${i}_p`, type: "paragraph", attrs: {}, text: [{ text: t }] }] })),
    });
    const rows = [cells("blk_h", ["Item", "Value"]), ...Array.from({ length: 90 }, (_, i) => cells(`blk_r${i}`, [`Row ${i + 1}`, String(i)]))];
    const long = {
      ...LONG_REPORT,
      regions: {
        ...LONG_REPORT.regions,
        end: {
          blocks: [
            {
              id: "blk_long",
              type: "table",
              attrs: { title: [{ text: "Long" }], numbered: true, header: "firstRow", columns: 2, cols: [{ width: 3 }, { width: 1 }] },
              children: rows,
            },
          ],
        },
      },
    } as typeof LONG_REPORT;
    const [bundle, polyfill] = await Promise.all([previewBundle(), pagedPolyfillSource()]);
    const { default: puppeteer } = await import("puppeteer");
    const browser = await puppeteer.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.setRequestInterception(true);
      page.on("request", async (req) => {
        const path = new URL(req.url()).pathname;
        if (path.startsWith("/fonts/")) {
          return void req.respond({ status: 200, contentType: "font/woff2", body: await readFontFile(path.slice(7)) });
        }
        const body =
          path === "/paged.polyfill.js" ? polyfill : path === "/preview.js" ? bundle : `<!DOCTYPE html><iframe></iframe><script src="/preview.js"></script>`;
        void req.respond({ status: 200, contentType: path.endsWith(".js") ? "text/javascript" : "text/html", body });
      });
      await page.goto("http://preview.test/");
      await page.evaluate(`window.runPreview(${JSON.stringify(resolve(long, REPORT_FIELDS, spec))})`);
      const fragments = (await page.evaluate(`
        [...document.querySelector("iframe").contentDocument.querySelectorAll(".pagedjs_page table[data-block-id=blk_long]")].map((t) => ({
          head: [...t.querySelectorAll(":scope > thead th")].map((c) => c.textContent).join("|"),
          cols: [...t.querySelectorAll(":scope > colgroup col")].map((c) => c.style.width).join("|"),
          rows: t.querySelectorAll(":scope > tbody > tr").length,
        }))
      `)) as { head: string; cols: string; rows: number }[];
      expect(fragments.length).toBeGreaterThan(1);
      for (const f of fragments) expect(f).toMatchObject({ head: "Item|Value", cols: "75%|25%" });
      expect(fragments.reduce((n, f) => n + f.rows, 0)).toBe(90);
    } finally {
      await browser.close();
    }
  });
});
