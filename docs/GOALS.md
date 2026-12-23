# Product Goals and Requirements

A collaborative document editor with a strict separation of **content** from
**presentation**: "bring your content, we format it". Authors write; the template
decides how everything looks and prints.

This is the requirements document. The data model that implements it is
[SCHEMA.md](SCHEMA.md); the delivery plan and current status are in
[MVP_PLAN.md](MVP_PLAN.md).

Status markers: ✅ built · 🟡 partly built · ⬜ not started · 🔜 post-MVP.

---

## 1. Core principle: the template owns presentation

1. ✅ **Every visual and print decision belongs to the template creator.** That covers
   fonts, sizes, spacing, alignment, colours, numbering formats, captions, page size,
   margins, headers, footers, borders and page breaks. No visual property may live in
   document content.
   Fonts come from a bundled set (a serif, a sans and a monospace family), so
   documents render the same everywhere and PDFs embed exactly those fonts.
2. ✅ **Inline text marks are the one author-owned visual layer:** bold, italic,
   underline, strike, code, superscript, subscript, link, and language. They're
   ordinary editor features.
3. ✅ **A template may restrict marks per block.** For example, a chapter title can
   allow none, so it always looks exactly as the template says. Disallowed marks are
   removed from the output, and the editor disables them.
4. ✅ **Template-generated text is never author-editable.** That includes "Chapter 1",
   "Figure 2.3", contents entries, and page numbers.
5. ✅ **Page breaks are a template property.** Authors can't insert them. A template
   expresses rules such as "every chapter starts on a new page", or on a new
   right-hand page.

## 2. Templates

### 2.1 Regions (the document's page sequence)

1. ✅ **The template declares the document's regions:** as many as it wants, in its
   own order. For example: cover, preliminaries (acknowledgements, abstract,
   contents), main report, end pages. Regions are not limited to a fixed
   front/body/back structure.
2. ✅ **Content regions** hold the author's blocks.
3. ✅ **Template regions** are pages made of fixed template text plus field slots, such
   as a cover page with mostly static text apart from the names of the authors.
   Authors fill in only the fields.
4. ✅ **Each region has its own page treatment,** in both the preview and the PDF.
   - **Page numbering style:** decimal, lower or upper roman, lower or upper alpha. It
     can also be none at all, as on a cover.
   - **Numbering start:**
     - the template sets the default;
     - the author may override it per document;
     - the author can type the override in any numeral form ("3", "iii", "III",
       "C"), and it's parsed into the region's numeral style;
     - the numeral *style* stays template-owned;
     - a template can lock the start, and a region can continue the previous region's
       numbering.
   - **Header and footer:** left, centre and right content. It's the same on every
     page of the region, except computed values such as the page number within that
     region. Example footer: institute name on the left, page number on the right.
   - **Border:** a page border is a per-region property (e.g. none on the cover, a
     ruled border on the main report).
   - **New page:** every region starts on a new page, or on a right-hand page if the
     template says so.
5. ✅ **Region-specific styling.** A template can style blocks differently in one
   region, e.g. smaller body text on the end pages.
6. ✅ **Documents survive template changes.** If a document moves to a template with
   different regions, its content moves to the region with the same role
   (front/body/back), and nothing is ever dropped.

### 2.2 Numbering, captions, references

1. ✅ **Automatic numbering** of sections, subsections, figures, tables and any
   template-declared counter. Counters can reset by chapter, and numbering is
   chapter-relative (e.g. "2.1") when the template wants.
2. ✅ **Numeral styles:** decimal, roman and alphabetic (e.g. "Appendix A").
3. ✅ **Unnumbered blocks** such as "Acknowledgements" or an unnumbered figure get no
   number, and never show a "0".
4. ✅ **Captions** are built from template label formats. Each part can be styled
   separately, e.g. a bold "Figure 2.1" followed by an italic title.
5. ✅ **Cross-references** ("see Figure 2.1", "Chapter 2") are resolved automatically
   and formatted by the template. Unresolved references are flagged.
6. ✅ **Page references** ("p. 41") show the target's page, formatted by the
   template.

### 2.3 Generated pages ("macros")

1. ✅ **Template-selectable generated pages.** The template creator can switch on a
   table of contents, list of figures, list of tables, or list of abbreviations,
   each counting different things.
   - **Entries are generated** from the document and formatted by the template.
   - **Authors can't edit** these pages.
   - **Page numbers** in entries are the pages the targets land on.
2. ✅ **Macros are modular.** Adding a new kind later (list of equations, glossary,
   index, bibliography…) is one self-contained module plus a registry entry, with
   no changes elsewhere.
3. ✅ **Template control.** The template decides whether each page appears, its title,
   which region it goes in and in what order, its options (e.g. contents depth), and
   how each entry looks (layout, dot leaders, page numbers).
4. ✅ **Abbreviations** are marked in the text. The list collects each abbreviation
   with its expansion, sorted alphabetically or by first use, and flags
   abbreviations that are never expanded or expanded inconsistently.

### 2.4 Fields (variables)

1. ✅ **Author-supplied fields** are declared by the template (title, authors,
   institute, date, supervisor…). Each has a type, a label, whether it's required,
   and a default. A value of the wrong type is refused on save, with the reason
   shown on the field; a missing required field is flagged but never blocks saving.
2. ✅ **Computed fields** come from a closed set of functions: count, word count,
   concatenate, max/min, and format a date. There's no expression language, because
   templates are untrusted input.
3. ✅ **Date fields** display in the template's format (e.g. "April 2026").
4. 🟡 **Fields appear** in field blocks, template pages (the cover), template
   title blocks and field tables, captions and labels, and headers and footers.
   Inline variables inside body text aren't supported yet.
5. 🟡 **The page number** is computed at layout time (§4) ✅; a **page count**
   field isn't built yet ⬜.

### 2.5 Template-driven editing (block palette)

1. ✅ **The editor's blocks depend on the template.** A document with a basic template
   offers basic blocks (text, heading, list, image, table, code, quote, equation).
   Other templates can add, remove or redefine blocks.
2. ✅ **Required parts.** A template can require parts of a block, e.g. every image must
   have a caption and alt text. Missing parts are flagged as errors on the block.
   They're warnings while editing rather than hard locks, so typing is never blocked.
   ⬜ Publishing a document should refuse while errors exist; the check isn't built
   yet.
3. ✅ **Compound blocks.** A template can define blocks made of existing ones, e.g. a
   "Chapter" block that is a heading with a starting paragraph, its own look, and
   its own numbering. These are combinations and variants of the standard block
   types, never new content types, so content stays portable across templates.
4. ✅ **Top-level rules.** A template can say which blocks may sit at the top of a
   region (e.g. the main report holds only chapters/sections).
5. ✅ **Section types by level.** A template decides what a section is from where it
   sits: in a thesis's main matter every top-level section is a Chapter, and
   everything below is a heading numbered within it ("1.1"). An author can't
   create a stray top-level heading that numbers beside the chapters. Adding a
   level (e.g. Part above Chapter) is a template change; switching to such a
   template says which sections change type.

### 2.6 Template lifecycle

1. ✅ **Published template versions are immutable.** Documents pin a template version,
   so publishing a change never alters existing documents or past PDFs.
2. ✅ **Templates can extend a base template** and override only what differs.
3. 🟡 A template-authoring UI. System templates are seeded data; a first template
   studio (`/templates`) lets workspace template editors extend or copy a published
   template, edit a draft version with a live preview, and publish it.
4. ✅ **Protected structure:** a template can provision structure that authors can't
   delete (e.g. a thesis's Abstract and Acknowledgements). It's in place when the
   document is created. Authors can't delete a locked block, change its type, or
   change a title the template fixes; its content is theirs, and it can move.
5. ✅ **Choosing a template.** A new document starts from any published template
   version the author may use. An author can switch a document's template later:
   content moves to the new template's regions by role and is never dropped, the
   new template's protected structure is added, and field values the new template
   doesn't have are cleared. The switch is reviewed (what moves, what's cleared)
   before it's applied.

## 3. Editor

1. ✅ **A block editor.** Authors write semantic content. Headings are never typed with
   numbers; numbering is automatic. The editor has:
   - drag handles to reorder blocks;
   - a toolbar (block type, marks, link, lists, insert);
   - a slash menu;
   - a fields card for the template's fields;
   - a way to mark abbreviations.
2. ✅ **The editor shows no template styling.** It uses neutral chrome; the preview
   shows the formatted result.
3. ✅ **Template-driven:** the insert menu lists the template's palette; mark buttons
   respect per-block restrictions; template regions aren't editable except through
   their fields.
4. ✅ **Regions:** the author writes into the template's content regions, and can set a
   region's starting page number.
5. ✅ **Autosave** with conflict detection.
6. ✅ **Inline diagnostics** on blocks (missing caption, unresolved reference, …).

## 4. Preview and PDF

1. ✅ **Live preview** of the formatted document beside the editor, re-resolved as
   the author types (Live/Paused, zoom, fullscreen, download).
2. ✅ **The preview is paginated and matches the PDF exactly.** Both come from one
   rendering pipeline (the same HTML, paginated by Paged.js).
3. ✅ **The PDF has the template's page size and margins,** plus each region's headers,
   footers, borders and page numbering.
4. ✅ **Real page numbers** in the contents and lists, in page references and in
   footers.
5. 🟡 **Reproducible output.** The same content, fields and template version always
   resolve to the same result (built). Byte-identical PDFs across time aren't
   guaranteed yet.

## 5. Snapshots

1. ✅ Named snapshots of a document, stored in Postgres.
2. ✅ A snapshot freezes content, field values and the template version, and records
   the resolver version and macro set, so its PDF can be reproduced.
3. ✅ Restore a snapshot.
4. ⬜ Diff two snapshots (a structural diff of the content model).

## 6. Authentication and authorization

1. ✅ User identity (NextAuth + Keycloak).
2. ✅ Workspace and document roles (owner / editor / viewer) with policy-based
   permissions, visibility and blocking.
3. 🔜 Access enforced on the collaboration connection.

## 7. Collaboration

1. 🔜 Real-time multi-user editing with presence (cursors, selections, author tags),
   rebuilt on the content model.
2. 🔜 Comments and suggestions anchored to text, with authorship.

## 8. Target look

[MVP-example-look.png](MVP-example-look.png) shows the intended product.
- **Binding for the MVP:**
  - the **editor pane**;
  - the **preview pane** (paginated pages with running header and footer, numbered
    headings, figures, a fields table);
  - the preview toolbar (Live/Paused sync, zoom, fullscreen, download);
  - the **Outline** (a collapsible heading tree in the left sidebar).
- **To be redesigned:** the rest of the left sidebar (block and document tabs).
- **Post-MVP:** presence avatars, coloured author tags, Share and comments.

## 9. Non-functional requirements

1. **Pure formatting engine.** Resolution is a pure, deterministic function with no
   I/O, clock or ambient locale. It runs identically in the browser and on the
   server.
2. **No crashes on bad content.** Problems are reported as diagnostics with a block
   reference.
3. **Templates are untrusted input.** Computed values and generated pages come from
   closed, whitelisted sets of functions.
4. **No backward compatibility while pre-production.** Data shapes change in place,
   and dev data is reset. Version fields and template-version pinning stay, so
   migrations can be added once there's production data.
