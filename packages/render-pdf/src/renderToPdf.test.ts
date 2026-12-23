import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { resolve } from "@block-editor/resolver";
import { CORE_BASE, flattenTemplate, REPORT_V1 } from "@block-editor/template";
import { pagedPolyfillSource, PAGEDJS_VERSION } from "./polyfill";
import { renderToPdf } from "./renderToPdf";
import { LONG_REPORT, REPORT_FIELDS } from "./__fixtures__/report";

describe("pagedPolyfillSource", () => {
  it("ships the Paged.js polyfill", async () => {
    expect(PAGEDJS_VERSION).toBe("0.4.3");
    expect(await pagedPolyfillSource()).toContain("PagedConfig");
  });
});

// Launching Chromium is slow, so this runs only where one is configured:
// set PUPPETEER_EXECUTABLE_PATH, e.g. to an installed Chrome.
const browser = process.env.PUPPETEER_EXECUTABLE_PATH;
const hasBrowser = !!browser && existsSync(browser);

describe.skipIf(!hasBrowser)("renderToPdf (Chromium)", () => {
  const spec = flattenTemplate(REPORT_V1, (id, v) => (id === "core-base" && v === 1 ? CORE_BASE : null));

  it("paginates REPORT_V1 per region and fills every page number", async () => {
    const pass1 = resolve(LONG_REPORT, REPORT_FIELDS, spec);
    const { bytes, map, result, engineVersion } = await renderToPdf(pass1);

    expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe("%PDF-");
    // The template's font is embedded (subset names look like "ABCDEF+SourceSerif4-…").
    const fontNames = [...Buffer.from(bytes).toString("latin1").matchAll(/\/BaseFont\s*\/([A-Z]{6}\+)?([\w-]+)/g)].map((m) => m[2]);
    expect(fontNames.length).toBeGreaterThan(0);
    expect(fontNames.every((n) => n.startsWith("SourceSerif4"))).toBe(true);
    expect(engineVersion).toMatch(/^pagedjs\/0\.4\.3 fonts\/source-serif-4@[\d.]+,source-sans-3@[\d.]+,source-code-pro@[\d.]+ /);

    // cover: no number; prelims: i, ii, …; main: 1, 2, …; end: continues.
    const regions = result.regions.map((r) => r.id);
    expect(regions).toEqual(["cover", "prelims", "main", "end"]);
    const firstMain = map.pages.indexOf("1");
    expect(map.pages[0]).toBeNull();
    expect(map.pages.slice(1, firstMain)).toEqual(["i", "ii", "iii", "iv", "v"].slice(0, firstMain - 1));
    expect(map.blocks.blk_intro).toBe("1");
    const lastMain = map.pages[map.pages.indexOf(map.blocks.blk_appendix) - 1];
    expect(Number(map.blocks.blk_appendix)).toBe(Number(lastMain) + 1);

    // Contents entries and page refs show the pages the blocks landed on.
    const toc = result.generated.find((g) => g.id === "gen_toc")!;
    expect(toc.entries.length).toBeGreaterThan(3);
    for (const entry of toc.entries) expect(entry.pages).toEqual([map.blocks[entry.targetId]]);
    const see = result.regions[2].blocks[0].children![0].text![1];
    expect(see.resolvedLabel).toBe(map.blocks.blk_design);
    expect(result.diagnostics.map((d) => d.code)).not.toContain("PAGE_MAP_UNSTABLE");
    expect(result.diagnostics.map((d) => d.code)).not.toContain("PAGE_REF_PENDING");
  });

  it("embeds figure images and stamps watermarks (text over a logo)", async () => {
    const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64"));
    const marked = {
      ...spec,
      styles: { ...spec.styles, mark: { inherit: "base", size: 60, color: "#cc0000" } },
      watermark: { items: [{ image: { assetId: "ast_logo", width: 30 }, opacity: 0.2 }, { text: "DRAFT", style: "mark", rotate: -45, opacity: 0.2 }] },
      regions: spec.regions.map((r) => (r.id === "cover" ? { ...r, watermark: null } : r)),
    };
    const content = {
      ...LONG_REPORT,
      regions: { ...LONG_REPORT.regions, end: { blocks: [{ id: "blk_img", type: "figure", attrs: { assetId: "ast_fig", title: [{ text: "Dot" }], alt: "", numbered: true } }] } },
    } as typeof LONG_REPORT;
    const loaded: string[] = [];
    const { bytes } = await renderToPdf(resolve(content, REPORT_FIELDS, marked), {
      loadAsset: async (id) => (loaded.push(id), { mime: "image/png", bytes: png }),
    });
    const pdf = Buffer.from(bytes).toString("latin1");
    expect(loaded.sort()).toEqual(["ast_fig", "ast_logo"]);
    expect(pdf).toMatch(/\/Subtype\s*\/Image/);
    // The watermark's opacity becomes a graphics state.
    expect(pdf).toMatch(/\/ca 0?\.2\b/);
  });
});
