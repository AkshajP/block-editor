// Browser checks for the editor, against the dev harness (/dev/editor,
// fixture data, nothing saved). Needs `pnpm dev` running and a Chromium:
//
//   PUPPETEER_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
//     pnpm --filter @block-editor/web e2e          # BASE defaults to http://localhost:3000
//
// Exits non-zero if any check fails or the page throws.
import puppeteer from "puppeteer";

const BASE = process.env.BASE ?? "http://localhost:3000";
const browser = await puppeteer.launch({ headless: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
let failed = 0;

const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

async function open(query = "") {
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000 });
  page.on("pageerror", (e) => errors.push(`${e.message} ${(e.stack ?? "").split("\n").slice(1, 4).join(" | ")}`));
  await page.goto(`${BASE}/dev/editor${query}`, { waitUntil: "networkidle0", timeout: 120_000 });
  await paginated(page);
  return page;
}
const paginated = (page) =>
  page.waitForFunction(() => document.querySelector("[data-preview-toolbar]")?.textContent?.includes("pages"), { timeout: 60_000 });
const previewText = (page) => page.$eval("iframe", (f) => f.contentDocument.body.innerText);
const outline = (page) => page.$$eval("nav[aria-label=Outline] button.truncate", (b) => b.map((x) => x.textContent));
const insertOption = (page, label) =>
  page.$$eval("select[aria-label='Insert block'] option", (o, label) => o.find((x) => x.textContent === label)?.value, label);
const issues = (page) => page.$eval("[data-diagnostic-count]", (b) => Number(b.getAttribute("data-diagnostic-count")));
const press = async (page, key, mod) => {
  if (mod) await page.keyboard.down(mod);
  await page.keyboard.press(key);
  if (mod) await page.keyboard.up(mod);
};

// ---- report template: typing, slash menu, fields, page start, block types
{
  const page = await open();
  check("outline shows template numbering", (await outline(page)).join("|").includes("2.1 Architecture"));

  const intro = await page.$("[data-region-editor=main] [contenteditable] p");
  await intro.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Typed in the browser.");
  await sleep(1500);
  await paginated(page);
  check("typing reaches the paged preview", (await previewText(page)).includes("Typed in the browser."));

  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  await page.waitForSelector("[data-slash-menu]", { timeout: 5000 }).catch(() => null);
  const menu = await page.$$eval("[data-slash-menu] li", (l) => l.map((x) => x.textContent));
  check("“/” lists the template palette", menu.includes("Table") && menu.includes("Heading"), menu.join(", "));
  await page.keyboard.type("tab");
  await sleep(200);
  await page.keyboard.press("Enter");
  await sleep(800);
  check("the slash menu inserts a table card", (await page.$$("[data-block-card=table]")).length === 1);

  await page.keyboard.type("Then a cross-reference to ");
  await page.click("button[title='Cross-reference']");
  await page.waitForSelector("[data-slot=popover-content] select");
  await page.select("[data-slot=popover-content] select", "sec:design");
  await page.$$eval("[data-slot=popover-content] button", (b) => b.find((x) => x.textContent === "Insert").click());
  await sleep(1500);
  const refChips = await page.$$eval("[data-inline-atom=ref]", (c) => c.map((x) => x.textContent));
  check("the Ref button inserts a resolved ref", refChips.filter((t) => t === "Section 2").length === 2, refChips.join(", "));

  await (await page.$("input[aria-label='Preliminaries first page number']")).type("iii");
  const authors = await page.$("[data-field-key=authors]");
  await authors.click({ clickCount: 3 });
  await authors.type("Ada Lovelace");
  await sleep(1500);
  await paginated(page);
  const footers = await page.$eval("iframe", (f) =>
    [...f.contentDocument.querySelectorAll(".pagedjs_page")].map((p) => p.querySelector('[data-band="footer"] [data-slot="right"]')?.textContent ?? null)
  );
  check("prelims start at the author's “iii”", footers[1] === "iii", JSON.stringify(footers));
  check("field edits reach the cover", (await previewText(page)).includes("Ada Lovelace"));

  await (await page.$("[data-region-editor=main] [contenteditable] p")).click();
  await page.select("select[aria-label='Block type']", "heading");
  await sleep(600);
  const converted = (await outline(page)).find((t) => t.includes("This document presents")) ?? "";
  check("paragraph → heading joins the outline", !!converted);
  check("outline titles read refs as printed", converted.includes("is in Section 3,"), converted);
  await press(page, "z", "Meta");
  await sleep(600);
  check("undo reverts it", !(await outline(page)).some((t) => t.includes("This document presents")));

  const scroller = "main > div.overflow-y-auto";
  const before = await page.$eval(scroller, (el) => el.scrollTop);
  await (await page.$$("nav[aria-label=Outline] button.truncate")).at(-1).click();
  await sleep(1000);
  check("outline click scrolls the editor", (await page.$eval(scroller, (el) => el.scrollTop)) > before);

  await page.click("button[aria-label='Zoom out']");
  await sleep(300);
  check("zoom scales the preview", (await page.$eval("iframe", (f) => f.contentDocument.documentElement.style.zoom)) === "0.9");

  await page.click("[data-live]");
  await (await page.$("[data-region-editor=main] [contenteditable] p")).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Paused edit.");
  await sleep(1500);
  check("Paused holds the preview", !(await previewText(page)).includes("Paused edit."));
  await page.click("[data-live]");
  await sleep(1500);
  await paginated(page);
  check("Live catches up", (await previewText(page)).includes("Paused edit."));

  await page.hover("[data-region-editor=main] [contenteditable] p");
  await sleep(300);
  check("blocks have a drag handle", (await page.$$("[data-drag-handle]")).length > 0);
  await page.close();
}

// ---- thesis template: restricted marks, required parts, inline diagnostics
{
  const page = await open("?template=thesis");
  check("the insert menu is the template's palette", !!(await insertOption(page, "Chapter")));
  await (await page.$("[data-region-editor] [contenteditable] p")).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.select("select[aria-label='Insert block']", await insertOption(page, "Chapter"));
  await sleep(1200);
  const empty = await page.$$eval("[data-region-editor] h1[data-diagnostic=error]", (h) => h.map((x) => x.getAttribute("title")));
  check("an empty chapter title is flagged inline", empty.some((t) => t.includes("Chapter needs a title")), empty.join(" / "));
  await page.keyboard.type("Brand new chapter");
  check("bold is disabled in a chapter title", await page.$eval("[data-mark=bold]", (b) => b.disabled));
  await page.keyboard.down("Shift");
  await page.keyboard.press("Home");
  await page.keyboard.up("Shift");
  await press(page, "b", "Meta");
  await sleep(1200);
  check("…and Cmd+B does nothing", (await page.$$("[data-region-editor] h1 .font-bold")).length === 0);

  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  const before = await issues(page);
  await page.select("select[aria-label='Insert block']", await insertOption(page, "Image"));
  await sleep(1500);
  const cards = await page.$$("[data-block-card=figure]");
  const newest = await cards.at(-2).$$eval("[data-diagnostics] li", (l) => l.map((x) => x.textContent)).catch(() => []);
  const all = await page.$$eval("[data-block-card=figure] [data-diagnostics] li", (l) => l.map((x) => x.textContent));
  check("a new image card lists its missing parts", all.includes("Image needs a title") && all.includes("Image needs alt text"), [...newest, ...all].join(" / "));
  check("the issue count goes up", (await issues(page)) > before);
  await page.close();
}

// ---- thesis template: the locked skeleton (Abstract, Acknowledgements)
{
  const page = await open("?template=thesis");
  const lockedTitles = () => page.$$eval("[data-region-editor=prelims] h1[data-locked]", (h) => h.map((x) => x.textContent));
  check("the skeleton is provisioned and marked locked", (await lockedTitles()).join("|") === "Abstract|Acknowledgements", (await lockedTitles()).join("|"));

  const abstract = await page.$("[data-region-editor=prelims] h1[data-locked]");
  await abstract.click();
  await page.keyboard.press("End");
  await page.keyboard.type("X");
  await sleep(300);
  check("typing in a fixed title is undone", (await lockedTitles())[0] === "Abstract", (await lockedTitles()).join("|"));
  check("…with a notice saying why", ((await page.$eval("[data-skeleton-notice]", (n) => n.textContent).catch(() => "")) ?? "").includes("title"));

  await page.keyboard.press("Enter");
  await page.keyboard.type("Typed under the abstract.");
  await sleep(1200);
  await paginated(page);
  check("the locked section's content is editable", (await previewText(page)).includes("Typed under the abstract."));

  await press(page, "a", "Meta");
  await page.keyboard.press("Backspace");
  await sleep(300);
  check("deleting everything keeps the locked sections", (await lockedTitles()).join("|") === "Abstract|Acknowledgements", (await lockedTitles()).join("|"));
  check("…and the content around them", (await page.$eval("[data-region-editor=prelims]", (r) => r.textContent)).includes("Typed under the abstract."));

  const outlineText = (await outline(page)).join("|");
  check("the outline still lists them", outlineText.includes("Abstract") && outlineText.includes("Acknowledgements"), outlineText);

  await (await page.$("[data-region-editor=prelims] h1[data-locked]")).click();
  await page.select("select[aria-label='Block type']", "paragraph");
  await sleep(300);
  check("a locked heading can't become a paragraph", (await lockedTitles()).join("|") === "Abstract|Acknowledgements", (await lockedTitles()).join("|"));
  await page.close();
}

if (errors.length) {
  failed++;
  console.log(`FAIL page errors:\n${errors.join("\n")}`);
}
await browser.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
