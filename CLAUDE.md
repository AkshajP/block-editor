# Block Editor

A document editor with a strict content/presentation split: authors write semantic content, templates decide how it looks and prints. Requirements: [GOALS.md](docs/GOALS.md). Data model (normative): [SCHEMA.md](docs/SCHEMA.md). **Current state, conventions, and next steps: [MVP_PLAN.md](docs/MVP_PLAN.md) — read it before starting work, and update it before finishing.**

## Monorepo Structure

```
block-editor/
├── apps/
│   └── web/                 # Next.js 16 app — editor (src/editor), API routes, paged preview
├── packages/
│   ├── doc-model/           # content model: blocks, regions, Zod, validation, hashing
│   ├── lexical-adapter/     # ContentDoc ↔ Lexical JSON (pure; the editor's only crossing point)
│   ├── macros/              # generated pages (toc, list of figures/tables, abbreviations)
│   ├── template/            # TemplateSpec, flatten, publish validation, system templates
│   ├── resolver/            # resolve(content, fields, template) → ResolveResult (pure)
│   ├── render-dom/          # ResolveResult → React; paged HTML (Paged.js) for preview + PDF
│   ├── render-pdf/          # paged HTML → PDF (Puppeteer), pass 2
│   ├── fonts/               # bundled template fonts (closed set), @font-face, files
│   ├── storage/             # object store (S3 API; MinIO in dev) for images and PDFs
│   ├── db/                  # Prisma schema, migrations, seed
│   ├── auth/, authz/        # NextAuth + Keycloak; policies and permissions
│   └── collab-server/       # legacy Yjs WebSocket server (not wired to the new model)
├── docker-compose.yml       # PostgreSQL 16, PgAdmin 4, Keycloak, MinIO
├── pnpm-workspace.yaml
└── turbo.json
```

Managed with **pnpm workspaces + Turborepo**.

## Tech Stack

### Frontend — `apps/web`

- **Framework:** Next.js 16, React 19, TypeScript
- **Editor:** Lexical 0.54 (one editor per content region; see MVP_PLAN.md §3 "Editor")
- **Collaboration:** Yjs (post-MVP)
- **Styling:** Tailwind CSS 4, shadcn/ui, Radix UI
- **Forms/Validation:** React Hook Form 7, Zod
- **Testing:** Vitest 4, Testing Library

### Collaboration Server — `packages/collab-server`

- **Runtime:** Node.js, TypeScript (tsx)
- **WebSocket:** ws, @y/websocket-server
- **Persistence:** PostgreSQL 16 via y-postgresql + pg

## Key Source Files

- `packages/doc-model/src/types.ts` — content model (`ContentDoc`, regions, blocks, inlines)
- `packages/template/src/types.ts` — `TemplateSpec` (regions, rules, generated pages, authoring palette)
- `packages/template/src/core-base.ts`, `templates/thesis.ts`, `templates/report.ts` — system templates
- `packages/template/src/skeleton.ts` — locked skeleton (provision, check, publish validation); `levels.ts` — section types by level (`RegionSpec.levels`); `fields.ts` — field value checks
- `packages/resolver/src/resolve.ts` — the resolver; `types.ts` — `ResolveResult` and diagnostics
- `packages/macros/src/registry.ts` — generated-page macros (add new ones here)
- `packages/render-dom/src/DocumentView.tsx` — block renderer; `src/paged/` — the one paged pipeline (HTML, runtime, pass-2 loop, preview iframe host)
- `packages/resolver/src/pages.ts` — pass 2: `computePageMap`, `applyPageMap`
- `packages/render-pdf/src/renderToPdf.ts` — Puppeteer + Paged.js PDF; routes load the bundled `@block-editor/render-pdf/node`
- `apps/web/src/editor/DocumentEditor.tsx` — the editor screen; `RegionEditor.tsx`, `plugins.tsx`, `blocks.ts`, `nodes.tsx`
- `packages/lexical-adapter/src/convert.ts` — content ↔ Lexical mapping
- `apps/web/src/app/api/documents/[id]/` — content, fields, template (switch), resolve, pdf, snapshots routes
- `apps/web/src/lib/templates.ts` — available templates, provisioning, macro set (server)
- `apps/web/src/templates/TemplateStudio.tsx` — the template studio (`/templates/[id]`); `model.ts` (inheritance, validation), `records.tsx`/`structure.tsx` (section editors); `SpecEditor.tsx` (the JSON editor), `canvas.tsx`/`canvasModel.ts` (the visual, Word-like editor with automatic styles), `pick.ts` (preview click → spec pointers); server side in `src/lib/templateStudio.ts` and `app/api/templates/`

## Running the Project

```bash
pnpm docker:up   # start Postgres, PgAdmin, Keycloak, MinIO
pnpm dev         # all workspaces in parallel
pnpm build
pnpm test
```

Default ports: frontend `3000`, collab server `1234`, Postgres `5432`, PgAdmin `5050`, Keycloak `8080`, MinIO `9000` (console `9001`).

## Architectural Notes

- **The content model is the source of truth**, not the editor. Content carries no presentation; the template owns every visual and print decision (only inline text marks are author-owned).
- **Resolution is a pure function** `resolve(content, fieldValues, template)` — no I/O, clock, or locale; identical in browser and server; problems are diagnostics, never exceptions.
- **Templates declare regions** (e.g. cover, prelims, main, end) with per-region numbering, headers/footers, and borders. Published template versions are immutable; documents pin `(templateId, version)`.
- **Pre-production: no backward-compatibility layers.** Change shapes in place and reset dev data; keep version fields as future migration hooks.
- Presentation concerns (PDF rendering, template rules) live in dedicated packages, not inside the Next.js app.
