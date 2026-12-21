// The template studio against the real dev stack: Postgres, Keycloak (the
// dev realm's test users), and a running `pnpm dev`. Creates a workspace
// template from the list page, edits and saves its draft, publishes it,
// uses it for a document, starts v2 and discards it, then deletes what it
// created.
//
//   PUPPETEER_EXECUTABLE_PATH=... pnpm --filter @block-editor/web e2e:studio:db
import puppeteer from "puppeteer";

const BASE = process.env.BASE ?? "http://localhost:3000";
const PASSWORD = process.env.DEV_PASSWORD ?? "password"; // configs/realm-export.json
const SHOTS = process.env.SHOTS;
const browser = await puppeteer.launch({ headless: true, protocolTimeout: 60_000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });

async function signIn(username) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1680, height: 1000 });
  page.on("pageerror", (e) => errors.push(`${username}: ${e.message}`));
  await page.goto(`${BASE}/templates`, { waitUntil: "networkidle0", timeout: 120_000 });
  const provider = await page.$("form button, button[type=submit]");
  if (provider && !(await page.$("#username"))) {
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), provider.click()]);
  }
  await page.waitForSelector("#username", { timeout: 30_000 });
  await page.type("#username", username);
  await page.type("#password", PASSWORD);
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0", timeout: 120_000 }), page.click("#kc-login")]);
  if (!page.url().endsWith("/templates")) await page.goto(`${BASE}/templates`, { waitUntil: "networkidle0" });
  return { context, page };
}
const api = (page, path, method = "GET", body) =>
  page.evaluate(
    async (path, method, body) => {
      const res = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    path,
    method,
    body
  );
const paginated = (page) => page.waitForFunction(() => Number(document.querySelector("[data-preview-pages]")?.getAttribute("data-preview-pages")) > 0, { timeout: 90_000 });

const slug = `e2e-${Date.now().toString(36)}`;
let templateId = null;
let documentId = null;
const { page } = await signIn("admin-dev");
try {
  check("lists system templates", (await page.$$("[data-template-card]")).length >= 3);
  await shot(page, "db-01-list");

  // Create from the dialog: extend Report.
  await page.click("[data-new-template]");
  await page.waitForSelector("[aria-label='Template name']");
  await page.type("[aria-label='Template name']", "E2E Book Report");
  const slugInput = await page.$("[aria-label=Slug]");
  await slugInput.click({ clickCount: 3 });
  await slugInput.type(slug);
  const reportOption = await page.$$eval("select[aria-label='Base template'] option", (o) => o.find((x) => x.textContent.startsWith("Report v1"))?.value);
  await page.select("select[aria-label='Base template']", reportOption);
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0", timeout: 120_000 }), page.click("[data-create-template]")]);
  templateId = page.url().match(/templates\/([^/?]+)/)?.[1];
  check("creating opens the studio on draft v1", !!templateId && (await page.$eval("[data-status]", (e) => e.textContent)) === "DRAFT");
  await paginated(page);
  check("the new child extends report", (await page.$eval("header", (h) => h.textContent)).includes("extends Report v1"));
  check("a fresh child is valid", (await page.$eval("[data-tab=validation]", (b) => b.textContent.replace(/\D/g, ""))) === "0");

  // Edit: override the h1 size, save with the button.
  await page.click("[data-segmented=mode] [data-value=form]");
  await page.click("[data-section=styles]");
  await page.click("[data-item=h1]");
  const size = await page.$("[data-detail=h1] input[type=number]");
  await size.click({ clickCount: 3 });
  await size.type("28");
  await sleep(200);
  await page.click("[data-save-draft]");
  await page.waitForSelector("[data-studio-message=ok]", { timeout: 15_000 });
  const saved = await api(page, `/api/templates/${templateId}/versions/1`);
  check("saving stores the override in the own spec", saved.body?.spec?.styles?.h1?.size === 28);
  check("…and the flattened spec", saved.body?.flatSpec?.styles?.h1?.size === 28 && saved.body?.flatSpec?.styles?.body !== undefined);
  await shot(page, "db-02-studio");

  // An invalid draft saves but doesn't publish.
  const broken = { ...saved.body.spec, styles: { ...saved.body.spec.styles, bad: { inherit: "missing" } } };
  check("an invalid draft saves", (await api(page, `/api/templates/${templateId}/versions/1`, "PUT", { spec: broken })).status === 200);
  const refused = await api(page, `/api/templates/${templateId}/versions/1/publish`, "POST");
  check("…but doesn't publish", refused.status === 400 && refused.body?.details?.some((d) => d.includes("missing")));
  check("restoring the valid spec", (await api(page, `/api/templates/${templateId}/versions/1`, "PUT", { spec: saved.body.spec })).status === 200);

  // Publish through the dialog.
  await page.reload({ waitUntil: "networkidle0" });
  await page.click("[data-publish]");
  await page.waitForSelector("[data-confirm-publish]");
  await page.click("[data-confirm-publish]");
  await page.waitForFunction(() => document.querySelector("[data-status]")?.textContent === "PUBLISHED", { timeout: 30_000 });
  check("publishing makes v1 published and read-only", !!(await page.$("[data-read-only-banner]")));
  check("published versions can't be saved", (await api(page, `/api/templates/${templateId}/versions/1`, "PUT", { spec: saved.body.spec })).status === 409);

  // The published version is usable for documents.
  const available = await api(page, "/api/templates");
  check("it's offered for new documents", available.body.some((t) => t.templateId === templateId && t.versions.includes(1)));
  const doc = await api(page, "/api/documents", "POST", { templateId, version: 1, title: "E2E studio doc" });
  documentId = doc.body?.id;
  check("a document binds it", doc.status === 201);
  check("a template in use can't be deleted", (await api(page, `/api/templates/${templateId}`, "DELETE")).status === 409);

  // New version, then discard it.
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0", timeout: 120_000 }), page.click("[data-new-version]")]);
  check("New version opens draft v2", page.url().includes("v=2") && (await page.$eval("[data-status]", (e) => e.textContent)) === "DRAFT");
  check("a second draft is refused", (await api(page, `/api/templates/${templateId}/versions`, "POST", {})).status === 409);
  page.once("dialog", (d) => d.accept());
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0", timeout: 120_000 }), page.click("[data-discard]")]);
  const v1 = await api(page, `/api/templates/${templateId}/versions/1`);
  const v2 = await api(page, `/api/templates/${templateId}/versions/2`);
  check("discarding removes only the draft", v1.status === 200 && v2.status === 404);

  // Editors can't author templates.
  const { page: editor } = await signIn("editor-dev");
  check("editors don't get New template", !(await editor.$("[data-new-template]")));
  const denied = await api(editor, "/api/templates", "POST", { name: "Nope", base: { templateId, version: 1 } });
  check("…and the API refuses them", denied.status === 403);
} catch (e) {
  failed++;
  console.log(`FAIL threw: ${e.stack}`);
} finally {
  if (documentId) await api(page, `/api/documents/${documentId}`, "DELETE");
  if (templateId) check("cleanup deletes the unused template", (await api(page, `/api/templates/${templateId}`, "DELETE")).status === 200);
}

for (const e of errors) console.log(`PAGE ERROR ${e}`);
await browser.close();
console.log(failed || errors.length ? `\n${failed} failed, ${errors.length} page errors` : "\nall passed");
process.exit(failed || errors.length ? 1 : 0);
