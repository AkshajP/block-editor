// Browser checks for the template studio, against its dev harness
// (/dev/templates, the system templates as an editable draft, nothing
// saved). Needs `pnpm dev` running and a Chromium:
//
//   PUPPETEER_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
//     pnpm --filter @block-editor/web e2e:studio     # BASE defaults to http://localhost:3000
//
// SHOTS=<dir> also saves screenshots. Exits non-zero if any check fails or
// the page throws.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import puppeteer from "puppeteer";

const BASE = process.env.BASE ?? "http://localhost:3000";
const SHOTS = process.env.SHOTS;
// A small PNG for upload checks.
const LOGO = join(tmpdir(), "studio-e2e-logo.png");
writeFileSync(LOGO, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64"));
const browser = await puppeteer.launch({ headless: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
let failed = 0;

const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });

async function open(query = "") {
  const page = await browser.newPage();
  await page.setViewport({ width: 1680, height: 1000 });
  page.on("pageerror", (e) => errors.push(`${e.message} ${(e.stack ?? "").split("\n").slice(1, 4).join(" | ")}`));
  await page.goto(`${BASE}/dev/templates${query}`, { waitUntil: "networkidle0", timeout: 120_000 });
  await paginated(page);
  return page;
}
const paginated = (page) => page.waitForFunction(() => Number(document.querySelector("[data-preview-pages]")?.getAttribute("data-preview-pages")) > 0, { timeout: 60_000 });
const previewText = (page) => page.$eval("[data-studio-preview] iframe", (f) => f.contentDocument.body.innerText);
const clickText = (page, selector, text) =>
  page.$$eval(
    selector,
    (els, text) => {
      const el = els.find((e) => e.textContent.trim().startsWith(text));
      el?.click();
      return !!el;
    },
    text
  );
const section = async (page, id) => {
  await page.click(`[data-section=${id}]`);
  await sleep(150);
};
const formMode = async (page) => {
  await page.click("[data-segmented=mode] [data-value=form]");
  await sleep(150);
};
const jsonMode = async (page) => {
  await page.click("[data-segmented=mode] [data-value=json]");
  await page.waitForSelector(".cm-content");
};
const previewFrame = async (page) => (await page.$("[data-studio-preview] iframe")).contentFrame();
const breadcrumb = (page) => page.$eval("[data-breadcrumb]", (e) => e.textContent);
const issueCount = (page) => page.$eval("[data-tab=validation]", (b) => Number(b.textContent.replace(/\D/g, "")));
/** Wait for the debounced re-resolve and re-pagination. */
const settle = async (page) => {
  await sleep(900);
  await paginated(page);
};

try {
  const page = await open("?template=report");
  check("opens the report template as a draft", (await page.$eval("[data-status]", (e) => e.textContent)) === "DRAFT");
  check("report extends core-base", (await page.$eval("header", (h) => h.textContent)).includes("extends Core Base v1"));
  check("no issues on a valid system template", (await issueCount(page)) === 0);
  check("the preview shows the sample content", (await previewText(page)).includes("Introduction"));

  // JSON is the default editor.
  check("opens in the JSON editor", !!(await page.$(".cm-content")));
  check("…with the spec formatted", (await page.$eval(".cm-content", (e) => e.textContent)).includes('"specVersion": 1'));
  await shot(page, "00-json");

  // Click a cover line in the preview: the panel names it and the JSON selects it.
  const frame = await previewFrame(page);
  await frame.click('[data-region="cover"] [data-region-line="0"]');
  await sleep(300);
  check("picking a line names it", (await page.$eval("[data-pick-title]", (e) => e.textContent)) === "Line 1 of Cover");
  check("…lists its style and field", (await page.$$eval("[data-pick-target]", (b) => b.map((x) => x.getAttribute("data-pick-target")))).join() === "/regions/0/lines/0,/styles/coverTitle,/styles/base,/fields/title");
  check("…and selects it in the JSON", (await breadcrumb(page)).startsWith("regions › cover › lines › 0"));
  check("…and outlines it in the preview", await frame.$eval('[data-region="cover"] [data-region-line="0"]', (e) => e.hasAttribute("data-picked")));

  // Type over the selected line: the preview follows.
  await page.keyboard.sendCharacter('{ "style": "coverTitle", "runs": [{ "lit": "E2E COVER" }] }');
  await settle(page);
  check("typing JSON updates the preview", (await previewText(page)).includes("E2E COVER"));
  check("…and leaves no issues", (await issueCount(page)) === 0);
  await shot(page, "00-json-edit");

  // Completion offers the declared styles; hover explains a property.
  await page.click("[data-pick-target='/regions/0/lines/0']");
  await sleep(200);
  const typed = '{ "style": "", "runs": [{ "lit": "E2E COVER" }] }';
  await page.keyboard.sendCharacter(typed);
  for (let i = 0; i < typed.length - typed.indexOf('""') - 1; i++) await page.keyboard.press("ArrowLeft");
  await page.keyboard.down("Control");
  await page.keyboard.press("Space");
  await page.keyboard.up("Control");
  await page.waitForSelector(".cm-tooltip-autocomplete", { timeout: 5000 }).catch(() => null);
  const options = await page.$$eval(".cm-tooltip-autocomplete li", (l) => l.map((x) => x.textContent));
  check("completion offers declared style names", options.some((o) => o.includes("coverTitle")) && options.some((o) => o.includes("chapterBand")), options.slice(0, 5).join(" | "));
  await page.keyboard.press("Escape");
  await shot(page, "00-json-complete");

  // A bad reference is an issue, marked in the JSON; clicking it there jumps back.
  await page.click("[data-pick-target='/regions/0/lines/0']");
  await sleep(200);
  await page.keyboard.sendCharacter('{ "style": "nope", "runs": [{ "lit": "E2E COVER" }] }');
  await sleep(1200);
  check("an undeclared style is an issue", (await issueCount(page)) === 1);
  check("…marked in the JSON", (await page.$$(".cm-lintRange-error")).length > 0);
  await page.click("[data-validate]");
  await page.click("[data-issues-drawer] [data-issue]");
  await sleep(300);
  check("clicking the issue selects its line", (await breadcrumb(page)).startsWith("regions › cover › lines › 0"));
  await page.click("[data-validate]");
  for (let i = 0; i < 4 && (await issueCount(page)) > 0; i++) {
    await page.click("button[aria-label=Undo]");
    await sleep(300);
  }
  check("undo restores the spec", (await issueCount(page)) === 0);

  // A shape the schema rejects: nothing breaks, and the forms wait for the fix.
  await frame.click('[data-region="cover"] [data-region-line="0"]');
  await sleep(300);
  await page.keyboard.sendCharacter('{ "style": "coverTitle" }');
  await sleep(1200);
  check("a shape error is an issue", (await issueCount(page)) >= 1);
  await formMode(page);
  check("…and the forms say to fix it in JSON", !!(await page.$("[data-shape-note]")));
  await jsonMode(page);
  for (let i = 0; i < 4 && (await issueCount(page)) > 0; i++) {
    await page.click("button[aria-label=Undo]");
    await sleep(300);
  }
  check("…undo fixes it", (await issueCount(page)) === 0);

  // An inherited rule: the jump explains it and can override it here.
  await frame.click('[data-block-id="blk_intro_p"]');
  await sleep(400);
  check("an inherited rule is explained", (await page.$eval("[data-jump-note]", (e) => e.textContent)).includes("inherited from Core Base v1"));
  await page.click("[data-override-here]");
  await sleep(500);
  check("override copies it into this version", (await breadcrumb(page)).startsWith("blocks › paragraph") && !(await page.$("[data-jump-note]")));
  await page.click("button[aria-label=Undo]");
  await sleep(300);

  // Picking in form mode opens the form.
  await formMode(page);
  await (await previewFrame(page)).click('[data-region="cover"] [data-region-line="0"]');
  await sleep(300);
  check("picking in form mode opens the region's lines", !!(await page.$("[data-detail=cover]")) && (await page.$eval("[data-detail=cover] [role=tab][aria-selected=true]", (e) => e.textContent)).startsWith("Lines"));
  await section(page, "regions");
  await shot(page, "01-regions");

  // Regions: select main and change the footer's right slot text.
  check("regions are listed", (await page.$$("[data-item-list=Regions] [data-item]")).length === 4);
  await page.click("[data-item=main]");
  await clickText(page, "[role=tab]", "Header & Footer");
  await sleep(100);
  const footerHasPage = await page.$$eval("[data-run=pageNumber]", (r) => r.length);
  check("footer shows a page-number run", footerHasPage > 0);
  await clickText(page, "[role=tab]", "General");
  await page.$eval("[data-detail=main] input:not([aria-label='Region ID'])", (el) => el.focus());
  await page.keyboard.down("Meta");
  await page.keyboard.press("a");
  await page.keyboard.up("Meta");
  await page.keyboard.type("Main matter");
  await sleep(100);
  check("relabelling a region updates its list entry", (await page.$eval("[data-item=main]", (e) => e.textContent)).includes("Main matter"));
  check("a region core-base lacks shows as new", (await page.$eval("[data-detail=main]", (e) => e.textContent)).includes("New"));

  // Styles: change the h1 size and see it inherited → override, and reset.
  await section(page, "styles");
  await page.click("[data-item=h1]");
  const before = await page.$eval("[data-detail=h1]", (e) => e.textContent);
  const sizeInput = await page.$("[data-detail=h1] input[type=number]");
  await sizeInput.click({ clickCount: 3 });
  await page.keyboard.type("30");
  await sleep(100);
  const after = await page.$eval("[data-detail=h1]", (e) => e.textContent);
  check("styles edit inherited entries as overrides", !before.includes("Reset to inherited") && after.includes("Reset to inherited"));
  check("the swatch uses the edited size", (await page.$eval("[data-style-swatch] p", (p) => getComputedStyle(p).fontSize)) === "40px");
  await clickText(page, "[data-detail=h1] button", "Reset to inherited");
  await sleep(100);
  check("reset drops the override", !(await page.$eval("[data-detail=h1]", (e) => e.textContent)).includes("Reset to inherited"));

  // Validation: a style inheriting from a missing style is an issue that
  // points at its section; undo clears it.
  await page.click("[data-item-list=Styles] button");
  await sleep(150);
  const newKey = await page.$eval("[data-detail]", (e) => e.getAttribute("data-detail"));
  check("adding a style selects it", newKey === "style");
  check("a new style inheriting base is valid", (await issueCount(page)) === 0);
  const inherit = await page.$("[data-detail=style] select");
  await inherit.select("");
  await page.evaluate(() => {
    const s = document.querySelector("[data-detail=style] select");
    const o = document.createElement("option");
    o.value = "nope";
    s.appendChild(o);
  });
  await inherit.select("nope");
  await sleep(150);
  check("an undeclared inherit is an issue", (await issueCount(page)) === 1);
  check("the section shows its issue count", (await page.$eval("[data-section=styles]", (e) => e.textContent)).includes("1"));
  await page.click("[data-validate]");
  await sleep(100);
  check("the issues drawer lists it", (await page.$eval("[data-issues-drawer]", (e) => e.textContent)).includes('inherit "nope"'));
  await page.click("button[aria-label=Undo]");
  await page.click("button[aria-label=Undo]");
  await page.click("button[aria-label=Undo]");
  await sleep(150);
  check("undo clears it", (await issueCount(page)) === 0);
  await shot(page, "02-styles");

  // Block rules: change the chapter label's literal, see it in the preview.
  await section(page, "blocks");
  check("block rules are listed", (await page.$$("[data-item-list='Block Rules'] [data-item]")).length > 5);
  await page.click("[data-item=section]");
  const lits = await page.$$("[data-detail=section] [data-run=lit] input");
  check("the section label has literal runs", lits.length > 0);
  await clickText(page, "[data-detail=section] [data-runs-editor] button", "Text");
  await sleep(100);
  const newLit = (await page.$$("[data-detail=section] [data-run=lit] input")).at(-1);
  await newLit.type("§");
  await settle(page);
  check("label edits reach the preview", (await previewText(page)).includes("§"));
  await shot(page, "03-blocks");

  // Page setup: the paper size reaches the preview's pages.
  await section(page, "page");
  const pageWidth = () => page.$eval("[data-studio-preview] iframe", (f) => f.contentDocument.querySelector(".pagedjs_page")?.getBoundingClientRect().width ?? 0);
  const a4 = await pageWidth();
  await page.select("[data-detail=page] select", "Letter");
  const letter = await page
    .waitForFunction(
      (w) => {
        const p = document.querySelector("[data-studio-preview] iframe")?.contentDocument?.querySelector(".pagedjs_page");
        return p && Math.abs(p.getBoundingClientRect().width - w) > 5;
      },
      { timeout: 30_000 },
      a4
    )
    .then(pageWidth)
    .catch(() => a4);
  check("Letter pages are wider than A4", letter > a4, `${a4.toFixed(0)} → ${letter.toFixed(0)}`);
  await shot(page, "04-page");

  // Generated pages, counters, palette, skeleton, settings render.
  for (const id of ["generated", "counters", "fields", "refs", "palette", "skeleton", "settings"]) {
    await section(page, id);
    check(`${id} section renders`, !!(await page.$("main")));
  }
  await section(page, "generated");
  check("the contents page is listed", (await page.$eval("[data-item-list='Generated Pages']", (e) => e.textContent)).includes("Contents"));
  await shot(page, "05-generated");

  // Visual mode: the template as pages with a ribbon; formatting lands on
  // automatically named styles.
  await page.click("[data-segmented=mode] [data-value=visual]");
  await page.waitForSelector("[data-canvas-editor]");
  check("visual mode shows a page per region", (await page.$$("[data-canvas-region]")).length === 4);
  check("author content shows as {{body}} without sample data", (await page.$$("[data-canvas-body]")).length === 3 && !(await page.$("[data-canvas-samples]")));
  check("…and fields as {{key}}", (await page.$eval('[data-canvas-region=cover] [data-canvas-run="field:title"]', (e) => e.textContent)) === "{{title}}");
  check(
    "a generated page that starts a new page gets its own sheet",
    await page.$eval("[data-canvas-region=prelims]", (r) => r.querySelectorAll("[data-canvas-sheet]").length === 2 && !!r.querySelector('[data-canvas-sheet="1"] [data-canvas-generated=gen_toc]') && !!r.querySelector('[data-canvas-sheet="0"] [data-canvas-body]'))
  );
  await page.click("[data-sample-toggle]");
  await sleep(150);
  check("sample data shows style samples and field values", (await page.$$("[data-canvas-samples]")).length === 12 && (await page.$eval('[data-canvas-region=cover] [data-canvas-run="field:title"]', (e) => e.textContent)) !== "{{title}}");
  await page.click('[data-canvas-region=main] [data-canvas-sample="section.1"]');
  await sleep(150);
  check("a sample heading shows the style its rule uses", (await page.$eval("[data-canvas-style]", (e) => e.textContent)) === "chapterBand");
  await page.click('[data-canvas-region=prelims] [data-canvas-sample="section.1"]');
  await page.click("[data-align=center]");
  await sleep(150);
  check("formatting a shared style forks it under an automatic name", (await page.$eval("[data-canvas-style]", (e) => e.textContent)) === "heading1");
  await page.click('[data-canvas-region=cover] [data-canvas-line="1"]');
  await page.click("[data-ribbon-tab=insert]");
  await page.click("[data-insert=field]");
  await page.waitForSelector("[data-new-field]");
  await page.click("[data-new-field]");
  await page.waitForSelector("[data-new-field-label]");
  await page.type("[data-new-field-label]", "Supervisor");
  await page.click("[data-create-field]");
  await sleep(300);
  await page.click("[data-ribbon-tab=home]");
  check("a new field goes on the page with its own style", (await page.$eval("[data-canvas-style]", (e) => e.textContent)) === "coverSupervisor");
  await page.click("[data-ribbon-tab=insert]");
  await page.click("[data-insert=text]");
  const text = await page.$('[data-canvas-region=cover] [data-canvas-line="3"] [data-canvas-text]');
  await text.click({ clickCount: 3 });
  await page.keyboard.type("Visual E2E");
  await settle(page);
  check("text typed on the page reaches the preview", (await previewText(page)).includes("Visual E2E"));
  // An image in the template: a crest under the cover title.
  await page.click('[data-canvas-region=cover] [data-canvas-line="0"]');
  await page.click("[data-ribbon-tab=insert]");
  {
    const [chooser] = await Promise.all([page.waitForFileChooser(), page.click("[data-insert=image]")]);
    await chooser.accept([LOGO]);
  }
  await page.waitForSelector('[data-canvas-region=cover] [data-canvas-line="1"][data-canvas-image-line] img', { timeout: 10_000 });
  check("Insert › Image puts a logo in the cover's flow", true);
  await page.click("[data-image-width='15']");
  await page.click("[data-ribbon-tab=home]");
  check("…with an automatic style of its own", (await page.$eval("[data-canvas-style]", (e) => e.textContent)) === "coverImage");
  await page.click("[data-align=right]");
  await settle(page);
  check(
    "…that the preview renders, sized and aligned by the template",
    await page.$eval("[data-studio-preview] iframe", (f) => {
      const line = f.contentDocument.querySelector('[data-region="cover"] [data-region-line="1"]');
      const img = line?.querySelector("img[data-line-image]");
      return !!img && img.style.width === "15%" && getComputedStyle(line).textAlign === "right" && img.complete && img.naturalWidth > 0;
    })
  );
  check("…and the spec stays valid", (await issueCount(page)) === 0);
  await page.click("[data-ribbon-tab=insert]");
  await page.click("[data-insert=section]");
  await page.waitForSelector("[data-section-kind]");
  await page.click("[data-section-kind=back]");
  await sleep(300);
  check("the ribbon adds sections", (await page.$$("[data-canvas-region]")).length === 5);
  check("…and the spec stays valid", (await issueCount(page)) === 0);
  await page.click("[data-ribbon-tab=layout]");
  await page.click("[data-layout=watermark]");
  await page.waitForSelector("[data-watermark-sections]");
  const choose = async (selector) => {
    const [chooser] = await Promise.all([page.waitForFileChooser(), page.click(selector)]);
    await chooser.accept([LOGO]);
    await sleep(400);
  };
  // The requirement: no watermark on the cover, a logo on the preliminaries,
  // and the document's text watermark on the main and end sections.
  await page.click("[data-watermark-scope=document]");
  await page.click("[data-watermark-add=text]");
  const markText = await page.waitForSelector('[data-watermark-text="0"]');
  await markText.click({ clickCount: 3 });
  await markText.type("CONFIDENTIAL");
  await page.click("[data-watermark-scope=cover]");
  await page.click("[data-watermark-mode=none]");
  await page.click("[data-watermark-scope=prelims]");
  await page.click("[data-watermark-mode=own]");
  await page.click('[data-watermark-remove="0"]'); // the copied text
  await choose("[data-watermark-add=image]");
  // Another section: a logo with text over it, from a style.
  await page.click("[data-watermark-scope=back]");
  await page.click("[data-watermark-mode=own]");
  await page.click('[data-watermark-remove="0"]');
  await page.click("[data-watermark-presets]");
  await page.waitForSelector("[data-watermark-preset=logo-text]");
  await choose("[data-watermark-preset=logo-text]");
  check("a style adds a logo with text over it", (await page.$$eval("[data-watermark-item-card]", (c) => c.map((x) => x.textContent.startsWith("Text") ? "text" : "image")).then((k) => k.join(","))) === "image,text");
  await shot(page, "05c-watermark-panel");
  const statuses = await page.$$eval("[data-watermark-sections] [data-watermark-scope]", (b) => b.map((x) => `${x.getAttribute("data-watermark-scope")}: ${x.querySelector("[data-watermark-status]").textContent}`));
  check(
    "the watermark panel lists every section",
    [...statuses].sort().join(" | ") === "back: Own: image + “CONFIDENTIAL” | cover: None here | document: “CONFIDENTIAL” | end: Document’s: “CONFIDENTIAL” | main: Document’s: “CONFIDENTIAL” | prelims: Own: image",
    statuses.join(" | ")
  );
  await page.click("[data-watermark-done]");
  await settle(page);
  check("…and each canvas section says which it has", (await page.$eval("[data-canvas-region=cover] [data-canvas-watermark-status]", (e) => e.textContent)) === "watermark: none here");
  check("the cover sheet has none on the canvas", !(await page.$("[data-canvas-region=cover] [data-canvas-watermark]")));
  check(
    "text sits on top of the logo",
    (await page.$$eval("[data-canvas-region=back] [data-canvas-watermark=behind] [data-canvas-watermark-item]", (l) => l.map((x) => (x.querySelector("img") ? "image" : "text")).join(","))) === "image,text"
  );
  const pages = await page.$eval("[data-studio-preview] iframe", (f) =>
    [...f.contentDocument.querySelectorAll(".pagedjs_page")]
      .filter((p) => p.querySelector("[data-block-id], [data-region-line]"))
      .map((p) => {
        const w = [...p.querySelectorAll("[data-watermark-item]")];
        return `${p.getAttribute("data-page-region")}:${w.length ? w.map((i) => (i.querySelector("img") ? "image" : i.textContent)).join("+") : "none"}`;
      })
  );
  check(
    "in the preview: cover none, prelims the logo, main and end the text",
    pages[0] === "cover:none" && pages.filter((p) => p.startsWith("prelims")).every((p) => p === "prelims:image") && pages.filter((p) => /^(main|end)/.test(p)).every((p) => p.endsWith(":CONFIDENTIAL")) && pages.some((p) => p.startsWith("main")),
    pages.join(" | ")
  );
  // A watermark item is selectable on the canvas and formats like any text.
  await page.click('[data-canvas-region=main] [data-canvas-watermark-item="0"]');
  await sleep(150);
  check("picking a watermark on the canvas opens its ribbon tab", !!(await page.$("[data-ribbon-tab=watermark]")));
  await page.click("[data-ribbon-tab=home]");
  check("…and Home shows its automatic style", (await page.$eval("[data-canvas-style]", (e) => e.textContent)) === "watermark");
  await page.click("[data-format=italic]");
  await sleep(150);
  check("…which Home formats", (await page.$eval('[data-canvas-region=main] [data-canvas-watermark-item="0"] div', (e) => getComputedStyle(e).fontStyle)) === "italic");
  check("…and the spec stays valid", (await issueCount(page)) === 0);
  await shot(page, "05b-visual");
  for (let i = 0; i < 30; i++) {
    await page.click("button[aria-label=Undo]").catch(() => {});
    await sleep(80);
  }
  await formMode(page);

  // Other tabs.
  await page.click("[data-tab=overview]");
  await sleep(150);
  check("overview shows versions", !!(await page.$("[data-versions]")));
  check("versions aren't a tab", !(await page.$("[data-tab=versions]")));
  await shot(page, "06-overview");
  await page.click("[data-tab=editor]");
  await jsonMode(page);
  await page.click("[data-segmented=json-view] [data-value=flat]");
  await sleep(300);
  check("the effective spec is shown read-only", (await page.$eval(".cm-content", (e) => e.getAttribute("contenteditable"))) === "false");
  await page.close();

  // The canvas breaks pages where the preview does: an overfilled cover.
  {
    const cover = await open("?template=report");
    await cover.click("[data-segmented=mode] [data-value=visual]");
    await cover.waitForSelector("[data-canvas-editor]");
    await cover.click('[data-canvas-region=cover] [data-canvas-line="1"]');
    await cover.click("[data-ribbon-tab=insert]");
    for (let i = 0; i < 2; i++) {
      const [chooser] = await Promise.all([cover.waitForFileChooser(), cover.click("[data-insert=image]")]);
      await chooser.accept([LOGO]);
      await cover.waitForFunction((n) => document.querySelectorAll("[data-canvas-region=cover] [data-canvas-image-line]").length === n, {}, i + 1);
      await cover.click("[data-ribbon-tab=insert]");
    }
    for (let i = 0; i < 36; i++) await cover.click("[data-insert=text]");
    await settle(cover);
    await sleep(500);
    const canvasSheets = await cover.$$eval("[data-canvas-region=cover] [data-canvas-sheet]", (s) => s.map((x) => [...x.querySelectorAll("[data-canvas-line]")].map((l) => l.getAttribute("data-canvas-line")).join(",")));
    const previewPages = await cover.$eval("[data-studio-preview] iframe", (f) =>
      [...f.contentDocument.querySelectorAll(".pagedjs_page")].map((p) => [...p.querySelectorAll('[data-region="cover"] [data-region-line]')].map((l) => l.getAttribute("data-region-line")).join(",")).filter(Boolean)
    );
    check("an overfull cover breaks onto a new sheet where the preview breaks the page", canvasSheets.length === 2 && canvasSheets.join(" | ") === previewPages.join(" | "), `${canvasSheets.join(" | ")} vs ${previewPages.join(" | ")}`);
    check("…and says the fixed page doesn't fit", !!(await cover.$("[data-canvas-region=cover] [data-canvas-overflow]")));
    await shot(cover, "08-overflow");
    await cover.close();
  }

  // The thesis template's locked skeleton.
  const thesis = await open("?template=thesis");
  await formMode(thesis);
  await section(thesis, "skeleton");
  check("thesis skeleton has its locked sections", (await thesis.$$("[data-item-list=Skeleton] [data-item]")).length >= 2);
  await shot(thesis, "07-skeleton");
  await section(thesis, "regions");
  await thesis.click("[data-item=main]");
  await sleep(150);
  check(
    "a region's section levels show in its form (thesis main: Chapter at level 1)",
    await thesis.$eval("[data-detail=main]", (e) => /Section levels.*?chapter/s.test(e.textContent))
  );
  await thesis.close();

  // core-base has no parent.
  const base = await open("?template=core-base");
  check("core-base has no parent", !(await base.$eval("header", (h) => h.textContent)).includes("extends"));
  await base.close();
} catch (e) {
  failed++;
  console.log(`FAIL threw: ${e.stack}`);
}

for (const e of errors) console.log(`PAGE ERROR ${e}`);
await browser.close();
console.log(failed || errors.length ? `\n${failed} failed, ${errors.length} page errors` : "\nall passed");
process.exit(failed || errors.length ? 1 : 0);
