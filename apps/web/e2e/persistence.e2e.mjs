// Saving against the real dev stack: Postgres, Keycloak (the dev realm's
// test users), and a running `pnpm dev`. Edits the seeded "System Design
// Report" document, then restores its content and fields.
//
//   PUPPETEER_EXECUTABLE_PATH=... pnpm --filter @block-editor/web e2e:db
//
// The PDF step also needs the *server* started with PUPPETEER_EXECUTABLE_PATH;
// without it the route answers 503 and the step is skipped.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import puppeteer from "puppeteer";

const BASE = process.env.BASE ?? "http://localhost:3000";
const DOC = process.env.DOC ?? "dev-report-document-id";
const PASSWORD = process.env.DEV_PASSWORD ?? "password"; // configs/realm-export.json
const browser = await puppeteer.launch({ headless: true, protocolTimeout: 60_000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

async function signIn(username) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1600, height: 1000 });
  page.on("pageerror", (e) => errors.push(`${username}: ${e.message}`));
  await page.goto(`${BASE}/documents/${DOC}`, { waitUntil: "networkidle0", timeout: 120_000 });
  // NextAuth's sign-in page, then Keycloak's login form.
  const provider = await page.$("form button, button[type=submit]");
  if (provider && !(await page.$("#username"))) {
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), provider.click()]);
  }
  await page.waitForSelector("#username", { timeout: 30_000 });
  await page.type("#username", username);
  await page.type("#password", PASSWORD);
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0", timeout: 120_000 }), page.click("#kc-login")]);
  if (!page.url().includes(`/documents/${DOC}`)) await page.goto(`${BASE}/documents/${DOC}`, { waitUntil: "networkidle0" });
  await paginated(page);
  return { context, page };
}
const paginated = (page) =>
  page.waitForFunction(() => document.querySelector("[data-preview-toolbar]")?.textContent?.includes("pages"), { timeout: 90_000 });
const saveState = (page) => page.$eval("[data-save-state]", (el) => el.getAttribute("data-save-state"));
const waitSaved = (page) =>
  page.waitForFunction(() => ["saved", "conflict", "error", "invalid"].includes(document.querySelector("[data-save-state]")?.getAttribute("data-save-state")), {
    timeout: 30_000,
  });
const api = (page, path, init) =>
  page.evaluate(
    async (url, init) => {
      const res = await fetch(url, init);
      const type = res.headers.get("content-type") ?? "";
      const bytes = await res.arrayBuffer();
      const body = type.includes("json") ? JSON.parse(new TextDecoder().decode(bytes)) : null;
      return { status: res.status, type, body, size: bytes.byteLength };
    },
    `${BASE}${path}`,
    init
  );
const typeAtEndOfIntro = async (page, text) => {
  await (await page.$("[data-region-editor=main] [contenteditable] p")).click();
  await page.keyboard.press("End");
  await page.keyboard.type(text);
};

const editor = await signIn("editor-dev");
const page = editor.page;
const original = (await api(page, `/api/documents/${DOC}/content`)).body;
check("signed in as editor-dev and loaded the document", !!original?.contentJson, `version ${original?.contentVersion}`);
check("the editor is writable", (await saveState(page)) === "saved");

try {
  // Autosave
  await typeAtEndOfIntro(page, " DB check one.");
  await sleep(300);
  check("an edit marks the document unsaved", ["dirty", "saving"].includes(await saveState(page)));
  await waitSaved(page);
  let stored = (await api(page, `/api/documents/${DOC}/content`)).body;
  check("autosave stores the edit", JSON.stringify(stored.contentJson).includes("DB check one."), `state ${await saveState(page)}`);
  check("…and bumps the content version", BigInt(stored.contentVersion) > BigInt(original.contentVersion), `${original.contentVersion} → ${stored.contentVersion}`);

  // Fields
  await page.click("[data-sidebar-tab=details]");
  const institution = await page.$("[data-field-key=institution]");
  await institution.click({ clickCount: 3 });
  await institution.type("Persisted Institute");
  await sleep(300);
  await waitSaved(page);
  stored = (await api(page, `/api/documents/${DOC}/content`)).body;
  check("the fields card saves", stored.fieldValues?.institution === "Persisted Institute", JSON.stringify(stored.fieldValues?.institution));
  const badField = await api(page, `/api/documents/${DOC}/fields`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fieldValues: { nope: 1 } }),
  });
  check("PUT /fields rejects unknown fields", badField.status === 400, JSON.stringify(badField.body?.details));

  // Reload keeps everything
  await page.reload({ waitUntil: "networkidle0" });
  await paginated(page);
  const editorText = await page.$eval("[data-region-editor=main]", (el) => el.textContent);
  check("a reload shows the saved content", editorText.includes("DB check one."));
  await page.click("[data-sidebar-tab=details]");
  check("…and the saved field", (await page.$eval("[data-field-key=institution]", (el) => el.value)) === "Persisted Institute");

  // Conflict: a second tab saves first
  const second = await editor.context.newPage();
  await second.setViewport({ width: 1600, height: 1000 });
  await second.goto(`${BASE}/documents/${DOC}`, { waitUntil: "networkidle0" });
  await paginated(second);
  await typeAtEndOfIntro(second, " From tab two.");
  await sleep(300);
  await waitSaved(second);
  check("tab two saves", (await saveState(second)) === "saved", await saveState(second));
  await page.bringToFront(); // background tabs are throttled
  await typeAtEndOfIntro(page, " From tab one.");
  await sleep(300);
  await waitSaved(page);
  check("tab one gets the conflict, not a silent overwrite", (await saveState(page)) === "conflict");
  check("…with a reload prompt", !!(await page.$("[role=alert]")));
  stored = (await api(page, `/api/documents/${DOC}/content`)).body;
  check("the stored content is tab two's", JSON.stringify(stored.contentJson).includes("From tab two.") && !JSON.stringify(stored.contentJson).includes("From tab one."));
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), page.$eval("[role=alert] button", (b) => b.click())]);
  await paginated(page);
  check("Reload brings in tab two's edit", (await page.$eval("[data-region-editor=main]", (el) => el.textContent)).includes("From tab two."));
  await second.close();

  // Images: upload through the figure card; served back to members only.
  {
    const png = join(tmpdir(), "e2e-figure.png");
    writeFileSync(png, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64"));
    // Add a figure to upload into (the finally block restores the seeded content).
    const withFigure = structuredClone(stored.contentJson);
    withFigure.regions.main.blocks[0].children.push({ id: "blk_e2e_fig", type: "figure", attrs: { assetId: "ast_pending", title: [{ text: "E2E" }], alt: "", numbered: true } });
    const added = await api(page, `/api/documents/${DOC}/content`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contentJson: withFigure, expectedContentVersion: stored.contentVersion }),
    });
    check("a figure can be added for the upload", added.status === 200, JSON.stringify(added.body?.details ?? added.status));
    await page.reload({ waitUntil: "networkidle0" });
    await paginated(page);
    const input = await page.$("[data-figure-upload]");
    check("…and has an upload control", !!input);
    if (input) {
      await input.uploadFile(png);
      await page.waitForSelector("[data-figure-image]", { timeout: 30_000 });
      await sleep(300);
      await waitSaved(page);
      stored = (await api(page, `/api/documents/${DOC}/content`)).body;
      const assetId = /"assetId":"(ast_(?!pending)[^"]+)"/.exec(JSON.stringify(stored.contentJson))?.[1];
      check("an uploaded image is saved on the figure", !!assetId, assetId);
      const served = await api(page, `/api/assets/${assetId}`);
      check("GET /api/assets serves it", served.status === 200 && served.type === "image/png" && served.size > 0, `${served.status} ${served.type}`);
      await paginated(page);
      check(
        "the preview shows the image",
        await page.waitForFunction(() => [...(document.querySelector("iframe")?.contentDocument?.querySelectorAll("figure img") ?? [])].some((i) => i.complete && i.naturalWidth > 0), { timeout: 30_000 }).then(() => true, () => false)
      );
      const upload = (form) => page.evaluate(async (url, entries) => {
        const body = new FormData();
        for (const [k, v] of entries) body.set(k, k === "file" ? new File([v], "x.png", { type: "image/png" }) : v);
        const res = await fetch(url, { method: "POST", body });
        return res.status;
      }, `${BASE}/api/assets`, form);
      check("an upload that isn't an image is refused", (await upload([["file", "not an image"], ["documentId", DOC]])) === 415);
      check("an upload must say what it's for", (await upload([["file", "x"]])) === 400);
    }
  }

  // PDF
  // PDF: needs Chromium configured on the server (PUPPETEER_EXECUTABLE_PATH).
  const pdf = await api(page, `/api/documents/${DOC}/pdf`, { method: "POST" });
  if (pdf.status === 503) {
    console.log(`SKIP POST /pdf — the server has no Chromium configured: ${pdf.body?.error}`);
  } else {
    check("POST /pdf returns a PDF", pdf.status === 200 && pdf.type.includes("pdf"), `${pdf.status} ${pdf.type} ${pdf.size} bytes`);
  }

  // Snapshot: records what reproduces its PDF (also needs Chromium).
  const snapshot = await api(page, `/api/documents/${DOC}/snapshots`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "e2e snapshot" }),
  });
  if (snapshot.status === 503) {
    console.log("SKIP POST /snapshots — the server has no Chromium configured");
  } else {
    const s = snapshot.body ?? {};
    check(
      "a snapshot records the resolver version, macro set and resolved hash",
      snapshot.status === 201 && !!s.resolverVersion && s.macroSet?.join(",") === "abbreviations,listOfFigures,listOfTables,toc" && s.resolvedHash?.startsWith("sha256:"),
      JSON.stringify({ status: snapshot.status, resolverVersion: s.resolverVersion, macroSet: s.macroSet, resolvedHash: s.resolvedHash })
    );
    if (s.id) await api(page, `/api/documents/${DOC}/snapshots/${s.id}`, { method: "DELETE" });
  }

  // Templates: create with one, locked skeleton, field types, switching.
  {
    const tab = await editor.context.newPage();
    await tab.setViewport({ width: 1600, height: 1000 });
    tab.on("pageerror", (e) => errors.push(`templates tab: ${e.message}`));
    const templates = (await api(page, "/api/templates")).body ?? [];
    const bySlug = Object.fromEntries(templates.map((t) => [t.slug, t]));
    check("GET /api/templates lists the published system templates", ["core-base", "thesis", "report"].every((s) => bySlug[s]?.versions?.includes(1)), templates.map((t) => t.slug).join(", "));

    await tab.goto(`${BASE}/`, { waitUntil: "networkidle0" });
    await tab.$$eval("button", (b) => b.find((x) => x.textContent === "New Document").click());
    await tab.waitForSelector("[data-template-picker]");
    await tab.type("[data-new-document-dialog] input:not([type])", "e2e: thesis document");
    await tab.click("[data-template-slug=thesis] input[type=radio]");
    await Promise.all([
      tab.waitForNavigation({ waitUntil: "networkidle0", timeout: 120_000 }),
      tab.$$eval("[data-new-document-dialog] button", (b) => b.find((x) => x.textContent === "Create").click()),
    ]);
    const created = /\/documents\/([^/?#]+)/.exec(tab.url())?.[1];
    check("New Document creates a document with the chosen template", !!created, tab.url());
    try {
      await paginated(tab);
      check("…and the editor names it", (await tab.$eval("[data-template]", (el) => el.getAttribute("data-template"))) === "Thesis@1");
      const locked = await tab.$$eval("[data-region-editor=prelims] h1[data-locked]", (h) => h.map((x) => x.textContent));
      check("its locked skeleton was provisioned before it opened", locked.join("|") === "Abstract|Acknowledgements", locked.join("|"));

      const doc = (await api(tab, `/api/documents/${created}/content`)).body;
      const prelims = doc.contentJson.regions.prelims.blocks;
      const dropped = { ...doc.contentJson, regions: { ...doc.contentJson.regions, prelims: { ...doc.contentJson.regions.prelims, blocks: prelims.slice(1) } } };
      const refused = await api(tab, `/api/documents/${created}/content`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentJson: dropped, expectedContentVersion: doc.contentVersion }),
      });
      check("PUT /content refuses to drop a locked block", refused.status === 400 && refused.body?.error === "locked structure", JSON.stringify(refused.body));
      const retitled = structuredClone(doc.contentJson);
      retitled.regions.prelims.blocks[0].attrs.title = [{ text: "Summary" }];
      const refusedTitle = await api(tab, `/api/documents/${created}/content`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentJson: retitled, expectedContentVersion: doc.contentVersion }),
      });
      check("…or retitle one", refusedTitle.status === 400, JSON.stringify(refusedTitle.body?.details));

      const badTypes = await api(tab, `/api/documents/${created}/fields`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fieldValues: { author: 5, submittedOn: "2025-02-30" } }),
      });
      check("PUT /fields rejects values of the wrong type", badTypes.status === 400 && !!badTypes.body?.fields?.author && !!badTypes.body?.fields?.submittedOn, JSON.stringify(badTypes.body?.details));
      const goodFields = await api(tab, `/api/documents/${created}/fields`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fieldValues: { author: "E. Two", institution: "Inst", submittedOn: "2026-06-01" } }),
      });
      check("…and accepts the right ones", goodFields.status === 200, String(goodFields.status));

      // Switch to core-base in the editor: review, then switch.
      await tab.reload({ waitUntil: "networkidle0" });
      await paginated(tab);
      await tab.$$eval("[data-template] button", (b) => b[0].click());
      await tab.waitForSelector("[data-change-template-dialog] [data-template-picker]");
      await tab.click("[data-template-slug=core-base] input[type=radio]");
      await tab.$$eval("[data-change-template-dialog] button", (b) => b.find((x) => x.textContent === "Review").click());
      await tab.waitForSelector("[data-switch-summary]", { timeout: 30_000 });
      const summary = await tab.$eval("[data-switch-summary]", (el) => el.textContent);
      check("the switch review lists moved content and cleared fields", summary.includes("“prelims” move to “front”") && summary.includes("institution") && summary.includes("submittedOn"), summary);
      await Promise.all([
        tab.waitForNavigation({ waitUntil: "networkidle0", timeout: 120_000 }),
        tab.$$eval("[data-change-template-dialog] button", (b) => b.find((x) => x.textContent === "Switch template").click()),
      ]);
      await paginated(tab);
      check("after switching, the editor uses Core Base", (await tab.$eval("[data-template]", (el) => el.getAttribute("data-template"))) === "Core Base@1");
      const switched = (await api(tab, `/api/documents/${created}/content`)).body;
      check("…content moved into its regions", Object.keys(switched.contentJson.regions).sort().join(",") === "back,body,front" && switched.contentJson.regions.front.blocks.length === 2, Object.keys(switched.contentJson.regions).join(","));
      check("…and only fitting fields kept", JSON.stringify(switched.fieldValues) === JSON.stringify({ author: "E. Two" }), JSON.stringify(switched.fieldValues));

      const back = await api(tab, `/api/documents/${created}/template`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId: bySlug.thesis.templateId, version: 1, expectedContentVersion: switched.contentVersion }),
      });
      check("switching back to Thesis finds its skeleton in place", back.status === 200 && back.body.skeletonAdded.length === 0, JSON.stringify(back.body));
      const stale = await api(tab, `/api/documents/${created}/template`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId: bySlug.report.templateId, version: 1, expectedContentVersion: switched.contentVersion }),
      });
      check("a switch from a stale version is a 409", stale.status === 409, String(stale.status));
    } finally {
      if (created) {
        const removed = await api(page, `/api/documents/${created}`, { method: "DELETE" });
        check("the test document is deleted", removed.status === 204, String(removed.status));
      }
      await tab.close();
    }
  }

  // Viewer
  const viewer = await signIn("viewer-dev");
  check("a viewer gets a read-only editor", (await viewer.page.$eval("[data-save-state]", (el) => el.textContent)) === "Read only");
  check("…whose text isn't editable", (await viewer.page.$eval("[data-region-editor=main] [contenteditable]", (el) => el.getAttribute("contenteditable"))) === "false");
  const denied = await api(viewer.page, `/api/documents/${DOC}/content`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contentJson: original.contentJson, expectedContentVersion: "0" }),
  });
  check("…and can't save", denied.status === 403, String(denied.status));
  const viewerUpload = await viewer.page.evaluate(async (url, doc) => {
    const body = new FormData();
    body.set("file", new File([Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0))], "x.png", { type: "image/png" }));
    body.set("documentId", doc);
    return (await fetch(url, { method: "POST", body })).status;
  }, `${BASE}/api/assets`, DOC);
  check("…or upload images to it", viewerUpload === 403, String(viewerUpload));
  await viewer.context.close();
} finally {
  // Restore the seeded content and fields.
  const now = (await api(page, `/api/documents/${DOC}/content`)).body;
  const restored = await api(page, `/api/documents/${DOC}/content`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contentJson: original.contentJson, expectedContentVersion: now.contentVersion }),
  });
  const fields = await api(page, `/api/documents/${DOC}/fields`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fieldValues: original.fieldValues }),
  });
  console.log(`restored content (${restored.status}) and fields (${fields.status})`);
}

if (errors.length) {
  failed++;
  console.log(`FAIL page errors:\n${errors.join("\n")}`);
}
await browser.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
