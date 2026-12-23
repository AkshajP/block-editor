# MVP Plan and Handover

This is the working plan for the MVP, written so a new session can pick it up cold.

**Read these first:**
1. [GOALS.md](GOALS.md): what the product must do. This is the requirements
   document, and every product decision made so far is recorded there.
2. [SCHEMA.md](SCHEMA.md): the normative data model (content, templates, regions,
   resolution, diagnostics). If code and SCHEMA.md disagree, fix one of them; don't
   leave them apart.
3. This file: current state, conventions, how to work in the repo, and what's left.

[RETROSPECTIVE.md](RETROSPECTIVE.md) explains why the architecture looks like this
(content and presentation split; the editor is a view, not the source of truth).

---

## 1. MVP in one paragraph

An author creates a document bound to a template, writes semantic content in a block
editor, and fills in the template's fields. A live preview shows the formatted
document: numbering, captions, cross-references, generated pages (contents, lists of
figures, tables and abbreviations), per-region page numbering, headers, footers and
borders. Exporting a PDF matches the preview, page numbers included. System templates
are seeded JSON; a first template studio (§6, post-MVP, started early) authors
workspace templates.

Target look: [MVP-example-look.png](MVP-example-look.png). The editor and preview panes
are binding, and so is the Outline in the left sidebar. The rest of the sidebar will be
redesigned. Collaboration UI (avatars, author tags, Share, comments) is post-MVP. See
GOALS.md §8.

---

## 2. Current state

**Branches:** phases 0–5 (`mvp/phase-0` … `mvp/phase-5`) are merged into `main`
(fast-forward; 0–3b on 2026-12-19, 4–5 on 2026-12-20), which is ahead of
`origin/main` and not pushed. Start each new phase on its own branch off `main`.

**Health:** `pnpm -r --filter "./packages/*" test` passes (≈345 tests; the three
browser tests in render-pdf run only with `PUPPETEER_EXECUTABLE_PATH` set, see §4),
the web app typechecks, `pnpm --filter @block-editor/web build` succeeds, the 49
editor browser checks and the 42 DB-backed checks pass (plus the template
studio's 81 harness checks and 20 DB-backed checks, `e2e:studio`, `e2e:studio:db`), PDF and snapshot
steps included (§4). **Section levels** (§6) changed `thesis@1`: reset and
re-seed the dev DB (§4) so the published thesis has `levels`.

| Area | State |
|---|---|
| `packages/doc-model` | **Done.** Content model: blocks, inlines (incl. `abbr`), `ContentDoc { schemaVersion: 1, regions }`, `attrs.slot` (locked skeleton), Zod schemas, tree validation (`ALLOWED_CHILDREN`, `BLOCK_TYPES`), predicates (`matchesPredicate`, `depthOf`), canonical JSON plus hashing (`jsonHash`, `contentHash`), `normalize`. |
| `packages/macros` | **Done.** Generated-page macros: `toc`, `listOfFigures`, `listOfTables`, `abbreviations`. A registry plus a `defineMacro` contract (§5). |
| `packages/template` | **Done.** `TemplateSpec` (regions, fields, counters, styles, `blocks`/`refs` rules, generated pages, authoring palette), Zod, `flattenTemplate` (extends chain), `validateTemplateForPublish`, rule-key lookup (`resolveRule`), authoring helpers (`paletteOf`, `createBlock`, `missingParts`, `stripMarks`…), the locked skeleton (`provisionSkeleton`, `skeletonProblems`, `validateSkeleton`), section levels (`sectionItemAt`, `typeSections`, `sectionTypeChanges`, `validateLevels`), field value checks (`validateFieldValues`, `keepValidFieldValues`). Templates: `CORE_BASE` (`core-base@1`), `THESIS_V1` (with a skeleton; Chapter at level 1 of the main matter), `REPORT_V1`. |
| `packages/resolver` | **Done.** Pass 1: `resolve(content, fieldValues, flatSpec) → ResolveResult` (pure; counters, labels, refs, styles, authoring checks, computed fields, generated pages, regions, template lines and field tables, page setup). Pass 2 helpers, also pure: `computePageMap(regions, layout)`, `applyPageMap(result, map)`, `samePageMap`. `rehomeContent` makes the region remap permanent for a template switch. It never throws; problems are `diagnostics`. |
| `packages/fonts` | **Done.** The closed set of template fonts, bundled from Fontsource (OFL-1.1): Source Serif 4, Source Sans 3, Source Code Pro; regular/bold × upright/italic, latin + latin-ext. Pure registry (`FONT_FAMILIES`, `facesFor`, `fontFaceCss`) plus `./node` (`readFontFile`, `fontDataUrl`, `FONTS_VERSION`). |
| `packages/render-dom` | **Done for the MVP.** `DocumentView` renders regions (template lines, field tables), blocks, labels, refs, abbreviations and generated pages. `styleToCss` is the only template-style→CSS mapping. **`@block-editor/render-dom/paged`** is the one paged pipeline: `renderPagedHtml` (page CSS, reset, borders, running bands, in-page runtime), `paginate` (the pass-2 loop), `createIframeLayout` (the live preview's host). Declares `@font-face` for the bundled families the document uses. Images: `assetUrl` (option of `renderPagedHtml`/`createIframeLayout`, `AssetContext` for `DocumentView`) maps an asset id to a URL; figures without one show a placeholder; `usedAssets(result)` lists what a document shows. Watermarks: a `<template data-watermark-for>` per region, stamped onto each page's sheet by the runtime. |
| `packages/render-pdf` | **Done.** `renderToPdf(pass1, { loadAsset? })` runs `paginate` in Puppeteer on the same paged HTML, then prints, with fonts and uploaded images embedded as data URLs (it waits for watermark images before printing); returns bytes, `engineVersion` (Paged.js, font package and Chromium versions), the final result and the page map. Ships the Paged.js polyfill (`pagedPolyfillSource`). Routes load its **bundled** entry `@block-editor/render-pdf/node` (esbuild, `pnpm build`/`dev`). |
| `packages/db` | Prisma schema for documents, template versions, checkpoints, snapshots (incl. `macroSet`, `resolvedHash`) and assets. Migrations: init, the template-immutability trigger, the snapshot macro set. The seed creates permissions/roles, dev users, a dev workspace, the published system templates `core-base@1`, `thesis@1` and `report@1`, the dev document (core-base), a dev "System Design Report" document (report@1, sample content) and a provisioned "Dev Thesis" (thesis@1). |
| `packages/storage` | **Done.** The object store behind uploaded images and snapshot PDFs: a `BlobStore` (`put`/`get`/`delete` by key) over the S3 API (`s3Store`, `@aws-sdk/client-s3`; MinIO in development), configured by `S3_*` env (`storeFromEnv`, shared `blobStore()`), plus `memoryStore` for tests. Node-only. |
| `packages/auth`, `packages/authz` | Done (NextAuth + Keycloak; policy-based permissions). |
| `packages/collab-server` | **Legacy.** The old Yjs/Lexical WebSocket server. It isn't wired to the new content model. Collaboration is post-MVP; leave it alone. |
| `packages/lexical-adapter` | **Done.** Pure `contentToLexical` / `lexicalToContent` over Lexical's serialized JSON (types in `serialized.ts`); `canonicalInlines`; `blockToNodes` for inserting. |
| `apps/web` | API routes: `/api/templates` (GET: published versions the user may use), `/api/documents` (create with `{ templateId, version }`, default the latest `core-base`; provisions the skeleton in the same transaction), `/[id]` (PATCH; DELETE), `/[id]/content` (GET; PUT with optimistic `expectedContentVersion`, refuses skeleton breaks), `/[id]/template` (PUT: switch, with `dryRun`), `/[id]/fields` (PUT, type-checked), `/[id]/resolve`, `/[id]/pdf`, snapshots (create/list/get/restore; record `resolverVersion`, `macroSet`, `resolvedHash`; the PDF artifact records `engineVersion` and `pageCount`), members, blocklist; `POST /api/assets` (multipart image + `documentId` or `templateId`; write access; sniffed PNG/JPEG/GIF/WebP, ≤ 10 MB; stored in the object store at `assets/<workspaceId>/<sha256>`, deduped per workspace, ids `ast_…`; snapshot PDFs at `snapshots/<uuid>.pdf`; storage failures answer 503) and `GET /api/assets/[id]` (workspace members; immutable cache) (`src/lib/assets.ts`; the browser side is `src/lib/assetClient.ts`, which keeps uploads in the page in the dev harnesses); the PDF and snapshot routes embed the document workspace's assets; `/vendor/paged.polyfill.js` and `/vendor/fonts/[file]` serve the polyfill and the bundled fonts to the preview (public; outside the auth proxy). The dashboard's New Document dialog picks the template (`components/TemplatePicker.tsx`). `app/documents/[id]/page.tsx` is **the editor** (`src/editor/DocumentEditor.tsx`, read-only without write permission; Change template in the header; click the document name to rename it via `PATCH /api/documents/[id]` when `DocumentPolicy.canRename` allows, `src/editor/DocumentTitle.tsx`). `app/dev/editor` is a development-only harness over fixture data (`?template=report|thesis|base`), provisioned like a new document. **Template studio** (`src/templates/`): `/templates` lists templates and creates workspace ones (extend or copy a published version; draft v1); `/templates/[id]?v=N` edits a draft (read-only for published and system versions); `/dev/templates?template=report|thesis|core-base` is a no-DB harness. Routes: `POST /api/templates`, `/api/templates/[id]` (PATCH name/description; DELETE when unused), `/[id]/versions` (POST: new draft, one at a time), `/[id]/versions/[v]` (GET; PUT draft spec; DELETE draft), `/[id]/versions/[v]/publish`. |

---

## 3. Settled semantics and conventions

Tests and golden files depend on these. Don't relitigate them without a reason, and if
you change one, update SCHEMA.md and this list.

### Product rules (from GOALS.md)
- **The template owns every visual and print decision.** Content holds no fonts,
  sizes, layout, page breaks, widths or placement. Only inline text marks (bold,
  italic, underline, strike, code, sup, sub, link, lang) are author-owned, and a
  template may restrict them per block. Template-generated text, such as
  "Chapter 1" or a caption number, is never editable.
- **No backward-compatibility layers while pre-production.** Change the single current
  shape in place, and reset dev data. Keep the version fields (`schemaVersion`,
  `specVersion`), template-version pinning and published-version immutability, so
  migrations have a hook later.

### Resolver semantics
- **Counters:** `startAt` is the first displayed value. A counter starts at
  `startAt - 1` and increments on matching blocks. `resetBy` resets dependants
  transitively. Counters run across regions in template order and aren't reset
  between regions.
- **Depth** means section nesting depth, counting from 1. A non-section block carries
  the depth of its enclosing section (0 if there isn't one).
- **Numbered vs unnumbered.** A block is numbered when its rule's `numbering.counter`
  advanced on that block. Without `numbering`, `attrs.numbered !== false` decides.
  Unnumbered blocks get no label, and generated entries use `entries[d].unnumbered`
  for them.
- **Rule keys** are `type[#variant][@region][.depth]`, where depth applies to sections
  only. Every matching rule merges, from general to specific:

  ```
  type, type@r, type.d, type@r.d, type#v, type#v@r, type#v.d, type#v@r.d
  ```

  Objects merge key by key, and arrays replace. Generated pages use `generated` /
  `generated#<pageId>`.
- **Runs:**
  - A run's `style` is relative to the block's style; renderers cascade it.
  - Adjacent runs merge only when their style and marks are equal.
  - `pageNumber` runs are placeholders (`text: ""`) and never merge.
- **Refs:** formatted with `refs[type…][display]`. If there's no format, the fallback
  is the target's `number`, then its `label.text`, then `??`. A missing target gives
  `??` and an `UNRESOLVED_REF` error. `display: "page"` adds the target to
  `pageRefsPending`.
- **Authoring:**
  - A palette entry matches a block by (base type, variant). A section's
    variant isn't stored: it comes from its template region's `levels` at its
    depth (see Section levels below).
  - Empty required parts are `REQUIRED_MISSING` errors.
  - Disallowed marks are stripped before labels, macros and renderers see them
    (`MARK_NOT_ALLOWED`).
  - Templates without `authoring` apply no checks.
  - Field blocks are governed by `template.fields`, not the palette.
- **Regions:**
  - Content regions the template doesn't declare move to the region with the same
    recorded `role` (or the role their id names), else to the last content region.
    Content is never dropped (`REGION_REMAPPED`).
  - Blocks in template regions are ignored (`TEMPLATE_REGION_CONTENT`).
  - `topLevel` is enforced as a warning.
  - An author's `pageStart` override is parsed in the region's numeral style. Digits
    always work; roman for roman regions; letters for alpha regions; decimal regions
    also accept roman. Bad input produces `INVALID_PAGE_START`.
- **Generated pages:**
  - placed after their region's content by `place.order`, unless a `GeneratedBlock`
    with that id pins them;
  - entries come from the macro and are formatted with `entries[depth]`;
  - a missing depth format leaves those entries out (`MISSING_ENTRY_FORMAT`).
- **Computed fields** are evaluated before the main walk:
  - functions: `count`, `wordCount`, `concat`, `max`/`min`, `formatDate`;
  - **word count:** a block's own text plus its title; an abbreviation counts as its
    short form and a ref as one word; footnotes are excluded; a word is a token with
    a letter or digit;
  - date fields with a `format` display formatted, while `ResolveResult.fields` keeps
    the raw value;
  - the formatter uses English month names and no `Date` object, so no locale or
    clock leaks in.
- **Page numbers (pass 2):**
  - `computePageMap`: a region's numbering starts on its first page at `start`
    (template or author override) or, for `"continue"`, one past the last number
    shown before it (1 if none). **Unnumbered regions don't count** towards
    "continue". A blank page inserted for a right-hand start belongs to the region
    before it, counts, and shows no number. A page's region is the region whose
    content is on it.
  - `applyPageMap` fills generated entries' `pages` and `display: "page"` refs
    (their runs carry a `pageNumber` placeholder for the target's page; format
    with `refs.*.page`, e.g. `p. {pageNumber}`), drops `PAGE_REF_PENDING`, and
    shows `??` for targets missing from the layout. Running header/footer
    placeholders are filled per page by the renderer from `map.pages`.
  - `paginate` repeats layout until the map is stable, at most 3 layouts, then
    `PAGE_MAP_UNSTABLE`. One layout when nothing is pending.
- **Section levels** (SCHEMA.md §3.9): a section's type (which section
  palette entry it is: its variant, rules, numbering, marks) comes from where
  it sits, never from the content: `RegionSpec.levels[depth - 1]`, else the
  plain section entry. `typeSections` stamps the variant after region layout,
  before anything reads it. Content stores no section variant (the schema
  drops it, the adapter never writes it). Template switches keep depths, so a
  different level map changes what sections are; the switch review says so.
- **Locked skeleton** (SCHEMA.md §3.8): `TemplateSpec.skeleton` entries
  (slot, region, palette key, optional fixed title) become blocks carrying
  `attrs.slot`.
  - Provisioned server-side at creation and on a template switch, in skeleton
    order; a same-kind, same-title unslotted block is adopted, not duplicated.
  - Locked = can't delete, retype, or change a fixed title; content and
    position are free. `PUT /content` refuses breaks (400 `locked structure`).
  - A slot the template doesn't declare is an ordinary block.
- **Template binding:** a document binds a `PUBLISHED` version from the
  system or its workspace. A switch (`PUT /[id]/template`, needs write and
  `template.apply`) runs `rehomeContent` (blocks in regions the new template
  lacks or makes `kind: "template"` move by role, never dropped), provisions
  the skeleton, keeps only field values that fit (`keepValidFieldValues`), and
  bumps `contentVersion`; it takes `expectedContentVersion` (409 when stale)
  and `dryRun`.
- **Field values** are checked on save (`validateFieldValues`): declared,
  non-computed, and the right type (`date` is a calendar `YYYY-MM-DD`).
  Missing required fields aren't save errors.
- **Snapshots** record `resolverVersion`, `macroSet` (registered macro names,
  sorted) and `resolvedHash = jsonHash({ contentHash, templateHash,
  fieldValuesHash, resolverVersion, macroSet })`.
- **Lines:** template-owned `lines` are runs or a `fieldTable` (rows of field
  label and displayed value). A content region's `lines` print before its blocks
  (a title block).
- **Generated entries:** an `unnumbered` format without its own style keeps the
  entry's `style`.
- **Purity:** no I/O, clock or ambient locale in `resolver`/`macros`. They must never
  depend on `react`, `lexical`, `yjs` or the DOM (`macros/src/registry.test.ts`
  enforces this for macros).

### Rendering
- **One paged pipeline.** The PDF and the preview render the same
  `renderPagedHtml` output, paginated by **Paged.js 0.4.3** in Chromium: Puppeteer
  for the PDF, a same-origin iframe for the preview. Never add a second path.
- **No presentation in renderers.** A CSS reset removes browser defaults; the only
  other CSS is `styleToCss` output and documented layout mechanics (dot leaders,
  link reset, running band layout, page breaks, preserved spaces in template
  literals, no re-indent on a continued paragraph). `paged.test.tsx` fails on any
  other inline declaration — extend its allowlist only for a new *mechanic*.
- **Breaks.** Template page breaks are inline `break-before`/`break-after`; the
  runtime turns them into Paged.js `data-break-*` attributes before it paginates
  (Paged.js reads breaks only from stylesheet rules). `recto` maps to `right`.
- **Frames.** A figure's or table's `style` styles the caption; `frameStyle` styles
  the figure box or the table.
- **Fonts** are a closed, bundled set (`@block-editor/fonts`); publish rejects any
  other `StyleSpec.font`. The paged HTML declares every face of each family the
  document uses (served files in the preview, data URLs in the PDF), and Paged.js
  loads them all before layout, so pagination never runs on fallback metrics.
  To add a family: a Fontsource package in `packages/fonts` and one
  `FONT_FAMILIES` entry.
- **Running bands** are cloned per page from `<template data-band>` into the
  page margins by the runtime; only `[data-band] [data-page-number]` spans change
  per page.
- **Watermarks** (`TemplateSpec.watermark`, `RegionSpec.watermark`: own,
  `null` = none, absent = the document's) are a stack of `items` (text with
  its own style, or an image), each with position on the text area, offset,
  angle, opacity and layer, painted in order. They're cloned per non-blank
  page from `<template data-watermark-for>` into `.pagedjs_sheet`, which
  gets a stacking context so `layer: "behind"` (`z-index: -1`) sits on the
  paper under the text; `[data-watermark]` is the text area (mirrored on
  facing left pages). `watermarkItemCss` is the one placement mapping.
- **Images** are referenced by `assetId` and resolved to URLs only at render
  time (`assetUrl`): served URLs in the preview, data URLs in the PDF. Content
  and specs never hold URLs.

### Editor
- **The content model is the truth; the editor is a view.** Each region editor
  is uncontrolled: it starts from the region's blocks and reports blocks back via
  `lexicalToContent`. Nothing else reads Lexical state.
- **Mapping:**
  - **Sections** are flat headings, h1–h6 by depth. On the way back they re-nest
    by level: content up to the next heading at the same or a shallower level. A
    skipped level (h1 → h3) nests one deeper. What a heading is comes from its
    re-nested depth and its region (`EditorPlace = { spec, region }`; the
    toolbar, block menu, mark guard and skeleton guard all take one), not
    from node state.
  - **Paragraphs, lists and quotes** are Lexical's own nodes. Each quote paragraph
    is a quote node; consecutive ones with the same id are one quote.
  - **Figures, tables, equations, code, fields and generated pages** are
    decorators holding the whole block in NodeState `$.block`.
  - **Refs, abbreviations and footnotes** are inline decorators (`$.inline`).
  - **Marks** use Lexical's format bits; links use LinkNode; `lang` is NodeState.
- **Identity:** every block node carries `$.meta = { id, attrs, paragraphId?,
  rest? }`. `rest` keeps children the editor doesn't show in place, so the round
  trip is lossless.
  - `BlockIdsPlugin` stamps ids as nodes appear and re-ids pasted copies.
  - Ids stay stable while typing, so diagnostics and the Outline map to elements.
  - An empty paragraph stays anonymous and isn't saved until it holds text.
- **Placement:** a generated page closes all open sections (it can only sit at a
  region's top level).
- **Lexical's root is never empty:** an empty region starts with one unsaved
  empty paragraph.
- **Skeleton guard:** `SkeletonGuardPlugin` compares locked blocks before
  and after each update against the template; if an intact locked block was
  deleted, retyped or retitled, it restores the previous state (a
  history-merge, deferred to a microtask) and reports it through
  `onRestored`, since `OnChangePlugin` skips history-merge updates. Don't
  make `OnChangePlugin` report history-merge updates: the initial load is
  one, and it would autosave every document on open. Locked blocks carry
  `data-locked`; pasted copies lose `slot`.
- **NodeState reads** happen only inside `editor.read()` / `update()`. Decorator
  hosts read their node's state that way, and React state updaters must not call
  `$` functions.

### Code conventions
- Each package exports raw TS (`main: ./src/index.ts`). Tests use Vitest, next to the
  source (`*.test.ts`).
- Vitest doesn't typecheck, so also typecheck test files, e.g.
  `npx tsc --noEmit --strict --esModuleInterop --skipLibCheck --target es2022 --moduleResolution bundler --module esnext src/*.test.ts`.
- **Golden files** live in `packages/resolver/src/__golden__/`. After an intentional
  output change, run `npx vitest run -u` in `packages/resolver` and **review the diff**
  before committing. Bump `RESOLVER_VERSION` (`resolver/src/resolve.ts`, now `0.9.0`)
  whenever output changes for the same input.
- Diagnostics are a closed union (`resolver/src/types.ts` `DiagnosticCode`). Add new
  codes there and in SCHEMA.md §5.
- Commit messages: a summary line, then a body of bullets per package.

---

## 4. Working in the repo

```bash
pnpm install
pnpm docker:up                                   # Postgres 16 (+ PgAdmin, Keycloak, MinIO)
pnpm --filter @block-editor/db db:generate       # Prisma client (needed for typecheck)
pnpm -r --filter "./packages/*" test             # all package tests
(cd apps/web && npx tsc --noEmit)                # web typecheck
pnpm --filter @block-editor/render-pdf build     # bundle render-pdf for routes (dev: watch)
pnpm --filter @block-editor/web build            # web build (builds packages first via turbo when run as `pnpm build`)
pnpm dev                                         # everything; render-pdf's `dev` keeps its bundle fresh
PUPPETEER_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  pnpm dev                                       # …with working PDF/snapshot routes

# Editor browser checks: against a running `pnpm dev`, via the /dev/editor harness
PUPPETEER_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  pnpm --filter @block-editor/web e2e                 # BASE=http://localhost:3000 by default

# Saving against Postgres + Keycloak (dev realm users, password "password")
PUPPETEER_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  pnpm --filter @block-editor/web e2e:db

# Browser tests (PDF pipeline, preview == PDF): point Puppeteer at a Chromium
PUPPETEER_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  pnpm --filter @block-editor/render-pdf test
```

**Object storage.** MinIO (S3 API on `:9000`, console on `:9001`,
`minioadmin`/`minioadmin`) holds uploaded images and snapshot PDFs in the
private bucket `block-editor`, created on first use (`S3_CREATE_BUCKET`).
The app reads `S3_*` from `apps/web/.env` (see `.env.example`); production
points the same variables at S3/R2/GCS. The live storage test:
`S3_ENDPOINT=http://localhost:9000 S3_ACCESS_KEY_ID=minioadmin S3_SECRET_ACCESS_KEY=minioadmin pnpm --filter @block-editor/storage test`.
Resetting the dev DB leaves objects behind; empty the bucket in the console
(or `docker compose down -v` for everything).

**Database setup and reset.** The human runs these; they're destructive or touch
shared state.

```bash
cd packages/db && npx prisma migrate reset --force --skip-seed   # wipes the dev DB; applies all migrations, trigger included
cd packages/db && pnpm db:seed                                     # idempotent
```

**A dev DB seeded before Phase 5 must be reset:** `thesis@1` gained a skeleton,
and there are two new migrations (the immutability trigger, `snapshots.macro_set`).
**So must one seeded before section levels:** `thesis@1` gained `levels`
(Chapter at level 1 of the main matter), and stored section variants are
dropped.
Published template versions are immutable (DB trigger), so old rows can't be
updated in place. Restart `pnpm dev` after regenerating the Prisma client, and
after running `next build` alongside it (otherwise the dev server reloads every
page once after it loads, which breaks the browser checks).

**Gotchas:**
- **MinIO images.** Upstream stopped publishing `minio/minio` images
  (Docker Hub and Quay); compose pins the maintained community build
  `pgsty/minio` (same server and `mc`). Any S3-compatible store works.
- **Storage before this change** was local disk (`apps/web/.data/assets`,
  `snapshots/.storage/pdfs`); those files and the rows pointing at them are
  stale dev data. Re-uploading the same image repoints its row.
- **Node-only packages in routes.** `serverExternalPackages` doesn't work for pnpm
  workspace packages (their realpath is outside `node_modules`), and Node can't load
  a workspace package's TS/TSX sources. So `render-pdf` is bundled with esbuild to
  `dist/index.mjs` (exported as `@block-editor/render-pdf/node`) and routes load it
  through `apps/web/src/lib/renderPdf.ts`, a `webpackIgnore`/`turbopackIgnore`
  dynamic import. Before Phase 3b the routes imported the raw sources and failed at
  runtime. Follow the same pattern for any other Node-only package.
- **Puppeteer and Chromium.** Puppeteer's own Chrome download isn't installed here;
  set `PUPPETEER_EXECUTABLE_PATH` (the PDF routes need it too). Each pagination
  pass uses a **fresh page**: `setContent` keeps the window, so a previous pass's
  layout would still be readable.
- **Paged.js** drops `@media screen` rules from the sheets it processes; screen-only
  preview chrome lives in a `<style data-pagedjs-ignore>`. It also resolves
  stylesheet `url()`s against the document URL, which is `about:srcdoc` in the
  preview iframe, so `createIframeLayout` makes font URLs absolute.
- If the Next build fails fetching Google Fonts with a TLS error, build with
  `NEXT_TURBOPACK_EXPERIMENTAL_USE_SYSTEM_TLS_CERTS=1`.
- `packages/db` doesn't typecheck until the Prisma client is generated.
- **Postgres `jsonb` reorders object keys** (shorter keys first), so stored
  content and field values come back in a different key order. Compare
  parsed values, never key order.
- Its `tsconfig` excludes `prisma/`, so typecheck `prisma/seed.ts` explicitly when you
  change it.
- `packages/template/src/flatten.test.ts` has two strict-typecheck errors that predate
  this work. They're harmless at runtime; fix them if you're nearby.
- **Template changes and seeding:** `CORE_BASE`, `THESIS_V1` and `REPORT_V1` are
  seeded as published `@1` versions. If you change one after seeding, either reset
  the dev DB (pre-production) or publish it as a new version.

**Keep docs in step:** update §2 and §3 here, GOALS.md (if a requirement is clarified),
and SCHEMA.md (if a shape changes) before you finish.

---

## 5. Macros (generated pages): how to extend

A **macro** is a named generated-page kind a template can turn on, such as a table of
contents or a list of figures, tables or abbreviations. The macro decides **what** is
collected; the template decides **whether** it appears, where, with which options, and
**how** each entry looks.

- **Contract:** `packages/macros/src/defineMacro.ts`, with `name`, `label`, `options`
  (Zod, `.strict()`, with defaults), `entryFields` (allowed `self.*`), `maxDepth`,
  `reads`, and a pure `collect(ctx, options) → MacroEntry[]`.
- **Entries:**
  - `{ depth, targetId, fields, counters, pageTargets }`;
  - the resolver formats them with the template's `entries[depth]` runs;
  - `pageTargets` lists the blocks whose page numbers pass 2 must fill in.
- **Scope options** shared by block-collecting macros: `regions` (ids) or `roles`.
- **To add a macro:**
  1. Create `builtins/<name>.ts` with `defineMacro`.
  2. Add it to `registry.ts`.
  3. Add `builtins/<name>.test.ts`, using `__tests__/fixture.ts`.
  4. Bump `RESOLVER_VERSION`.
  5. If it reads a new inline atom, add the atom to doc-model and to `AtomTypes`.

  Template validation, resolution and rendering need no changes.
- **Candidates later:** list of equations, glossary, index, bibliography, list of code
  listings.

---

## 6. Remaining work

Each phase ends with tests green, the web build passing, and §2/§3 updated.

### Phase 3b: paged rendering and PDF with page numbers (done)

Built: page setup from the template (size, margins, mirrored on facing pages);
per-region borders, running headers/footers and numbering; one paged HTML
pipeline (Paged.js) for the PDF and the preview; pass 2 (`computePageMap`,
`applyPageMap`, `paginate`); the CSS reset and the no-stray-CSS test; print
properties in `StyleSpec` (`background`, `border*`, `padding`, `width`, `bullet`,
`listNumber`) and `frameStyle`; template field tables and title blocks; PDF
artifacts with `engineVersion` and `pageCount`; `thesis@1` and `report@1` seeded.

**Acceptance, verified** by `render-pdf`'s browser tests on a multi-page
`REPORT_V1` document:
- cover unnumbered with no border or footer; prelims i, ii, iii with the italic
  footer; main from 1 with the border; end continues main;
- contents entries and a page ref show the pages their targets land on;
- the preview iframe and the PDF produce identical page maps.

Fonts are bundled and embedded (`@block-editor/fonts`): the PDF test checks every
embedded font is Source Serif 4, and the preview test that all faces load
before layout.

**Left over from 3b:**
- The preview page hasn't been exercised against a seeded DB in a logged-in
  browser; the iframe pipeline it uses is covered by `preview.test.ts`.

### Phase 4: editor as a view over the model (single-user) (done)

Built:
- **`packages/lexical-adapter`** (pure JSON, no DOM): `contentToLexical` /
  `lexicalToContent`, the only crossing point. Round-trip tests cover every block
  type, mark and atom, plus 300 seeded random documents.
- **The editor** (`apps/web/src/editor/`), neutral chrome, one Lexical editor per
  content region:
  - template-driven toolbar (lucide icons), a searchable “+” insert menu
    (`InsertMenu`, cmdk) and “/” menu (`paletteOf` + `createBlock`);
  - mark buttons and shortcuts follow `allowedMarks`, and pasted formatting is
    stripped;
  - cards for figures, tables, equations, code, fields and generated pages;
  - chips with popovers for refs, abbreviations and footnotes;
  - a drag handle per block; clicking it opens the block menu (move up/down,
    change text block type, delete; locked blocks can't be deleted or retyped)
    under the block, which stays highlighted (`data-block-selected`) while the
    menu is open.
    Fields bound to `template.fields` and per-region first-page
    inputs live in the sidebar's Details tab (badge = fields to fill in);
  - only content regions get an editor, separated by a light dashed divider;
    template regions aren't editable and don't appear in the editor.
- **Layout per the mockup:**
  - the sidebar's Outline tab lists every region in template order with its
    sections (resolved numbering); template regions are listed but disabled.
    Clicking a region or section scrolls the editor (to the top) and the preview;
    scrolling the editor bolds the region and section in view (scroll spy in
    `DocumentEditor`);
  - the editor in the centre;
  - the paged preview on the right, re-resolved in the browser (Live/Paused, zoom,
    fullscreen, issue list, PDF download); a header toggle hides it (unmounting the
    pagination; remembered in `localStorage`), and the PDF button moves to the header;
  - inline diagnostics on blocks and in cards.
- **Saving:** a debounced autosave through `PUT /content` with
  `expectedContentVersion`, and a reload prompt on 409. A new `PUT /fields` checks
  keys and refuses computed fields.
- **Tests:** `apps/web/e2e/editor.e2e.mjs` runs 21 browser checks against the dev
  harness (§4).

**Verified against the dev stack** (Postgres + Keycloak, `e2e/persistence.e2e.mjs`,
18 checks):
- autosave and the version bump;
- the fields card saves, and `PUT /fields` rejects unknown keys;
- a reload shows the saved content and fields;
- a second tab's save makes the first tab's next save a 409 with the reload prompt,
  never a silent overwrite;
- a viewer gets a read-only editor and a 403 on save.

The script restores the document afterwards.

**Left over from 4:**
- **The PDF routes need the server started with `PUPPETEER_EXECUTABLE_PATH`.**
  Without it they answer 503 with that instruction (they used to give an empty
  500); the persistence script then skips the PDF step. (Fixed in Phase 5:
  Turbo had been filtering the variable out of `pnpm dev`.)
- Drag-and-drop reordering is wired (Lexical's experimental plugin) but only the
  handle is checked, not a drag.
- Card text (captions, table cells, footnotes) is plain-text editing; existing
  marks survive only while that text is unchanged.
- `lang` marks round-trip but have no UI.

### Phase 5: template binding and polish (done)

Built:
- **Choosing a template:** a New Document dialog lists the published versions
  the user may use (`GET /api/templates`); creation binds the chosen one.
- **Switching:** Change template in the editor header. It saves pending
  edits, shows a dry run (content that moves, required sections added or
  adopted, fields cleared), then switches and reloads. Content moves by role
  (`rehomeContent`); nothing is dropped.
- **Locked skeletons:** `TemplateSpec.skeleton`, provisioned server-side at
  creation (same transaction) and on a switch; `THESIS_V1` provisions a
  locked Abstract and Acknowledgements. The editor undoes edits that delete,
  retype or retitle them and says why; `PUT /content` refuses them.
- **Field values** are type-checked on save; errors show on the field and
  hold back only the fields save.
- **Snapshots** record `macroSet` and `resolvedHash` (with `resolverVersion`).
- **The immutability trigger** is a Prisma migration (idempotent); the manual
  SQL file is gone.
- `DELETE /api/documents/[id]` (creator with `document.delete`, or
  `document.manage_all`).
- Fixed on the way: `turbo.json` passes `PUPPETEER_EXECUTABLE_PATH` through
  to `dev` (Turbo's strict env mode dropped it, so the PDF routes always
  answered 503 under `pnpm dev`); an edit typed back to the saved value no
  longer leaves the editor "Unsaved" forever.

**Tests:** template (skeleton, fields), resolver (`rehomeContent`) and
lexical-adapter (slots round-trip) unit tests; 8 new editor browser checks
(the skeleton guard on the thesis harness); `e2e:db` adds 16 checks:
creating from the dialog with provisioning, refused skeleton breaks, field
type errors, a switch through the editor and back, a stale switch (409), a
snapshot's macro set and hash, and cleanup.

**Left over from 5:**
- Template-region content moved by a switch to a content region lands after
  that region's own blocks; there's no UI to move it back.
- Locked blocks can be moved anywhere in their region; a template can't
  require an order.
- Snapshot restore doesn't re-check the skeleton (a snapshot's content
  matched its own template when taken).
- A switch drops field values the new template lacks; only a snapshot keeps
  them.

### Section levels: a section's type comes from where it sits (done)

The problem: a thesis Chapter is a section at H1, and so was any stray
"Heading" inserted at H1, so it took a place beside the chapters in the
contents with a top-level number ("3"), not "1.1". Fixed by making the type
of a section a function of its level, per template region, instead of
something stored (SCHEMA.md §3.9).

Built:
- **Template:** `RegionSpec.levels` (section palette keys from level 1;
  deeper levels are the plain section entry). `THESIS_V1`'s main matter is
  `levels: ["chapter"]`; prelims and end matter stay plain. Helpers in
  `template/src/levels.ts`: `sectionItemAt` / `sectionVariantAt`,
  `typeSections` (stamps variants by position), `sectionTypeChanges` (for
  the switch review), `validateLevels` (publish). `createBlock` no longer
  writes a variant onto sections; skeleton matching and validation use the
  level's type (a locked section is what its region's level 1 is). The JSON
  schema completes `levels` from section palette keys; the studio's region
  form has a "Section levels" control (ordered chips) and the overrides
  table lists it.
- **Content:** `SectionBlock.attrs.variant` is gone (schema strips it); the
  adapter never writes one.
- **Resolver:** `typeSections` runs right after layout, so counters
  (`where: { variant: "chapter" }`), rules (`section#chapter`), palette
  matching, computed fields and macros are unchanged. `RESOLVER_VERSION`
  0.9.0. Under `core-base`, thesis chapters are now plain headings (no more
  `NOT_IN_PALETTE`).
- **Editor** (`blocks.ts`): `$sectionItem` (type from re-nested depth and
  region), `$canInsert` / `$canRetype` / `$levelsKeepingType`, and level
  placement (`sectionLevelFor`: sibling of the current section, else a
  child, else shallower; `null` when no depth in reach is that entry):
  - the "+" menu greys out what can't go at the caret, and "/" hides it
    (a Chapter in the prelims; a Heading before the first Chapter);
  - the toolbar's Block type shows the level's type ("Chapter" for an H1
    in the main matter), disables types that can't go there, and changing
    type moves the heading to that type's level; H1–H4 only allow levels
    that keep the type;
  - the block menu's Change block type does the same.
- **Template switch:** the dry run reports `retypedSections` ("2 Chapters
  become Parts: this template reads heading levels differently"), shown in
  the review.

**Tests:** `template/src/levels.test.ts` (11), skeleton (moved slot retyped
by its level), resolver (`authoring.test.ts`: a stray top-level section is
"Chapter 2", its subsection "1.1"; goldens reviewed), doc-model and adapter
(no stored section variant), 9 new editor browser checks (what "+" offers in
prelims vs main, Block type shows Chapter/Heading, H1 disabled for a
Heading, paragraph → Heading nests as 1.1, Heading → Chapter goes to H1),
1 studio check.

**Left over:**
- **No automatic level shift on a switch.** Adding Part above Chapter turns
  chapters into Parts; the review says so, but can't yet "keep chapters as
  chapters" by wrapping them in one Part (a pure wrap/unwrap transform in
  `resolver`, plus a choice in `ChangeTemplate.tsx`).
- **Changing a heading's level moves only that heading.** Its subsections
  re-nest under whatever comes before them (true before this change too);
  promoting or demoting a Chapter should probably carry its subsections.
- **Numbering and contents formats are keyed by depth** (`section1`,
  `entries["1"]`). A template that adds Part above Chapter must restate them
  for the new depths; keying them by section type would make that a
  template-only change.
- One section type per level per region: chapters interleaved with
  differently styled "interludes" need an attribute, not a type.
- A pasted H1 in the main matter becomes a Chapter (usually right).

### Template studio (post-MVP, started early; not merged)

Built (`apps/web/src/templates/`, server helpers in `src/lib/templateStudio.ts`),
inspired by [template-authoring-ui.png](template-authoring-ui.png):
- **Images in the template:** an image line (`{ image: { assetId, width? }, style? }`,
  width a % of the text width) puts a logo or crest in a cover's or title
  block's flow. Visual: Insert › Image uploads and inserts it after the
  selected line with a style of its own (`coverImage`, …, centred and
  spaced); Home aligns and spaces it, a contextual Image tab sets its size
  (presets and a slider) and replaces it. Form: "+ Image" in a region's Lines
  tab. Rendered inline-block inside the line (`[data-line-image]`), with a
  placeholder before upload; the PDF embeds it.
- **Watermarks** in all three modes, built like blocks. One panel
  (`WatermarkSections`) lists the whole document and every section with what
  each shows (the document's, none here, or its own) and edits the selected
  one as item cards: "Add text", "Add image", and styles (diagonal text,
  text across the top, logo in the centre, logo with text over it, corner
  logo); each card has its text style (font, size, bold, italic, colour),
  image width, a 3 × 3 position picker, nudge, angle, opacity and layer, and
  moves up or down the paint order. "Copy to other sections"
  (`copyWatermark`). It's the Visual mode's Layout › Watermark dialog and the
  Watermarks group in Form's Page Setup (regions also keep a Watermark tab).
  On the canvas, watermark items are selectable: the Home ribbon formats
  text items through their style (a `watermark` `StyleRef`, so styles are
  automatic: `watermark`, `prelimsWatermark`, …), a contextual Watermark tab
  sets position, angle, opacity, layer and stacking, and Delete / Alt+↑↓
  work. Section labels say which watermark applies. Model:
  `addWatermarkItem`, `updateWatermarkItem`, `moveWatermarkItem`,
  `removeWatermarkItem` (an emptied section stays `null`, not the
  document's). Images upload to the template's workspace (`POST /api/assets`
  with `templateId`).
- **Model:** a version's *own* spec is what's edited and saved; the studio shows
  the *effective* spec, `deepMerge(parentFlat, own)` (`effectiveSpec`), which
  equals `flattenTemplate` because the parent is published and stores its
  flattened spec. Every keyed entry (styles, counters, block rules, refs,
  fields, palette) is **Inherited**, **Override** or **New** (`originOf`);
  editing an inherited entry writes the whole effective entry into the own
  spec, “Reset to inherited” deletes it, and an inherited palette entry is
  removed with `null`. Lists (regions, generated pages, skeleton) replace the
  parent's, so a new child restates them (`childSpec`).
- **`extends.id` is a slug**, resolved in the template's workspace, then among
  system templates (`findParent`); only published parents. Saving computes
  `flatSpec`, `specHash` (`jsonHash`), `extendsId`/`extendsVersion`.
- **Drafts** may be invalid and are saved as is; publish re-derives the flat
  spec and requires zero issues (`specIssues`: the Zod schema plus
  `validateTemplateForPublish`, mapped to sections by path or message).
  Published versions can't be edited (the trigger) or deprecated (the trigger
  blocks any update of a published row); “New version” copies one into a new
  draft. A template is deleted only when no document and no child uses it.
- **Permissions:** `TemplatePolicy` with the user's workspace permissions;
  system templates are read-only (customise = extend into a workspace). Only
  Admins hold `template.create`/`template.edit` in the seed.
- **UI:** section nav with counts and issue counts; list/detail editors for
  page setup (with a margin diagram), regions (general, lines, numbering,
  header & footer, border), fields, styles (live swatch in the bundled fonts),
  counters, block rules, references, generated pages (per-depth entries
  bounded by the macro's `maxDepth`, `self.*` from its `entryFields`),
  palette, skeleton, inheritance & settings (change parent, detach); a token
  editor for label runs; an Inheritance & Overrides table per item; the live
  paged preview of a sample document (`DEV_CONTENT`, required fields filled
  with placeholders); undo/redo; ⌘S; overview (identity, versions,
  inheritance, validation), validation and JSON tabs. There is no app
  sidebar; the breadcrumb links back to Templates.
- **Three editing modes**: JSON (the default), Form, and Visual.
- **Visual mode** (`canvas.tsx`, pure helpers in `canvasModel.ts`), a
  Word-like editor:
  - each region is a page (paper size, margins, border, header and footer
    bands) on a grey canvas; "sections" in the UI are regions;
  - template lines are edited in place (literal text is typed on the page;
    fields, counters and page numbers are chips; fields show as `{{key}}`);
    a content region shows a coloured `{{body}}` placeholder where
    authors' content goes (clicking it styles body text), and its
    generated pages (title and entry levels);
  - a section splits into sheets wherever a block rule starts a new page
    (`startOnPage: "next" | "recto"`), as the preview does: e.g. the
    report's Contents (`blocks.generated`) gets its own sheet after
    `{{body}}`; with sample data on, a heading whose rule starts a page
    does too. Content that doesn't fit moves to a new sheet too
    (`useOverflow`: measured after each render, before paint, and again when
    images or fonts resize anything), so the canvas breaks where the preview
    does; a fixed page that overflows says so. Sheets lay out like the paged
    document (block flow, so margins collapse; the browser's default serif
    at 16px with normal line height, not the app's styles). Sheets number on
    from the section's first page number, and each repeats the header,
    footer and border;
  - a **Sample data** switch at the end of the ribbon (off by default)
    swaps `{{body}}` for style samples (headings 1–2, body text, a figure
    caption, styled by the rules that apply there) and fields for sample
    values (`sampleFieldValues` over the dev fixture). Sample data isn't
    saved and doesn't print;
  - a ribbon: **Home** (font, size, bold/italic/small caps, colour, align,
    line spacing, spacing and indents, borders, shading, width, arrange,
    delete), **Insert** (sections: cover/front/main/back presets; fields —
    existing or "New field…", as a new line or into the selected line or
    band; text; field tables; header/footer; page number; generated pages
    by macro), **Layout** (page setup, the section's name, kind, role,
    start, page numbers, border, order, delete; the default font on
    `base`), plus contextual tabs for Header & Footer, Field Table and
    Generated Page;
  - **styles are automatic** (`applyStyle`): formatting edits the selected
    thing's style in place when nothing else names it (`styleUses` counts
    `style`/`frameStyle`/`labelStyle`/`valueStyle`/`inherit` references),
    else forks a new style `{ inherit: old, ...change }` under a readable
    name (`autoStyleName`: `coverSupervisor`, `endFooter`, `heading1`,
    `prelimsTableLabel`…). Every inserted line, field run, band, table
    and generated entry gets its own style; run styles are relative (no
    `inherit`). Deleting prunes styles this version added that nothing
    names any more (`pruneStyles`).
  - Sample blocks are styled through the most specific existing rule key
    that sets a style (`ruleKeyFor`), so editing "Heading 1" in `main`
    edits `section@main`'s style, and in `prelims` the generic `section`.
  - Preview picks and issues select on the canvas (`canvasSelectionOf`);
    the selected line is outlined in the preview. Delete/Backspace,
    Alt+↑/↓ and Escape work on the selection.
- **JSON-first editing** (the default; “Form” is the other mode):
  - `SpecEditor.tsx` is CodeMirror 6 with `codemirror-json-schema`. The
    schema comes from `templateJsonSchema(names)` in `packages/template`
    (Zod → JSON Schema via `zod-to-json-schema`, inlined; hover text per
    property; declared style/counter/field/region/macro/palette names as
    enums). Values inside unions (label runs, lines) aren't completed by
    the library, so `refCompletion` completes reference values itself.
  - Text that parses (an object with `specVersion: 1`) is applied as you
    type; otherwise it waits and says why. `format.ts` prints specs with a
    fixed key order and short objects on one line (jsonb reorders keys).
  - Publish issues are lint marks at their place (`issuePointer` reads
    paths out of the messages; else the first quoted name found as a
    value). Clicking an issue selects it.
  - “Effective” shows the flattened spec, read-only.
  - JSON can leave the spec any shape: the forms, preview and counts use
    the last spec that matched the schema, and the forms go read-only
    (with a note) until it's fixed; each form section has an error boundary.
- **Click the preview to find it in the spec** (`pick.ts`):
  - render-dom's `data-region-line` now carries the line's index, so a
    template line, a running band (via its page's region) or a block
    (by `data-block-id`) maps to JSON Pointers: the line or band, its
    style and the styles it inherits, the fields it shows; for blocks the
    rules that apply (most specific first), styles, counter, palette entry,
    skeleton slot or generated page.
  - `PagedPreview` takes `onPick` (hover outlines, click) and `picked`.
  - In JSON mode a pick selects the first target; in Form mode it opens
    the section, item and tab. An inherited entry gets a note and
    “Override here” (copies the effective entry into this version).
  - The template line under the JSON cursor is outlined in the preview.
- **Tests:** `templates/model.test.ts` (11), `templates/pick.test.ts` (11),
  `templates/canvasModel.test.ts` (11), `template/src/jsonSchema.test.ts` (5),
  `e2e/studio.e2e.mjs` (harness, JSON editing, completion, picking, visual
  mode),
  `e2e/studio-db.e2e.mjs` (create, save, refused publish, publish, use, new
  version, discard, editor refused, cleanup).

**Left over:**
- Renaming a style, counter or field doesn't update the rules that name it
  (validation flags them); renaming a region does update generated pages and
  skeleton entries.
- Computed field expressions, generated-page options and palette defaults are
  edited as JSON.
- No diff between versions, no usage list per version, no preview against a
  real document using the template.
- No deprecation (needs the trigger to allow `PUBLISHED → DEPRECATED`).
- JSON cursor → preview outlines template lines only, not blocks or bands.
- Visual mode: a style edited on a sample block applies wherever its rule
  does (no "only in this section" switch yet); a preview pick of a block selects the
  sample in the rule's region, or the first content region; label runs,
  counters, refs, palette and skeleton are edited in JSON or Form.
- Nested computed-field expressions are unchecked by the JSON Schema
  beyond the first level (they recurse); publish validation still checks.

**Pending (next up):**
1. **Canvas pagination, the remaining gaps.** The canvas now breaks sheets
   where the preview does for whole items, but:
   - it moves an item that doesn't fit (a long text line, a field table)
     whole to the next sheet, where Paged.js splits it across pages, so a
     section ending in a long item can differ;
   - a right-hand (`recto`) start doesn't show the blank page the document
     gets before it.
2. **Images in headers and footers**, e.g. a small logo beside the
   institution name: an image run in the running slots (sized in pt), with
   rules for where it's allowed; studio: Header & Footer tab › Image.
3. **`asset` fields** (an author's per-document logo or signature): an
   upload control in the editor's Details tab, and rendering wherever the
   field appears (an image line bound to a field, header/footer slots).
4. **Repeatable fields** (one field, 1–n values with a template-set
   maximum), e.g. a report's authors, 1 to 6: the template declares the
   min/max on the field; the editor's Details tab adds and removes entries
   up to the limit; field checks and publish validation enforce the bounds;
   the template places the values (one line each, or joined like
   "A, B and C") on the cover, in field tables and in headers/footers.
5. **Template-built layouts for generated pages (TOC, list of figures,
   list of tables).** Today an entry is one line of label runs, an optional
   leader and the page number (`GeneratedEntrySpec`). The template author
   should be able to lay entries out as columns in the studio, for example:
   - a serial-number column (1, 2, 3… across the list, separate from the
     figure/section number);
   - the figure number in its own column;
   - a serial number in one column, figure number + caption together in
     the next, then the page number.
   Each column picks its content (serial number, number, caption/title,
   page number, literal text), width and alignment; optional column
   headings (e.g. "S. No.", "Title", "Page"). The resolver, the paged
   renderer and the studio (visual and form modes) all need it, and the
   canvas should paginate it like the preview.
6. **Line leader for generated pages.** Next to `"dots"` and `"none"`, add a
   solid-line leader to the page number (`leader: "line"`), for TOC, list of
   figures and list of tables, selectable in the studio.
7. **Author-chosen image size.** A slider on the editor's figure card
   sets the image's width (a % of the text width). A template can't
   enforce a single size, because the right width depends on the image.
   This is a deliberate exception to "the template owns every visual
   decision", so record it in GOALS.md §3 and SCHEMA.md when it's built.
   Store the width on the figure block (e.g. `attrs.width`), not in
   Lexical state. The template keeps the default and may set bounds
   (min/max, or steps) on the figure rule; the resolver clamps the width
   to those bounds and warns when it does, and both renderers apply it
   through the one style mapping.

### Post-MVP

- Real-time collaboration, rebuilt on the content model: one `Y.Text` per block,
  server-side provisioning and an update validator.
- Annotations and suggestions.
- A template-authoring UI (started: see Template studio above).
- DOCX export.
- More macros.
- Footnote numbering and placement (footnotes currently render inline).

---

## 7. Known gaps and open questions

- **Browser resolve pulls in Node's `crypto`** via doc-model's `hash.ts`; Next shims
  it for the editor bundle. Switch hashing to a pure or WebCrypto implementation
  before relying on hashes client-side.

- **Paragraphs inside table cells** get the body paragraph style (first-line
  indent, justification), because rule keys can't express "paragraph in a table
  cell". Needs a context rule (e.g. `tableCell>paragraph`) or a cell text style.
- **`pageCount`** (a computed field and `pageOf`-style runs beyond page refs)
  isn't built; the page map has what it needs.

- **Footnotes** resolve but render inline, with no numbering or placement.
- **Figures** start as `assetId: "ast_pending"` until the author uploads an image in
  the figure card (button or drop). A requirable "asset" part is a natural
  follow-up; assets aren't garbage-collected, have no width/height recorded,
  and a template's image watermark only shows in documents of the template's
  workspace (system templates can't hold uploads). Images are streamed
  through the app (after its access check), not served from presigned URLs.
- **Abbreviation first-use expansion** in running text ("Convolutional Neural Network
  (CNN)") is meant to be a template rule; it isn't built.
- **Running headers** with per-page computed content other than the page number (e.g.
  the current chapter title) aren't supported. Running text is the same on every page
  of a region, by requirement. Revisit only if a template needs it.
- **Inline variables** in body text (e.g. `{{date}}` inside a paragraph) aren't modelled
  yet. Fields appear through field blocks, template lines, labels, and
  headers/footers.

## 8. Risks

| Risk | Mitigation |
|---|---|
| The pass-2 page map doesn't converge (a longer TOC shifts pages) | iteration cap plus `PAGE_MAP_UNSTABLE`; seed the next pass with the previous page counts |
| Paged.js and Chromium paginate differently | both paths use Paged.js in Chromium on the same HTML; `preview.test.ts` asserts identical page maps |
| Paged.js is unmaintained-ish (0.4.3) and patches layout | pinned version; its version is in `engineVersion`; the runtime touches only documented hooks (`PagedConfig.before/after`) and `.pagedjs_*` classes |
| Macro names become public API once templates are published | names are permanent; to change behaviour, add a macro and deprecate the old one |
| Lexical ↔ ContentDoc drift | adapters are the only crossing point; property-based round-trip tests |
| Chromium in a Next.js route is slow | acceptable for the MVP; move to a worker or queue later |
