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
const insertOptions = async (page, query = "") => {
  await page.waitForSelector("[data-insert-menu]", { hidden: true });
  await page.click("[data-insert-menu-trigger]");
  await page.waitForSelector("[data-insert-menu][data-state=open] [cmdk-input]");
  if (query) await page.type("[data-insert-menu] [cmdk-input]", query);
  await sleep(150);
  return page.$$eval("[data-insert-menu] [cmdk-item]", (o) => o.map((x) => x.textContent));
};
const closeInsert = async (page) => {
  await page.keyboard.press("Escape");
  await page.waitForSelector("[data-insert-menu]", { hidden: true });
};
const insert = async (page, label) => {
  await insertOptions(page, label);
  await page.keyboard.press("Enter");
};
const topLevel = (page, region) => page.$$eval(`[data-region-editor=${region}] [contenteditable] > :not(span)`, (n) => n.map((x) => x.textContent));
const blockMenu = async (page, selector, item) => {
  await page.hover(selector);
  await sleep(300);
  const handle = await page.$$eval("[data-drag-handle]", (h) =>
    h.map((x) => x.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })).find((r) => r.width > 0 && r.height > 0)
  );
  await page.mouse.click(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.waitForSelector("[data-block-menu]");
  const items = await page.$$eval("[data-block-menu] [role=menuitem]", (i) => i.map((x) => x.textContent.trim()));
  if (item) {
    await page.$$eval("[data-block-menu] [role=menuitem]", (i, item) => i.find((x) => x.textContent.trim() === item).click(), item);
    await sleep(400);
  }
  return items;
};
const issues = (page) => page.$eval("[data-diagnostic-count]", (b) => Number(b.getAttribute("data-diagnostic-count"))).catch(() => 0);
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

  await page.click("[data-sidebar-tab=details]");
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
  await page.click("[data-sidebar-tab=outline]");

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
  const lastTitle = (await outline(page)).at(-1);
  const current = await page.$eval("nav[aria-label=Outline] [aria-current=location]", (b) => b.textContent).catch(() => null);
  check("…and marks it current", current === lastTitle, `${current} vs ${lastTitle}`);
  await page.$eval(scroller, (el) => el.scrollTo({ top: 0 }));
  await sleep(400);
  const top = await page.$eval("nav[aria-label=Outline] [aria-current=location]", (b) => b.textContent).catch(() => null);
  check("scrolling the editor moves the current section", top !== lastTitle, String(top));
  check("template-only regions stay out of the editor", (await page.$$("[data-region-section=cover]")).length === 0);
  check("…but are listed, disabled, in the outline", await page.$eval("[data-outline-region=cover]", (b) => b.disabled).catch(() => false));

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

  const blocksBefore = await topLevel(page, "main");
  const items = await blockMenu(page, "[data-region-editor=main] [contenteditable] > p", "Move up");
  check("the handle opens the block menu", ["Move up", "Move down", "Change block type", "Delete"].every((i) => items.includes(i)), items.join(", "));
  const moved = await topLevel(page, "main");
  check("Move up swaps the block with the one above", moved[0] === blocksBefore[1] && moved[1] === blocksBefore[0], JSON.stringify({ before: blocksBefore.slice(0, 3), after: moved.slice(0, 3) }));
  await page.click("button[aria-label=Undo]");
  await sleep(400);
  check("…and undo puts it back", (await topLevel(page, "main"))[0] === blocksBefore[0]);
  await blockMenu(page, "[data-region-editor=main] [contenteditable] > p", "Delete");
  check("Delete removes the block", (await topLevel(page, "main")).length === blocksBefore.length - 1);
  await page.click("button[aria-label=Undo]");
  await sleep(400);
  const tags = () => page.$$eval("[data-region-editor=main] [contenteditable] > :not(span)", (n) => n.map((x) => x.tagName));
  const at = (await tags()).indexOf("P");
  await blockMenu(page, "[data-region-editor=main] [contenteditable] > p");
  const selected = await page.$$eval("[data-region-editor=main] [data-block-selected]", (n) => n.map((x) => x.tagName));
  check("the block the menu acts on is highlighted", selected.length === 1 && selected[0] === "P", selected.join(","));
  await page.hover("[data-block-menu] [role=menuitem]:nth-child(3)");
  await page.waitForSelector("[data-palette-key]", { timeout: 3000 }).catch(() => null);
  await page.$$eval("[data-palette-key]", (i) => i.find((x) => x.textContent.trim() === "Heading")?.click());
  await sleep(600);
  check("Change block type turns a paragraph into a heading", /^H\d$/.test((await tags())[at]), (await tags())[at]);
  check("…and the highlight clears when the menu closes", (await page.$$("[data-block-selected]")).length === 0);
  await page.click("button[aria-label=Undo]");
  await sleep(400);
  await page.close();
}

// ---- thesis template: restricted marks, required parts, inline diagnostics
{
  const page = await open("?template=thesis");
  check("the insert menu is the template's palette", (await insertOptions(page)).includes("Chapter"));
  await closeInsert(page);
  const found = await insertOptions(page, "chap");
  check("…and it's searchable", found.length > 0 && found.every((t) => t.toLowerCase().includes("chap")), found.join(", "));
  await closeInsert(page);
  await (await page.$("[data-region-editor=main] [contenteditable] p")).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await insert(page, "Chapter");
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
  await insert(page, "Image");
  await sleep(1500);
  const cards = await page.$$("[data-block-card=figure]");
  const newest = await cards.at(-2).$$eval("[data-diagnostics] li", (l) => l.map((x) => x.textContent)).catch(() => []);
  const all = await page.$$eval("[data-block-card=figure] [data-diagnostics] li", (l) => l.map((x) => x.textContent));
  check("a new image card lists its missing parts", all.includes("Image needs a title") && all.includes("Image needs alt text"), [...newest, ...all].join(" / "));
  check("the issue count goes up", (await issues(page)) > before);
  await page.close();
}

// ---- thesis template: what a heading is comes from its level (Main: H1 = Chapter)
{
  const page = await open("?template=thesis");
  const insertable = async () => {
    await insertOptions(page);
    const items = await page.$$eval("[data-insert-menu] [cmdk-item]", (o) => o.map((x) => [x.textContent, x.getAttribute("data-disabled") !== "true"]));
    await closeInsert(page);
    return Object.fromEntries(items);
  };
  const blockType = () => page.$eval("select[aria-label='Block type']", (s) => s.selectedOptions[0]?.textContent);
  const levelOn = (n) => page.$eval(`[aria-label='Heading level'] button:nth-child(${n})`, (b) => !b.disabled);
  const mainTags = () => page.$$eval("[data-region-editor=main] [contenteditable] > :not(span)", (n) => n.map((x) => x.tagName));

  await (await page.$("[data-region-editor=prelims] [contenteditable] p")).click();
  let can = await insertable();
  check("a Chapter can't go in the prelims", can.Chapter === false && can.Heading === true, JSON.stringify(can));

  await (await page.$("[data-region-editor=main] [contenteditable] p")).click();
  can = await insertable();
  check("…but can in the main matter, as can a Heading (inside the chapter)", can.Chapter === true && can.Heading === true, JSON.stringify(can));

  await (await page.$("[data-region-editor=main] h1")).click();
  check("a top-level heading in the main matter is a Chapter", (await blockType()) === "Chapter", await blockType());
  const h2 = await page.$("[data-region-editor=main] h2");
  await h2.click();
  check("a second-level one is a Heading", (await blockType()) === "Heading", await blockType());
  check("…which can't be raised to H1 (that would make it a Chapter)", !(await levelOn(1)) && (await levelOn(2)) && (await levelOn(3)));

  const before = await mainTags();
  const at = before.indexOf("P");
  await (await page.$("[data-region-editor=main] [contenteditable] > p")).click();
  await page.select("select[aria-label='Block type']", "heading");
  await sleep(800);
  check("turning chapter text into a Heading nests it under the chapter (H2, not H1)", (await mainTags())[at] === "H2", (await mainTags())[at]);
  check("…and the outline numbers it 1.1", (await outline(page)).some((t) => t.startsWith("1.1 ")), (await outline(page)).join("|"));
  await page.click("button[aria-label=Undo]");
  await sleep(400);

  await h2.click();
  await page.select("select[aria-label='Block type']", "chapter");
  await sleep(800);
  check("turning a Heading into a Chapter makes it top level (H1)", (await mainTags()).filter((t) => t === "H1").length === before.filter((t) => t === "H1").length + 1);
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

// ---- tooltips: one look everywhere; export and preview are icon buttons
{
  const page = await open();
  const bubble = () => page.$eval("[role=tooltip][data-slot=tooltip-content]", (t) => t.textContent).catch(() => null);
  const hoverOn = async (selector) => {
    const box = await (await page.$(selector)).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await sleep(600);
  };

  await hoverOn("button[title='Cross-reference']");
  check("a title shows as the app's tooltip", (await bubble()) === "Cross-reference", String(await bubble()));
  check("…not as the browser's (the title is parked)", !(await page.$("button[title='Cross-reference']")));
  await page.mouse.move(5, 500);
  await sleep(200);
  check("leaving hides it and restores the title", !(await bubble()) && !!(await page.$("button[title='Cross-reference']")));

  await hoverOn("[data-insert-menu-trigger]");
  check("the insert button's tooltip is the same bubble", (await bubble()) === "Insert element", String(await bubble()));
  await page.mouse.move(5, 500);
  await sleep(200);

  const header = await page.$$eval("[data-preview-toggle], [data-export-pdf]", (b) =>
    b.map((x) => ({ label: x.getAttribute("aria-label"), svg: !!x.querySelector("svg"), text: x.textContent.trim() }))
  );
  check("Export PDF and the preview toggle are icon buttons", header.length >= 2 && header.every((h) => h.svg && !h.text), JSON.stringify(header));
  await hoverOn("[data-preview-toggle]");
  check("the preview toggle says what it does", (await bubble()) === "Hide preview", String(await bubble()));
  await hoverOn("[data-preview-toolbar] [data-export-pdf]");
  check("…and so does Export (disabled here: no saved document)", ((await bubble()) ?? "").startsWith("Export PDF"), String(await bubble()));
  await page.click("[data-preview-toggle]");
  await sleep(300);
  check("hiding the preview moves Export to the header", !!(await page.$("header [data-export-pdf]")) && (await page.$eval("[data-preview-toggle]", (b) => b.getAttribute("aria-label"))) === "Show preview");
  await page.click("[data-preview-toggle]");
  await page.close();
}

// ---- "+" beside the grip: a new block with "/" typed
{
  const page = await open();
  const first = "[data-region-editor=main] [contenteditable] > p";
  const tops = () => page.$$eval("[data-region-editor=main] [contenteditable] > :not(span)", (n) => n.map((x) => x.textContent));
  const before = await tops();
  await page.hover(first);
  await sleep(300);
  const add = await page.$$eval("[data-block-add]", (h) =>
    h.map((x) => x.getBoundingClientRect()).map((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width })).find((r) => r.w > 0)
  );
  const grip = await page.$$eval("[data-drag-handle]", (h) => h.map((x) => x.getBoundingClientRect()).map((r) => ({ x: r.x, w: r.width })).find((r) => r.w > 0));
  check("the + sits left of the grip", !!add && add.x < grip.x, JSON.stringify({ add, grip: grip?.x }));
  await page.mouse.click(add.x, add.y);
  await page.waitForSelector("[data-slash-menu]", { timeout: 5000 }).catch(() => null);
  const after = await tops();
  check("+ adds a block after the hovered one with “/” typed", after.length === before.length + 1 && after[2] === "/", JSON.stringify(after.slice(0, 4)));
  check("…and opens the insert menu at the caret", !!(await page.$("[data-slash-menu]")));
  await page.keyboard.type("quo");
  await sleep(200);
  await page.keyboard.press("Enter");
  await sleep(500);
  const tags = await page.$$eval("[data-region-editor=main] [contenteditable] > :not(span)", (n) => n.map((x) => x.tagName));
  check("…which inserts the chosen block there", tags[2] === "BLOCKQUOTE", tags.slice(0, 4).join());

  await page.hover(first);
  await sleep(300);
  const add2 = await page.$$eval("[data-block-add]", (h) =>
    h.map((x) => x.getBoundingClientRect()).map((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width })).find((r) => r.w > 0)
  );
  await page.keyboard.down("Alt");
  await page.mouse.click(add2.x, add2.y);
  await page.keyboard.up("Alt");
  await sleep(400);
  const above = await tops();
  check("Alt+click adds it above instead", above[1] === "/", JSON.stringify(above.slice(0, 3)));
  await page.close();
}

// ---- tables: size picker, insert rails, handles, drag, resize, keyboard, paste
{
  const page = await open();
  const grid = () =>
    page.$$eval("[data-block-card=table] table[data-table-editor] tr", (rows) =>
      rows.map((r) => [...r.querySelectorAll("textarea")].map((t) => t.value))
    );
  const center = async (selector) => {
    const box = await (await page.$(selector)).boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const hoverCell = async (r, c) => {
    const p = await center(`textarea[data-cell='${r}:${c}']`);
    await page.mouse.move(p.x, p.y);
    await sleep(150);
  };

  await (await page.$("[data-region-editor=main] [contenteditable] p")).click();
  await page.keyboard.press("End");
  await insertOptions(page, "Table");
  await page.keyboard.press("Enter");
  await page.waitForSelector("[data-table-size-picker]");
  check("the + menu asks for a table's size", (await page.$eval("[data-table-size]", (e) => e.textContent)) === "3 × 3");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForSelector("[data-block-card=table]");
  await sleep(500);
  await page.$eval("[data-block-card=table]", (e) => e.scrollIntoView({ block: "center" }));
  let g = await grid();
  check("the picked size is inserted", g.length === 4 && g[0].length === 4, `${g.length} × ${g[0]?.length}`);
  const fit = await page.$eval("[data-table-grid]", (e) => e.firstElementChild.scrollWidth <= e.firstElementChild.clientWidth);
  check("the table fits the card", fit);

  await page.click("textarea[data-cell='0:0']");
  for (const text of ["Name", "Score", "Rank", "Note", "Ann", "9", "2", "a", "Bob", "10", "1", "b", "Cy", "7", "3", "c"]) {
    await page.keyboard.type(text);
    await page.keyboard.press("Tab");
  }
  await sleep(400);
  g = await grid();
  check("Tab moves through the cells and adds a row at the end", g.length === 5 && g[3].join() === "Cy,7,3,c" && g[4].join() === ",,,", JSON.stringify(g));
  await press(page, "Tab", "Shift");
  await sleep(100);
  check("Shift+Tab goes back", (await page.evaluate(() => document.activeElement?.getAttribute("data-cell"))) === "3:3");

  // remove the extra row through its menu
  await hoverCell(4, 0);
  await page.click("[data-row-handle='4']");
  await page.waitForSelector("[data-table-menu=row]");
  await page.$$eval("[data-table-menu=row] [role=menuitem]", (i) => i.find((x) => x.textContent.trim() === "Delete row").click());
  await sleep(400);
  check("the row menu deletes a row", (await grid()).length === 4);

  // insert rail: a column before the first
  await hoverCell(1, 1);
  const dot = await center("[data-insert=col]");
  await page.mouse.move(dot.x, dot.y);
  await sleep(150);
  check("hovering a rail dot shows the guide line", !!(await page.$("[data-guide-line=col]")));
  await page.mouse.click(dot.x, dot.y);
  await sleep(400);
  g = await grid();
  check("the rail inserts a column there", g[0].join() === ",Name,Score,Rank,Note", g[0].join());
  check("…and focuses its first cell", (await page.evaluate(() => document.activeElement?.getAttribute("data-cell"))) === "0:0");
  await page.keyboard.type("#");
  await sleep(300);

  // drag the "Score" column (2) to the end
  await hoverCell(1, 2);
  const from = await center("[data-col-handle='2']");
  const end = await page.$eval("[data-block-card=table] table[data-table-editor]", (t) => t.getBoundingClientRect().right - 4);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y, { steps: 4 });
  check("dragging a column shows a ghost", !!(await page.$("[data-drag-ghost]")));
  await page.mouse.move(end, from.y, { steps: 10 });
  await page.mouse.up();
  await sleep(500);
  g = await grid();
  check("dropping moves the whole column", g[0].join() === "#,Name,Rank,Note,Score" && g[1].join() === ",Ann,2,a,9", JSON.stringify(g));

  // drag the last row (Cy) above Ann
  await hoverCell(3, 1);
  const rowFrom = await center("[data-row-handle='3']");
  const rowTo = await center("textarea[data-cell='1:1']");
  await page.mouse.move(rowFrom.x, rowFrom.y);
  await page.mouse.down();
  await page.mouse.move(rowFrom.x, rowFrom.y - 10, { steps: 3 });
  await page.mouse.move(rowFrom.x, rowTo.y - 8, { steps: 10 });
  await page.mouse.up();
  await sleep(500);
  g = await grid();
  check("dropping moves the whole row", g.map((r) => r[1]).join() === "Name,Cy,Ann,Bob", g.map((r) => r[1]).join());

  // Escape cancels a drag
  await hoverCell(2, 1);
  const esc = await center("[data-row-handle='2']");
  await page.mouse.move(esc.x, esc.y);
  await page.mouse.down();
  await page.mouse.move(esc.x, esc.y + 60, { steps: 6 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await sleep(400);
  check("Escape cancels a drag", (await grid()).map((r) => r[1]).join() === "Name,Cy,Ann,Bob");

  // Alt+Shift+arrows move the focused cell's row
  await page.click("textarea[data-cell='3:1']");
  await page.keyboard.down("Alt");
  await page.keyboard.down("Shift");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.up("Shift");
  await page.keyboard.up("Alt");
  await sleep(400);
  check("Alt+Shift+↑ moves the row up", (await grid()).map((r) => r[1]).join() === "Name,Cy,Bob,Ann");
  check("…and the caret goes with it", (await page.evaluate(() => document.activeElement?.getAttribute("data-cell"))) === "2:1");

  // sort by Score (column 4), numbers as numbers
  await hoverCell(1, 4);
  await page.click("[data-col-handle='4']");
  await page.waitForSelector("[data-table-menu=col]");
  await page.$$eval("[data-table-menu=col] [role=menuitem]", (i) => i.find((x) => x.textContent.includes("Sort A → Z")).click());
  await sleep(400);
  check("sorting a column keeps the header and sorts numbers", (await grid()).map((r) => r[4]).join() === "Score,7,9,10", (await grid()).map((r) => r[4]).join());

  // resize the first boundary
  const before = await page.$$eval("[data-block-card=table] table[data-table-editor] col", (c) => c.map((x) => x.style.width));
  const edge = await center("[data-col-resize='1']");
  await page.mouse.move(edge.x, edge.y);
  await page.mouse.down();
  await page.mouse.move(edge.x + 60, edge.y, { steps: 6 });
  await page.mouse.up();
  await sleep(400);
  const after = await page.$$eval("[data-block-card=table] table[data-table-editor] col", (c) => c.map((x) => parseFloat(x.style.width)));
  check("dragging a boundary widens the column", after[0] > parseFloat(before[0]) + 5 && Math.abs(after.reduce((a, b) => a + b, 0) - 100) < 0.5, after.join());

  // paste a block of cells from a spreadsheet
  await page.click("textarea[data-cell='3:1']");
  await page.evaluate(() => {
    const el = document.activeElement;
    const data = new DataTransfer();
    data.setData("text/plain", "Dee\t5\nEd\t6\n");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await sleep(400);
  g = await grid();
  check("pasting tab-separated cells fills and grows the table", g.length === 5 && g[3].slice(1, 3).join() === "Dee,5" && g[4].slice(1, 3).join() === "Ed,6", JSON.stringify(g));
  check("…and selects what was pasted", (await page.$$("[data-block-card=table] td.bg-sky-100")).length === 4);
  await page.keyboard.press("Backspace");
  await sleep(400);
  g = await grid();
  check("Backspace clears the selected cells", g[3].slice(1, 3).join() === "," && g[4].slice(1, 3).join() === ",", JSON.stringify(g));

  // header column and numbers reach the preview
  check("headings are set from the grips, not a dropdown", !(await page.$("select[aria-label='Headings']")));
  await hoverCell(1, 0);
  await page.click("[data-col-handle='0']");
  await page.waitForSelector("[data-table-menu=col]");
  await page.$$eval("[data-table-menu=col] [role=menuitemcheckbox]", (i) => i.find((x) => x.textContent.includes("Header column")).click());
  await sleep(1500);
  await paginated(page);
  const preview = await page.$eval("iframe", (f) => {
    const t = [...f.contentDocument.querySelectorAll("table[data-block-id]")].pop();
    return {
      head: [...t.querySelectorAll("thead th[scope=col]")].map((c) => c.textContent).join(","),
      rowHeads: t.querySelectorAll("tbody th[scope=row]").length,
      cols: t.querySelectorAll("colgroup col").length,
    };
  });
  check("the preview renders header rows, row headings and widths", preview.head === "#,Name,Rank,Note,Score" && preview.rowHeads === 4 && preview.cols === 5, JSON.stringify(preview));
  await page.close();
}

if (errors.length) {
  failed++;
  console.log(`FAIL page errors:\n${errors.join("\n")}`);
}
await browser.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
