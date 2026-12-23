# Schema Specification

Normative data model for the document pipeline: semantic content, templates,
resolution, annotations, and snapshots.

Companion to [RETROSPECTIVE.md](RETROSPECTIVE.md), which explains why the current
shape can't support this.

---

## 0. Scope and non-negotiables

Five artifacts, each independently serializable, each with exactly one owner:

| Artifact | Owner | Mutability | Lives in |
|---|---|---|---|
| **Content** | authors (collaborative) | mutable | Yjs → `doc_checkpoints.content_json` |
| **Field values** | authors | mutable | `documents.field_values` |
| **Template** | template designers | **immutable once published** | `template_versions.spec` |
| **Annotations** | reviewers | mutable | `annotations` |
| **Resolved doc** | the resolver | **derived, never authored** | cache / snapshot artifact |

Invariants that the whole design rests on:

1. **Content carries no presentation.** No font, size, colour, spacing, layout, or
   pagination anywhere in the content model: no page breaks, no "start on a new
   page", no image widths or float placement. If a renderer needs it, it comes
   from the template. Content lives in **regions** the template declares
   (§2.1, §3.7) — the template owns each region's pagination, numeral style,
   borders, and running headers/footers. The one value content *does* hold
   that is print-adjacent is a region's `pageStart` (§2.1): the author's choice
   of where a region's page numbers start, because that's a per-document
   decision, not a template one — the numeral style itself stays
   template-owned. The one author-owned visual layer is inline text marks
   (bold, italic, underline, ...), and a template may restrict those per block
   (§3.6).
2. **Nothing derivable is stored.** Figure numbers, chapter numbers, TOC entries, and
   cross-reference labels do not exist in content. They are computed every time.
3. **Resolution is a pure function.** `resolve(content, fieldValues, template) → resolvedDoc`,
   deterministic, no I/O, no clock, no locale ambient state. Runs identically in the
   browser and on the server.
4. **Published template versions are immutable.** A document pins `(templateId, version)`.
   Editing a template produces a new version. Otherwise every PDF ever produced
   silently changes.
5. **Every output is reproducible.** `resolvedHash = H(contentHash, templateHash, fieldValuesHash, resolverVersion, macroSet)`.
   If you can't reproduce a PDF byte-for-byte a year later, the snapshot is a lie.

---

## 1. Conventions

### Identifiers

Prefixed, lexicographically sortable (UUIDv7 or ULID body). Sortable IDs make logs,
pagination, and debugging dramatically easier than cuid.

```
wsp_  workspace        blk_  block           ann_  annotation
usr_  user             ast_  asset           thr_  annotation thread
doc_  document         tpl_  template        snp_  snapshot
gen_  generated page   fld_  field
```

### Versioning

| Thing | Version field | Semantics |
|---|---|---|
| Content model | `schemaVersion` (int) | bump on breaking block-shape change; migrations are code |
| Template | `(templateId, version)` | monotonic int per template; published versions immutable |
| Resolver | `resolverVersion` (semver string) | recorded on every resolve; bump when output changes |
| Content state | `contentVersion` (bigint) | monotonic per document, = last applied update seq |

### Units

All lengths are **points (1/72 in)** as numbers. `leading` is a unitless multiplier
of font size. Colours are `#rrggbb`. No strings with units anywhere — unit ambiguity
is the single most common source of layout bugs.

---

## 2. Content model

### 2.1 Document root

Content is organized into **regions** — not a fixed front/body/back, but
whatever ordered set of regions the document's *template* declares (a cover,
prelims, main matter, end matter; or something else entirely). This is what
makes page numbering, TOC placement, and "chapters start on a recto page"
expressible without baking a fixed matter structure into every document.

```ts
type BlockId = `blk_${string}`;

/** Content of one template-declared region. */
interface RegionContent {
  blocks: Block[];
  /** Author override of the region's first page number, written in any
   * numeral form ("3", "iii", "III", "C") and parsed in the region's
   * numeral style (§3.7). Omitted: the template's default applies. This is
   * the one print-adjacent value content holds — it's a per-document
   * author decision, not a template one; the numeral style itself stays
   * template-owned. */
  pageStart?: string;
  /** The region's role when the content was written, so its blocks land in
   * the right place if the document moves to a template with other region
   * ids (see "Remapping" below). */
  role?: "front" | "body" | "back";
}

interface ContentDoc {
  schemaVersion: 1;
  regions: Record<string, RegionContent>;   // keyed by template region id
}
```

**Roles.** A region's `role` — `"front"`, `"body"`, or `"back"` — is a
portable semantic tag, independent of the template-specific region id (a
template might call its regions `cover`/`prelims`/`main`/`end`). Counters and
macro options can predicate on `role` instead of a specific region id
(`BlockPredicate.role`, §3.2), so a counter like "number every top-level
section in the body" keeps working across templates that structure their
regions differently. `RegionContent.role` is recorded **at write time** —
when a block is written into a region, the region's declared role (if any) is
stamped onto the content, so a later switch to a template with different
region ids still knows where the content came from.

**Remapping.** If a document's content names a region the *current* template
doesn't declare (typically after a template switch), the resolver moves that
region's blocks into the first content region sharing its role, or else the
last content region — content is never dropped, only moved, with a
`REGION_REMAPPED` diagnostic (§5). A template region never receives remapped
content: if a template region already named in the content carries blocks
(e.g. a template switch that turned a content region into a `kind: "template"`
one), those blocks are reported (`TEMPLATE_REGION_CONTENT`) and not shown.

**Switching templates** (`PUT /api/documents/:id/template`) makes the remap
permanent with `rehomeContent`: the same rules, except blocks in a region the new
template declares as `kind: "template"` move too, so nothing is hidden. Then the
new template's skeleton is provisioned (§3.8), and field values that don't fit the
new template's fields are dropped (the switch's dry run lists them first).

(An earlier version of this schema had exactly three fixed matters —
front/body/back — instead of template-declared regions; this app has no
production documents, so that shape and any upgrade path for it have been
dropped rather than carried forward.)

### 2.2 Blocks

Every block is `{ id, type, attrs, children? }`. `attrs` is semantic only.

Every insertable block type (all but `listItem`, `tableRow`, `tableCell` and
`generated`) also accepts `attrs.slot?: string`: the name of the template's
locked-skeleton slot the block fills (§3.8). It's structural identity, not
presentation; what the slot locks comes from the current template, and a
slot the template doesn't declare means nothing. Copies of a slotted block
(paste, duplicate) lose the slot.

```ts
type Block =
  | SectionBlock | ParagraphBlock | ListBlock | ListItemBlock
  | FigureBlock | TableBlock | EquationBlock | QuoteBlock | CodeBlock
  | FieldBlock | GeneratedBlock;

interface SectionBlock {
  id: BlockId;
  type: "section";
  attrs: {
    title: Inline[];
    numbered: boolean;        // "Acknowledgements" => false
    tocDepthOverride?: number;
    labelKey?: string;        // stable cross-reference target, e.g. "ch:method"
  };                          // no variant: a section's type comes from its level (§3.9)
  children: Block[];          // nesting depth IS the outline level
}

interface ParagraphBlock {
  id: BlockId;
  type: "paragraph";
  attrs: { role?: "body" | "abstract" | "epigraph" | "note" };
  text: Inline[];
}

interface FigureBlock {
  id: BlockId;
  type: "figure";
  attrs: {
    assetId: `ast_${string}`;
    title: Inline[];          // the caption *text only* — no number, no prefix
    alt: string;
    numbered: boolean;
    labelKey?: string;        // "fig:encoder"
    variant?: string;         // e.g. "wide": the template decides what that looks like
  };
}

interface TableBlock {
  id: BlockId;
  type: "table";
  attrs: {
    title: Inline[];
    numbered: boolean;
    labelKey?: string;
    header: "none" | "firstRow";
    columns: number;
  };
  children: Block[];          // tableRow > tableCell > paragraph
}

interface FieldBlock {            // a template-declared field rendered as a block
  id: BlockId;
  type: "field";
  attrs: { fieldKey: string };    // must exist in template.fields
}

interface GeneratedBlock {        // placeholder; content materialized by resolver
  id: BlockId;
  type: "generated";
  attrs: { generatedId: `gen_${string}` };
}
```

Every authorable block except a section (paragraph, list, figure, table, equation,
quote, code) may carry `attrs.variant`. A variant is a **name**, not a look. It
selects the template's `blocks["<type>#<variant>"]` rule and palette entry. A
variant no rule knows renders as the plain base type, with a diagnostic.

A **section stores no variant.** What it is (a Chapter, a Part, a plain heading)
comes from where it sits: its template region's `levels` at its depth (§3.9). The
resolver gives each section that variant before anything reads it, so rules,
counters and palette matching see `section#chapter` exactly as for any other
variant. An H1 in a thesis body is a Chapter by construction; there is no stray
top-level heading to number beside the chapters.

There is no page-break block. Where pages break is the template's job
(`BlockRenderSpec.startOnPage`, §3.5).

**Depth is nesting, not a `level` number.** A flat list of `heading{level: 2}` forces
every consumer to re-infer section boundaries, which breaks counters, TOCs, and page
rules. The editor may *present* flat headings; a normalization function
`normalize(flatBlocks) → Block[]` builds the canonical tree on write.

### 2.3 Inline content

```ts
type Inline = TextRun | RefAtom | FootnoteAtom | BreakAtom;

interface TextRun { text: string; marks?: Mark[] }

type Mark =
  | { t: "bold" } | { t: "italic" } | { t: "underline" } | { t: "strike" }
  | { t: "code" } | { t: "sup" } | { t: "sub" }
  | { t: "link"; href: string }
  | { t: "lang"; tag: string };          // BCP-47, drives hyphenation

interface RefAtom {                       // cross-reference — resolved, never typed
  type: "ref";
  target: string;                         // labelKey
  display: "full" | "numberOnly" | "page"; // "Figure 2.3" | "2.3" | "p. 41"
}

interface FootnoteAtom { type: "footnote"; content: Inline[] }
interface BreakAtom { type: "break" }
```

Marks are a **closed set**. An open set means renderers can encounter marks they
can't express, which is how presentation leaks back into content.

### 2.4 Content model rules

Enforced on write; a violating tree is rejected, not repaired.

| Parent | Allowed children |
|---|---|
| any region (top level) | `section`, `paragraph`, `generated`, `field`, `figure`, `table` |
| `section` | any block except `generated` |
| `list` | `listItem` only |
| `listItem` | `paragraph`, `list` |
| `table` | `tableRow` only |
| `tableCell` | `paragraph`, `list`, `figure` |

A template narrows a region's top level further with `RegionSpec.topLevel`
(§3.7) — e.g. a body region that holds only `section` — but it can only
*narrow*, never add a type outside this list (enforced at publish, §10).

### 2.5 Yjs mapping

```
Y.Doc
├── "meta"     Y.Map    { schemaVersion, contentVersion }
└── "regions"  Y.Map<regionId, Y.Map>

region Y.Map:
  blocks     Y.Array<Y.Map>
  pageStart  string | undefined   (author override, §2.1)
  role       string | undefined   (stamped at write time, §2.1)

block Y.Map:
  id        string (immutable)
  type      string (immutable)
  attrs     Y.Map
  text      Y.Text         (text-bearing blocks)
  title     Y.Text         (figure/table/section captions)
  children  Y.Array<Y.Map> (containers)
```

Decisions that matter:

- **One `Y.Text` per block, never one per document.** Block-level reordering then
  cannot conflict with character-level editing, and annotation anchors are scoped to
  a block — so deleting a block cleanly *orphans* its annotations instead of
  silently relocating them into neighbouring text.
- **Inline marks use native `Y.Text` formatting attributes**, not parallel mark
  ranges. Atoms (`ref`, `footnote`) use `insertEmbed`.
- **`id` and `type` are write-once.** Enforce in the server's update validator.
- **Document provisioning is a server-side transaction,** completed before any client
  is allowed to connect. There is no client bootstrap path. This eliminates the
  concurrent-blank-document race by construction.

---

## 3. Template specification

### 3.1 Top-level shape

```ts
interface TemplateSpec {
  specVersion: 1;
  extends?: { id: string; version: number } | null;

  page: PageSetup;
  regions: RegionSpec[];             // document's page sequence (§3.7)
  fields: Record<string, FieldSpec>;
  counters: Record<string, CounterSpec>;
  styles: Record<string, StyleSpec>;
  blocks: Record<string, BlockRenderSpec>;
  refs: Record<string, RefFormatSpec>;
  generated: GeneratedSpec[];       // macros (contents, lists of figures, ...)
  authoring?: AuthoringSpec;        // which blocks the editor offers (§3.6)
  skeleton?: SkeletonEntry[];       // locked structure provisioned into documents (§3.8)
  watermark?: WatermarkSpec | null; // on every page; a region's own replaces it (§3.7)
  onUnknownBlock: "error" | "fallbackParagraph";
}
```

Content is organized into an open-ended, template-declared list of `regions`
(§3.7) — not a fixed `matter: Record<"front" | "body" | "back", MatterSetup>`.

**Published template versions are immutable — never rewritten.** `extends`
names a `(templateId, version)` tuple; `core-base@1` (§4.2) is the running
example. `specVersion` is a separate axis for the *shape* of `TemplateSpec`
itself, independent of how many versions of a given template have been
published; it's always `1` today.

### 3.2 Counters — CSS-counter semantics

```ts
interface CounterSpec {
  incrementOn: BlockPredicate;   // which blocks advance it
  resetBy: string | null;        // reset to startAt when this counter increments
  startAt: number;
  numeral: "decimal" | "lowerRoman" | "upperRoman" | "lowerAlpha" | "upperAlpha";
}

interface BlockPredicate {
  types?: string[];
  depth?: number;                 // section nesting depth, 1-based
  region?: string;                 // a specific template region id
  role?: "front" | "body" | "back"; // any region with this role (§2.1)
  where?: Record<string, unknown>; // exact-match on attrs, e.g. { numbered: true }
}
```

`region` pins a predicate to one template-specific region id; `role` matches any region carrying that
semantic role, which is what keeps a predicate like "number every top-level
section in the body" portable across templates with different region ids
(`core-base`'s regions are literally named `front`/`body`/`back`, so `role`
and `region` coincide there, but `THESIS_V1`'s `main` region only matches by
`role: "body"`).

### 3.3 Labels as structured runs

Never format strings. A format string cannot carry per-segment styling, cannot be
validated against declared counters, and cannot be localized.

```ts
type LabelRun =
  | { lit: string; style?: string }
  | { counter: string; style?: string }
  | { field: string; style?: string }      // "self.title" or a template field key
  | { pageNumber: true; style?: string };  // a page number, filled in by pass 2 (see below)

interface LabelSpec { runs: LabelRun[]; style?: string }
```

`{ pageNumber: true }` is a placeholder: it renders as empty text until pass 2
(layout) fills it in, formatted in the numeral style of the page's region. It
is valid in exactly two places, and rejected elsewhere at publish:
- **a region's running header or footer (§3.7):** the current page's number.
  Running text must otherwise be identical on every page of a region, and the
  page number is the one thing that legitimately changes page to page;
- **a `refs.*.page` format:** the ref target's page, e.g.
  `[{ "lit": "p. " }, { "pageNumber": true }]`. A `display: "page"` ref
  without a `page` format shows just the number.

### 3.4 Fields — fixed and computed

```ts
type FieldSpec =
  | { type: "string" | "richText" | "number" | "date" | "asset";
      required: boolean; label: string; default?: unknown; format?: string }
  | { type: "number" | "string"; computed: ComputedExpr; label: string };

type ComputedExpr =
  | { fn: "count";      of: BlockPredicate }
  | { fn: "wordCount";  of: BlockPredicate }
  | { fn: "pageCount" }                            // pass 2; not built yet
  | { fn: "formatDate"; of: string; format: string }
  | { fn: "concat";     of: (string | ComputedExpr)[]; sep?: string }
  | { fn: "max" | "min"; of: ComputedExpr[] };
```

Computed fields are a **closed whitelist of functions, not an expression language.**
Templates are untrusted multi-tenant input; an evaluator with arbitrary expressions
is a sandbox-escape and DoS surface in a renderer that runs server-side on every
publish. If a template genuinely needs more, add a named function to the whitelist.

**Values are checked on save** (`validateFieldValues`, `PUT /fields` → 400 with a
message per field): keys must be declared, non-computed fields, and each value
must fit its type — `string` text, `number` a finite number, `date` a calendar
date `YYYY-MM-DD`, `richText` an `Inline[]`, `asset` an `ast_…` id. A missing
required field is *not* a save error (drafts can be incomplete); the resolver
reports it as `MISSING_REQUIRED_FIELD`.

### 3.5 Styles and block rendering

```ts
interface StyleSpec {
  inherit?: string;
  font?: string;                    // a bundled family (@block-editor/fonts); others fail publish
  size?: number; leading?: number;
  bold?: boolean; italic?: boolean; smallCaps?: boolean;
  color?: string; align?: "left" | "center" | "right" | "justify";
  spaceBefore?: number; spaceAfter?: number;
  indentFirstLine?: number; indentLeft?: number;
  keepWithNext?: boolean; keepTogether?: boolean;
  widows?: number; orphans?: number;
  // print properties
  background?: string;                       // a tinted band behind the block
  border?: RuleSpec; borderTop?: RuleSpec; borderBottom?: RuleSpec;
  padding?: number | { top?: number; right?: number; bottom?: number; left?: number };
  width?: number;                            // % of the text width; placed by `align`
  bullet?: "disc" | "circle" | "square" | "dash" | "none";  // unordered list markers
  listNumber?: Numeral;                      // ordered list markers
}

interface RuleSpec { width: number; color?: string; style?: "solid" | "double" | "dashed" | "dotted" }

interface BlockRenderSpec {
  style?: string;                    // the block's text: heading, caption, paragraph
  frameStyle?: string;               // figures and tables: the box around the image or grid
  label?: LabelSpec;                 // caption / heading number
  labelPlacement?: "before" | "after" | "above" | "below";
  startOnPage?: "any" | "next" | "recto";  // the only *block-level* source of page breaks; every region also starts a new page (§3.7)
  numbering?: { counter: string };
  tocDepth?: number | null;          // null = excluded from TOC
}
```

`blocks` and `refs` are keyed by **rule key** of the form
`type[#variant][@region][.depth]`, and every matching key merges, from
general to specific, in exactly this order (`ruleKeys()`):

```
section  →  section@end  →  section.2  →  section@end.2  →
section#chapter  →  section#chapter@end  →  section#chapter.2  →  section#chapter@end.2
```

`.N` is section nesting depth (sections only). `#variant` matches
`attrs.variant`. `@region` matches the block's template region id — it lets a
template override a rule for one region without a new variant, e.g.
`"paragraph@end": { style: "endBody" }` for end-matter body text (§3.7's
`REPORT_V1`). Objects merge key by key, and arrays (label runs) replace. Keys
are validated at publish: the block type must exist, `@region` must name a
declared region, and the depth suffix is allowed on sections only.

**Fonts** are a closed set bundled with the app — Source Serif 4, Source Sans 3
and Source Code Pro — so a document renders the same everywhere and a PDF never
depends on installed fonts or a URL. Renderers declare every face of the
families a document uses and embed them in the PDF; the font package versions
are part of the PDF's `engineVersion`.

Renderers add **no presentation of their own**: a CSS reset removes every
browser default (heading sizes, margins, list markers, table spacing, link
colours), so a template that wants bullets or ruled tables says so
(`core-base@1` does). `styleToCss` (render-dom) is the only place a
`StyleSpec` becomes CSS. A figure's or table's `style` styles its caption, and
`frameStyle` styles the figure box or the table itself, so a caption style
never cascades into table cells.

### 3.6 Authoring — template-driven blocks

A template decides **which blocks an author can insert, what each must contain,
and which text marks are allowed in it**. This is separate from `blocks`, which
only says how a block looks.

```ts
interface AuthoringSpec {
  palette: Record<string, PaletteEntry | null>;  // null removes an inherited entry
}

interface PaletteEntry {
  label: string;                  // "Image", "Chapter"
  base: "section" | "paragraph" | "list" | "figure" | "table"
      | "equation" | "quote" | "code" | "field";
  variant?: string;               // written to attrs.variant (not for sections: §3.9); (base, variant) unique
  defaults?: Record<string, unknown>;   // semantic attrs only, e.g. { numbered: true }
  require?: ("title" | "text" | "alt" | "latex" | "code" | "children")[];
  marks?: "all" | Mark["t"][];    // author marks allowed in this block's text/title
  focus?: "title" | "text" | ...; // where the editor puts the cursor on insert
  children?: string[];            // palette keys inserted as initial children
}
```

- **Compound blocks are compositions of existing semantic types** (base + variant +
  initial children). They are never new content types, so a document renders under
  any template and survives a template switch: an unknown variant falls back to its
  base type.
- **Requirements are diagnostics, not editor locks.** An empty required part is a
  `REQUIRED_MISSING` error at the block, publishing refuses while errors exist, and
  the editor shows the same rule inline. Hard-blocking edits would fight concurrent
  editing.
- **Mark restrictions are enforced by the resolver.** Disallowed marks are stripped
  before labels, macros, or renderers see the text (`MARK_NOT_ALLOWED` warning), and
  the editor disables them. A chapter title with `marks: []` always looks exactly as
  the template says. Generated text such as "Chapter 1" is never author-editable in
  the first place.
- A block whose (type, variant) has no palette entry is a `NOT_IN_PALETTE` warning.
- A template with **no** `authoring` section offers every insertable type, requires
  nothing, and allows all marks. Templates published before authoring keep
  working.
- Publish validation:
  - required and focused parts must exist on the base type;
  - children must be known entries the content rules allow under the base;
  - there must be no self-containment;
  - every entry must build a block that passes `BlockSchema`.

### 3.7 Regions — the template's page sequence

A template declares its regions **open-ended and in document order** — not a
fixed front/body/back. A region is either where authors write (`kind:
"content"`) or a fixed page the template fully owns (`kind: "template"`, e.g.
a cover with the title and author fields but no author-writable blocks).

```ts
interface RegionSpec {
  id: string;
  label: string;
  kind: "content" | "template";
  role?: "front" | "body" | "back";    // portability + predicates (§2.1, §3.2)
  lines?: TemplateLineSpec[];          // template-owned text: all of a template region; a content region's title block
  topLevel?: string[];                 // kind: "content" only — narrows §2.4's region row
  levels?: string[];                   // kind: "content" only — section palette keys by level, from 1 (§3.9)
  pageNumbering: PageNumberingSpec | null;
  header?: RunningSlotsSpec | null;
  footer?: RunningSlotsSpec | null;
  border?: PageBorderSpec | null;
  watermark?: WatermarkSpec | null;    // null: none here; absent: the document's
  startOnPage?: "next" | "recto";      // every region starts a new page; this picks which
}

type TemplateLineSpec =
  | { style?: string; runs: LabelRun[] }
  | { style?: string;                  // the table frame
      fieldTable: { fields: string[]; labelStyle?: string; valueStyle?: string } }
  | { style?: string;                  // aligns and spaces the image
      image: { assetId: `ast_${string}`; width?: number } };   // width: % of the text width, default 30
```

**Content vs. template regions.** A `"content"` region is an open container an
author writes `Block[]` into (optionally narrowed by `topLevel`, §2.4). A
`"template"` region has no author-writable blocks at all — `lines` is a fixed
sequence of template-owned lines (e.g. a cover page's title and a table of the
author, institute and date fields), and the author's only input is filling in
the fields they reference. A template region must have at least one line and
no `topLevel`. A content region may also have `lines`: a title block printed
before the author's blocks on its first page (e.g. the title and fields table
above "1 Introduction" in the target look).

**Lines.** A line is runs (literals and declared fields), a `fieldTable` (one
row per listed field, the row's label being the field's `label` and its value
the field as displayed; date `format`s apply), or an `image` in the flow (a
logo or crest on a cover or title block: an uploaded asset of the template's
workspace, `width` a percentage of the text width, its height following the
image). `style` is the line's style (for an image: its alignment and spacing),
or the table frame's; `labelStyle` and `valueStyle` style the two columns.

**Page numbering.**

```ts
interface PageNumberingSpec {
  numeral: Numeral;                 // template-owned: decimal, lowerRoman, ...
  start: number | "continue";       // "continue" picks up from the previous numbered region
  authorOverride?: boolean;         // default true
}
```

The template defaults the region's first page number (`start`) and owns the
numeral style outright — the numeral never changes per document. The *first
number* is the one thing an author may override, per document, via
`RegionContent.pageStart` (§2.1), written in any numeral form and parsed in
the region's own numeral style (`parseNumeral`): a `lowerRoman` region
accepts `"iii"` or `"III"`; an alpha region accepts letters; any region
accepts plain digits. `authorOverride: false` locks the start to the
template's value (`PAGE_START_LOCKED` if an override is present anyway); an
override that doesn't parse in the region's style is ignored
(`INVALID_PAGE_START`); an override on a region with `pageNumbering: null`
is ignored (`PAGE_START_UNNUMBERED`). `pageNumbering: null` means the
region's pages aren't numbered at all (a cover).

**Running header/footer.** `RunningSlotsSpec` has `left`/`center`/`right`
slots of `LabelRun[]`, plus an optional `style`. Running text is **identical
on every page of the region**, with exactly one exception — a `{ pageNumber:
true }` run, filled in per page by layout (pass 2, §3.3, §5). This is why
header/footer/line runs may only be `lit`, `field` (a declared template
field, never `self.*` — there is no "self" in running text), and
`pageNumber` (header/footer only, and only when the region is numbered):
counters would make the same slot print different text on different pages of
the region, which breaks the "identical except computed runs" invariant.

**Border and page start.** `PageBorderSpec { width, color?, style?, inset? }`
draws a ruled border on every page of the region (e.g. `REPORT_V1`'s `main`
region). `startOnPage` always starts the region on a new page; `"recto"`
additionally forces it to a right-hand page — this is unconditional per
region, unlike `BlockRenderSpec.startOnPage` (§3.5), which is opt-in per
block.

**Watermarks.**

```ts
interface WatermarkSpec {
  items: WatermarkItem[];              // painted in order: later items sit on top
}

type WatermarkItem =
  | (WatermarkPlacement & { text: string; style?: string })      // style: font, size, colour, weight
  | (WatermarkPlacement & { image: { assetId: `ast_${string}`; width?: number } });  // width: % of page width, default 50

interface WatermarkPlacement {
  position?: "top-left" | "top" | "top-right" | "left" | "center" | "right"
           | "bottom-left" | "bottom" | "bottom-right";            // on the text area; default "center"
  offset?: { x?: number; y?: number };   // pt, right and down
  rotate?: number;                       // degrees clockwise, -180–180, default 0
  opacity?: number;                      // 0–1, default 0.15
  layer?: "behind" | "front";            // under the text (default) or over it
}
```

A watermark is a stack of items stamped on every page of a region, like
blocks: text in a style of its own, or an uploaded image, each placed on the
page's text area (its anchor point on the area's, nudged by `offset`, then
turned), faded and layered on its own. Items paint in order, so text after an
image sits on top of it (a logo with "CONFIDENTIAL" across it).
`TemplateSpec.watermark` applies to every region; a region's own `watermark`
replaces it there, and `null` turns it off for that region (e.g. the cover).
Publish requires at least one item, non-empty text, and declared styles. The
resolver puts the effective items, defaults filled in and styles resolved, on
`ResolvedRegion.watermark` (empty text dropped); blank pages (inserted for a
right-hand start) get none, like borders and running bands. An image's asset
belongs to the template's workspace. One mapping places items in both the
paged HTML and the studio canvas (`render-dom` `watermarkItemCss`).

**Example** (abridged from `templates/report.ts`'s `REPORT_V1`: a template
cover, roman-numbered prelims with an institution/page-number footer, a
decimal main matter with a border, and end matter continuing the numbering):

```json
"regions": [
  {
    "id": "cover", "label": "Cover", "kind": "template", "role": "front",
    "lines": [
      { "style": "coverTitle", "runs": [{ "field": "title" }] },
      { "style": "fieldsFrame",
        "fieldTable": { "fields": ["authors", "institution", "reportDate"], "labelStyle": "fieldKey", "valueStyle": "fieldValue" } }
    ],
    "pageNumbering": null, "header": null, "footer": null, "border": null
  },
  {
    "id": "prelims", "label": "Preliminaries", "kind": "content", "role": "front",
    "pageNumbering": { "numeral": "lowerRoman", "start": 1 },
    "footer": { "style": "footerPrelims", "left": [{ "field": "institution" }], "right": [{ "pageNumber": true }] },
    "border": null
  },
  {
    "id": "main", "label": "Report", "kind": "content", "role": "body",
    "topLevel": ["section"],
    "pageNumbering": { "numeral": "decimal", "start": 1 },
    "footer": { "style": "footerMain", "left": [{ "field": "institution" }], "right": [{ "pageNumber": true }] },
    "border": { "width": 0.75, "color": "#333333", "style": "solid", "inset": 24 }
  },
  {
    "id": "end", "label": "End pages", "kind": "content", "role": "back",
    "pageNumbering": { "numeral": "decimal", "start": "continue" },
    "footer": { "style": "footerMain", "center": [{ "pageNumber": true }] },
    "border": null
  }
]
```

### 3.8 Locked skeleton — structure the template provisions

```ts
interface SkeletonEntry {
  slot: string;      // stable name, unique in the template; stored as attrs.slot
  region: string;    // a content region id
  palette: string;   // the palette entry the block is built from (createBlock);
                     // without an authoring palette, an insertable base type
  title?: string;    // a fixed plain-text title (section, figure, table only)
}
```

A template can provision blocks every document must keep, e.g. a thesis's
"Abstract" and "Acknowledgements" sections in its prelims:

```json
"skeleton": [
  { "slot": "abstract", "region": "prelims", "palette": "heading", "title": "Abstract" },
  { "slot": "acknowledgements", "region": "prelims", "palette": "heading", "title": "Acknowledgements" }
]
```

- **Provisioning** (`provisionSkeleton`, pure) runs on the server when a
  document is created — in the same transaction, before anyone opens it — and
  when it switches templates. Each slot not already present gets a block in its
  region, after the slot before it, so skeleton order holds. An unslotted
  top-level block of the same kind (base type and variant) whose title matches
  (case-insensitive) is **adopted** instead of duplicated. Provisioning is
  idempotent.
- **Locked** means the author can't delete the block, change its type or
  variant, or — when the entry has a `title` — change its title. Its content
  (children) stays the author's, and it can move. A locked section's type is
  its level's (§3.9), so moving it where its level means another entry (e.g.
  a prelims Heading into a thesis body, where level 1 is Chapter) retypes it.
- **Enforced** by `PUT /content` (`skeletonProblems` → 400 `locked structure`),
  and in the editor, which undoes any edit that breaks a locked block that was
  intact before it.
- **Template switches** keep slots in the content; a slot the new template
  doesn't declare is just an unlocked block, and comes back locked if the
  document returns to a template that declares it.
- **Publish validation:** slots unique; the region declared and `kind:
  "content"`; the palette entry exists; `title` only on titled bases; the base
  allowed at the region's top level (`ALLOWED_CHILDREN.region` and
  `topLevel`); a section entry is what the region's level 1 is (§3.9); the
  built block passes `BlockSchema`.

### 3.9 Section levels — a section's type comes from where it sits

```ts
interface RegionSpec {
  // …
  levels?: string[];   // section palette keys, from level 1: e.g. ["chapter"], ["part", "chapter"]
}
```

A section's **type** (which section palette entry it is, so its variant, rules,
numbering and allowed marks) is decided by the template from **where it sits**,
never stored in the content: its template region's `levels` at its depth (1 for
a top-level section). Depths past the list are the **plain section entry** (base
`"section"`, no variant; "Heading" in `core-base@1`).

```json
{ "id": "main", "kind": "content", "levels": ["chapter"] }
```

Here every top-level section of the main matter is a Chapter and everything
below is a Heading. A prelims region without `levels` keeps plain headings at
level 1 (Abstract, Acknowledgements).

- **No stray top-level headings.** "Bare H1" doesn't exist in a region whose
  level 1 is Chapter; an author can't produce one, so nothing numbers beside
  the chapters. An unnumbered top-level section (a Preface) is a Chapter with
  `numbered: false`.
- **One type per level per region.** Two kinds at one level in one region
  (chapters interleaved with differently styled interludes) need an attribute
  on the chapter, not a second type.
- **Resolution** (`typeSections`, pure, after region layout) sets each
  section's `attrs.variant` from its level before counters, rules, palette
  matching, computed fields and macros run; a stored variant is overridden.
- **The editor** (which holds sections as flat h1–h6 headings) derives each
  heading's type from its re-nested depth and region. It offers a section
  entry only where some level in reach is that entry (a Heading needs a
  Chapter around it; a Chapter can't go in the prelims), inserts it at that
  level (sibling of the current section, else a child, else shallower), and
  changing a block's type moves it to that type's level. H1–H4 only allow
  levels that keep the type.
- **Template switches** keep depths, so a template that reads levels
  differently changes what sections are (e.g. putting Part at level 1 turns
  chapters into Parts). The switch review lists those changes
  (`sectionTypeChanges`); there's no automatic level shift yet.
- **Publish validation:** `levels` only on content regions and only with a
  palette, at most 6 entries; each is a known palette entry with base
  `"section"`, at one level only; every section entry with a variant is placed
  by some region's `levels`.

---

## 4. Defaults and inheritance

### 4.1 Merge semantics

`extends` resolves by **deep merge where objects merge key-by-key and arrays replace
wholesale.** Array-merge strategies (append? index-align? key-match?) are the usual
source of inexplicable template behaviour; replacement is predictable and debuggable.

Resolution order: `core-base@1` → ... → leaf template. Cycles rejected at publish
time. The flattened spec is hashed and cached as `template_versions.flat_spec`.

### 4.2 `core-base@1` — the system default (excerpt)

The template every other template extends. Three content regions —
`front` (lowerRoman, i, ii, …), `body` (decimal, 1, 2, …; `topLevel: ["section"]`
so only sections sit at the top), `back` (continues `body`'s numbering) — each
carrying its own name as both id and `role` (so counters and predicates can
say "body" without naming this template specifically, §2.1/§3.2). Published
and immutable (§0): `core-base@2` would be a new, separately-published version,
not a rewrite of this one.

```json
{
  "specVersion": 1,
  "extends": null,
  "page": {
    "size": "A4",
    "margins": { "top": 72, "bottom": 72, "inner": 72, "outer": 72 },
    "facing": false
  },
  "regions": [
    { "id": "front", "label": "Front matter", "kind": "content", "role": "front",
      "pageNumbering": { "numeral": "lowerRoman", "start": 1 } },
    { "id": "body", "label": "Body", "kind": "content", "role": "body",
      "topLevel": ["section"],
      "pageNumbering": { "numeral": "decimal", "start": 1 } },
    { "id": "back", "label": "Back matter", "kind": "content", "role": "back",
      "pageNumbering": { "numeral": "decimal", "start": "continue" } }
  ],
  "fields": {
    "title":  { "type": "richText", "required": true,  "label": "Title" },
    "author": { "type": "string",   "required": false, "label": "Author", "default": "" }
  },
  "counters": {
    "section1": { "incrementOn": { "types": ["section"], "depth": 1, "role": "body", "where": { "numbered": true } },
                  "resetBy": null, "startAt": 1, "numeral": "decimal" },
    "section2": { "incrementOn": { "types": ["section"], "depth": 2, "where": { "numbered": true } },
                  "resetBy": "section1", "startAt": 1, "numeral": "decimal" },
    "figure":   { "incrementOn": { "types": ["figure"], "where": { "numbered": true } },
                  "resetBy": "section1", "startAt": 1, "numeral": "decimal" },
    "table":    { "incrementOn": { "types": ["table"], "where": { "numbered": true } },
                  "resetBy": "section1", "startAt": 1, "numeral": "decimal" }
  },
  "styles": {
    "base":       { "font": "Source Serif 4", "size": 11, "leading": 1.45, "color": "#111111" },
    "body":       { "inherit": "base", "align": "justify", "spaceAfter": 0, "indentFirstLine": 18, "widows": 2, "orphans": 2 },
    "h1":         { "inherit": "base", "size": 22, "bold": true, "spaceBefore": 0, "spaceAfter": 18, "keepWithNext": true },
    "h2":         { "inherit": "base", "size": 15, "bold": true, "spaceBefore": 18, "spaceAfter": 8, "keepWithNext": true },
    "caption":    { "inherit": "base", "size": 9.5, "leading": 1.3, "align": "center", "spaceBefore": 6 },
    "captionNum": { "bold": true },
    "tocEntry1":  { "inherit": "base", "size": 11, "spaceBefore": 8 },
    "tocEntry2":  { "inherit": "base", "size": 10.5, "indentLeft": 18 }
  },
  "blocks": {
    "paragraph": { "style": "body" },
    "section":   { "style": "h1", "numbering": { "counter": "section1" }, "tocDepth": 1,
                   "label": { "runs": [{ "counter": "section1" }, { "lit": "  " }] }, "labelPlacement": "before" },
    "figure":    { "style": "caption", "labelPlacement": "below",
                   "label": { "runs": [
                     { "lit": "Figure ", "style": "captionNum" },
                     { "counter": "figure", "style": "captionNum" },
                     { "lit": ": " },
                     { "field": "self.title" }
                   ]}},
    "table":     { "style": "caption", "labelPlacement": "above",
                   "label": { "runs": [
                     { "lit": "Table ", "style": "captionNum" },
                     { "counter": "table", "style": "captionNum" },
                     { "lit": ": " },
                     { "field": "self.title" }
                   ]}}
  },
  "refs": {
    "section": { "full":       { "runs": [{ "lit": "Section " }, { "counter": "section1" }] },
                 "numberOnly": { "runs": [{ "counter": "section1" }] } },
    "figure":  { "full":       { "runs": [{ "lit": "Figure " }, { "counter": "figure" }] },
                 "numberOnly": { "runs": [{ "counter": "figure" }] } },
    "table":   { "full":       { "runs": [{ "lit": "Table " }, { "counter": "table" }] },
                 "numberOnly": { "runs": [{ "counter": "table" }] } }
  },
  "generated": [],
  "authoring": {
    "palette": {
      "paragraph": { "label": "Text",    "base": "paragraph", "focus": "text" },
      "heading":   { "label": "Heading", "base": "section", "focus": "title", "children": ["paragraph"] },
      "list":      { "label": "List",    "base": "list" },
      "figure":    { "label": "Image",   "base": "figure", "focus": "title" },
      "table":     { "label": "Table",   "base": "table", "focus": "title" },
      "code":      { "label": "Code",    "base": "code", "focus": "code" },
      "quote":     { "label": "Quote",   "base": "quote" },
      "equation":  { "label": "Equation","base": "equation", "focus": "latex" }
    }
  },
  "onUnknownBlock": "fallbackParagraph"
}
```

A template author overriding only caption styling writes ~10 lines, not 300. That is
the entire point of having a base.

### 4.3 A real template — `tpl_thesis@3` (extends base)

Abridged — regions follow §3.7's shape; the full version is
`templates/thesis.ts`'s `THESIS_V1`, which places its cover/prelims/main/end
regions exactly this way and uses `prelims` for front-matter placement):

```json
{
  "specVersion": 1,
  "extends": { "id": "core-base", "version": 1 },

  "page": {
    "size": "A4",
    "margins": { "top": 85, "bottom": 85, "inner": 99, "outer": 64 },
    "facing": true
  },

  "regions": [
    { "id": "cover", "label": "Title page", "kind": "template", "role": "front",
      "lines": [{ "style": "coverTitle", "runs": [{ "field": "title" }] }],
      "pageNumbering": null },
    { "id": "prelims", "label": "Preliminaries", "kind": "content", "role": "front",
      "pageNumbering": { "numeral": "lowerRoman", "start": 1 } },
    { "id": "main", "label": "Chapters", "kind": "content", "role": "body",
      "topLevel": ["section"], "startOnPage": "recto",
      "pageNumbering": { "numeral": "decimal", "start": 1 } },
    { "id": "end", "label": "End matter", "kind": "content", "role": "back",
      "pageNumbering": { "numeral": "decimal", "start": "continue" } }
  ],

  "fields": {
    "title":       { "type": "richText", "required": true, "label": "Thesis title" },
    "author":      { "type": "string",   "required": true, "label": "Candidate" },
    "supervisor":  { "type": "string",   "required": true, "label": "Supervisor" },
    "institution": { "type": "string",   "required": true, "label": "Institution",
                     "default": "University of Edinburgh" },
    "submittedOn": { "type": "date",     "required": true, "label": "Submission date",
                     "format": "MMMM yyyy" },
    "figureCount": { "type": "number",   "label": "Number of figures",
                     "computed": { "fn": "count", "of": { "types": ["figure"] } } },
    "bodyWords":   { "type": "number",   "label": "Word count",
                     "computed": { "fn": "wordCount", "of": { "role": "body" } } }
  },

  "counters": {
    "chapter": { "incrementOn": { "types": ["section"], "depth": 1, "role": "body", "where": { "numbered": true } },
                 "resetBy": null, "startAt": 1, "numeral": "decimal" },
    "figure":  { "incrementOn": { "types": ["figure"], "where": { "numbered": true } },
                 "resetBy": "chapter", "startAt": 1, "numeral": "decimal" },
    "appendix": { "incrementOn": { "types": ["section"], "depth": 1, "role": "back" },
                  "resetBy": null, "startAt": 1, "numeral": "upperAlpha" }
  },

  "styles": {
    "h1":          { "inherit": "base", "size": 24, "bold": true, "spaceAfter": 28 },
    "chapterNum":  { "inherit": "base", "size": 13, "smallCaps": true, "color": "#6b6b6b", "spaceAfter": 4 },
    "caption":     { "inherit": "base", "size": 9.5, "leading": 1.3, "align": "left", "spaceBefore": 8 },
    "captionNum":  { "bold": false },
    "captionTitle":{ "italic": true }
  },

  "blocks": {
    "section": {
      "style": "h1",
      "numbering": { "counter": "chapter" },
      "startOnPage": "recto",
      "tocDepth": 1,
      "labelPlacement": "above",
      "label": { "style": "chapterNum",
                 "runs": [{ "lit": "Chapter " }, { "counter": "chapter" }] }
    },
    "figure": {
      "style": "caption",
      "labelPlacement": "below",
      "label": { "runs": [
        { "counter": "chapter", "style": "captionNum" },
        { "lit": ".",           "style": "captionNum" },
        { "counter": "figure",  "style": "captionNum" },
        { "lit": ": " },
        { "field": "self.title", "style": "captionTitle" }
      ]}
    }
  },

  "generated": [
    {
      "id": "gen_toc",
      "macro": "toc",
      "title": "Contents",
      "place": { "region": "prelims", "order": 30 },
      "options": { "maxDepth": 2 },
      "entries": {
        "1": { "style": "tocEntry1", "leader": "dots", "showPage": true,
               "runs": [{ "counter": "chapter" }, { "lit": "  " }, { "field": "self.title" }],
               "unnumbered": { "runs": [{ "field": "self.title" }] } },
        "2": { "style": "tocEntry2", "leader": "dots", "showPage": true,
               "runs": [{ "field": "self.title" }] }
      }
    },
    {
      "id": "gen_lof",
      "macro": "listOfFigures",
      "title": "List of Figures",
      "place": { "region": "prelims", "order": 40 },
      "entries": {
        "1": { "style": "tocEntry1", "leader": "dots", "showPage": true,
               "runs": [{ "counter": "chapter" }, { "lit": "." }, { "counter": "figure" },
                        { "lit": "  " }, { "field": "self.title" }] }
      }
    }
  ],

  "onUnknownBlock": "error"
}
```

Note `figure.label` is **exactly** the requirement: `<chapter>.<figure>: <title>`,
number in regular weight, title italic, at caption size — expressed as data, with no
code change and no editor involvement.

---

## 5. Resolution pipeline

Two passes, because **page numbers require layout and layout requires resolved
content.** Every system that gets this wrong ends up with a TOC that can't show page
numbers.

```
                    ┌─────────────── pass 1: resolve ───────────────┐
content ──┐
fields ───┼──► flatten template ──► compute counters ──► build labels
template ─┘                               │                   │
                                          ▼                   ▼
                              materialize generated pages, resolve refs
                                          │
                                          ▼
                               ResolveResult (pageRefsPending: [...])
                                          │
                    ┌───────────── pass 2: layout ─────────────┐
                                          ▼
                              paginate (DOM preview | PDF engine)
                                          │
                                          ▼
                                  pageMap: blockId → page
                                          │
                                          ▼
      backfill page refs / pageNumber runs / "continue" starts / TOC pages  ──► final
```

```ts
interface ResolveResult {
  resolverVersion: string;
  page: PageSetup;                  // the template's, so renderers need nothing else
  regions: ResolvedRegion[];        // template regions, in document order (§3.7)
  generated: ResolvedGenerated[];   // one entry per `generated[]` page
  fields: Record<string, unknown>;  // author values + template defaults + computed
  diagnostics: Diagnostic[];
  pageRefsPending: string[];        // ids needing pass 2
}

interface Diagnostic {
  severity: "error" | "warning";
  code: DiagnosticCode;            // closed set, see below
  blockId?: BlockId;
  message: string;
}
```

`DiagnosticCode` is a closed union (plus `MacroDiagnosticCode`, from whichever
macro package is in use):

| Code | Meaning |
|---|---|
| `UNRESOLVED_REF` | A `RefAtom`'s `target` matches no `labelKey`. |
| `MISSING_REQUIRED_FIELD` | A declared required field has no value. |
| `UNKNOWN_FIELD` | A field run or `FieldBlock` names an undeclared field. |
| `UNKNOWN_BLOCK_TYPE` | A block's `type` has no template rule. |
| `UNDECLARED_COUNTER` | A label run or counter rule names an undeclared counter. |
| `UNKNOWN_STYLE` | A `blocks.*.style`, label run, or generated-entry style names an undeclared style. |
| `DUPLICATE_LABEL_KEY` | Two blocks share a `labelKey`. |
| `PAGE_REF_PENDING` | A ref or generated entry needs a page pass 1 can't resolve yet (informational; the id is also in `pageRefsPending`). |
| `UNKNOWN_MACRO` | `generated[].macro` names a macro not registered. |
| `INVALID_MACRO_OPTIONS` | `generated[].options` fails the macro's schema. |
| `REQUIRED_MISSING` | An authoring-required part (e.g. a figure's title) is missing. |
| `MARK_NOT_ALLOWED` | A mark the authoring spec disallows for that block/variant was used. |
| `NOT_IN_PALETTE` | The template's authoring palette doesn't offer this block type/variant. |
| `UNKNOWN_VARIANT` | `attrs.variant` has no matching `blocks["<type>#<variant>"]` rule; rendered as the plain type. |
| `MISSING_ENTRY_FORMAT` | A macro's generated page has no `entries[depth]` format for some depth. |
| `UNKNOWN_GENERATED` | A `GeneratedBlock.attrs.generatedId` names no `generated[]` entry. |
| `UNKNOWN_REGION` | `generated[].place.region` names no declared region. |
| `REGION_REMAPPED` | Content named a region the template doesn't declare; its blocks moved to a region with matching `role` (§2.1). |
| `TEMPLATE_REGION_CONTENT` | Content held blocks for a `kind: "template"` region; they're dropped. |
| `TOP_LEVEL_NOT_ALLOWED` | A top-level block's type isn't in `ALLOWED_CHILDREN.region`. |
| `INVALID_PAGE_START` | A region's `pageStart` doesn't parse in the region's numeral style. |
| `PAGE_START_LOCKED` | `pageStart` was given but `pageNumbering.authorOverride` is `false`. |
| `PAGE_START_UNNUMBERED` | `pageStart` was given for a region with no `pageNumbering`. |
| `COMPUTED_FIELD_ERROR` | A `ComputedExpr` threw or returned an invalid value. |
| `COMPUTED_FIELD_WRITTEN` | Content stored a value for a computed field; it's ignored. |
| `PAGE_MAP_UNSTABLE` | Pass 2 hit its iteration cap (3 layouts) with page numbers still moving; some may be off. Added by the paginator, not `resolve`. |

Resolution **never throws on content problems** — it emits diagnostics and keeps
going, so the editor can show inline warnings while the publish endpoint refuses on
`severity: "error"`.

Adjacent label runs with identical resolved styles are merged, so renderers receive
minimal run lists.

**What pass 1 leaves for pass 2 (layout) to fill in:**
- **`{ pageNumber: true }` placeholder runs** in every region's resolved
  `header`/`footer` (`ResolvedSlots`): the current page's number, so they
  differ per page;
- **`display: "page"` refs:** their runs hold a `pageNumber` placeholder for
  the target's page;
- **`ResolvedGeneratedEntry.pages`:** `null` until layout fills in the pages
  of `pageKeys`;
- **`pageNumbering.start === "continue"`** regions: the first number depends
  on how many numbered pages came before.

**Pass 2** (render-dom `paginate`, used by the PDF and the live preview alike):

```ts
// What pagination observed: each page's region, and each block's first page.
interface PageLayout { pages: { region: string; blank?: boolean }[]; blocks: Record<BlockId, number> }
// Displayed numbers: per page (null = none shown), and per block.
interface PageMap { pages: (string | null)[]; blocks: Record<BlockId, string> }

computePageMap(regions, layout): PageMap      // pure (resolver)
applyPageMap(pass1, map): ResolveResult       // pure (resolver): fills entries and page refs
```

1. Paginate the pass-1 result (Paged.js), read the `PageLayout`.
2. `computePageMap`: each region's numbering starts on its first page, at
   `start` (template default or author override), or for `"continue"` one past
   the last number shown before it (1 if none). Unnumbered regions show no
   number and don't advance the count. A blank page (inserted to start a region
   on a right-hand page) belongs to the region before it, counts, and shows no
   number.
3. If anything waits on pages (`pageRefsPending`), `applyPageMap` to the
   pass-1 result, paginate again, and repeat until the map stops changing, at
   most 3 layouts; then `PAGE_MAP_UNSTABLE`. A target missing from the layout
   shows `??`; one on an unnumbered page shows nothing. `PAGE_REF_PENDING`
   diagnostics are dropped once filled.
4. Write `map.pages` into the running headers/footers of the final layout.

### Resolved document — figure 2.3

A `ResolvedBlock` is flat — no `computed` envelope; counters, number, label, and
style sit directly on it. `region` names which `ResolvedRegion` it came from.

```json
{
  "id": "blk_fig_enc",
  "type": "figure",
  "attrs": {
    "assetId": "ast_7m2qc",
    "alt": "Six stacked encoder layers with shared attention heads",
    "numbered": true,
    "labelKey": "fig:encoder",
    "variant": "wide"
  },
  "region": "main",
  "depth": 2,
  "counters": { "chapter": 2, "figure": 3 },
  "variant": "wide",
  "paletteKey": "figure#wide",
  "number": "2.3",
  "label": {
    "placement": "below",
    "runs": [
      { "text": "2.3: ", "style": { "size": 9.5, "italic": false } },
      { "text": "Encoder stack with shared attention heads",
        "style": { "size": 9.5, "italic": true } }
    ],
    "text": "2.3: Encoder stack with shared attention heads",
    "includesTitle": false
  },
  "style": {
    "font": "Source Serif 4", "size": 9.5, "leading": 1.3,
    "align": "left", "spaceBefore": 8, "color": "#111111"
  }
}
```

A block's own page isn't a field on `ResolvedBlock` — pass 2 tracks pages by id
(`pageMap`), and `pageRefsPending` lists which ids matter (refs, generated-entry
`pageKeys`).

### Resolved cross-reference

Author inserted `RefAtom { target: "fig:encoder", display: "full" }` inside a
paragraph. The resolver emits a `ResolvedInline`:

```json
{ "type": "ref", "target": "fig:encoder", "targetId": "blk_fig_enc",
  "resolvedLabel": "Figure 2.3", "runs": [{ "text": "Figure 2.3" }] }
```

`resolvedLabel` is `"??"` while `blk_fig_enc` isn't resolved yet (unknown
`labelKey`); `blk_fig_enc` is also added to `pageRefsPending` when `display`
needs its page, so pass 2 can fill it in.

### Generated pages (macros)

`generated[]` entries name a **macro** from `@block-editor/macros`: `toc`,
`listOfFigures`, `listOfTables`, `abbreviations`, and more over time.
- The macro decides **what** is collected. Its `options` are validated against the
  macro's schema at publish.
- The template decides **how** entries look, with `entries[depth]` runs, where
  `self.*` reads the macro's entry fields.
- `unnumbered` is an alternative format for targets that have a numbering rule but
  weren't numbered. Without a `style` of its own it keeps the entry's.

**Placement:**
- A generated page sits after its region's content, in ascending `place.order`,
  unless the content pins it with a `GeneratedBlock` of that id.
- Its title style and pagination come from the `blocks["generated"]` and
  `blocks["generated#<id>"]` rules.

### Resolved TOC (after pass 2)

The page's position is an ordinary resolved block,
`{ "type": "generated", "attrs": { "generatedId": "gen_toc" }, "breakBefore": "recto", ... }`.
Its content is in `ResolveResult.generated`:

```json
{
  "id": "gen_toc",
  "macro": "toc",
  "title": "Contents",
  "place": { "region": "prelims", "order": 30 },
  "entries": [
    { "depth": 1, "targetId": "blk_ch_intro", "runs": [{ "text": "1  Introduction" }],
      "leader": "dots", "showPage": true, "pageKeys": ["blk_ch_intro"], "pages": ["1"] },
    { "depth": 2, "targetId": "blk_s_arch", "runs": [{ "text": "2.1  Architecture" }],
      "leader": "dots", "showPage": true, "pageKeys": ["blk_s_arch"], "pages": ["39"] }
  ]
}
```

`pages` is `null` after pass 1. Every id in `pageKeys` is listed in
`pageRefsPending` so that layout can fill them in.

The TOC is a *query result*. No author can edit it, no author can desynchronize it,
and the template author controls only its formatting — exactly the requirement.

---

## 6. Annotations

### 6.1 Anchoring

```ts
interface Annotation {
  id: `ann_${string}`;
  docId: string;
  threadId: `thr_${string}`;
  kind: "comment" | "suggestion" | "highlight";
  status: "open" | "resolved" | "dismissed" | "orphaned";
  anchor: Anchor;
  quote: string;                  // denormalized, for display when orphaned
  body?: Inline[];                // comment text
  patch?: SuggestionPatch;        // kind === "suggestion"
  createdBy: string;
  createdAt: string;
  resolvedBy?: string;
  resolvedAt?: string;
}

type Anchor =
  | { kind: "doc" }
  | { kind: "block"; blockId: BlockId }
  | { kind: "textRange"; blockId: BlockId; field: "text" | "title";
      start: string; end: string;      // base64 Y.encodeRelativePosition
      anchoredAtVersion: number };
```

**Relative positions, never integer offsets.** A stored offset of 120 is wrong the
moment anyone inserts a character before it; `Y.createAbsolutePositionFromRelativePosition`
survives arbitrary concurrent editing and returns `null` when the anchored content is
gone — which is the signal to transition the annotation to `orphaned` and fall back
to displaying `quote`. Orphaning is a first-class state, not data loss.

### 6.2 Attribution

Two distinct needs, two mechanisms:

**Who wrote this annotation** → `annotations.created_by`. Trivial.

**Who wrote this sentence** → derived from Yjs. Every Yjs item carries the `clientID`
that produced it, so authorship is already in the CRDT — but **`clientID` is random
per session and meaningless without a persisted map.** Record it on first update of
every session:

```
doc_client_identities(doc_id, client_id) → user_id
```

Without this table, text provenance is permanently unrecoverable from existing
history. It must exist from day one. (The current `document_updates.client_id` /
`user_id` columns are already most of the way there.)

### 6.3 Suggestions

```ts
type SuggestionPatch =
  | { op: "replaceText"; blockId: BlockId; start: string; end: string; with: Inline[] }
  | { op: "insertBlock"; afterId: BlockId | null; parentId: BlockId | null; block: Block }
  | { op: "deleteBlock"; blockId: BlockId }
  | { op: "setAttr"; blockId: BlockId; path: string; value: unknown };
```

A suggestion is a *proposed patch against content*, held outside content until
accepted. Accepting applies it as a normal Yjs transaction attributed to the
accepting user, and writes an audit entry naming the original suggester.

---

## 7. Snapshots

A snapshot is an immutable, reproducible bundle. It must freeze **content + field
values + template version + annotations + resolver version** together. Freezing only
content — which the current schema does — produces a snapshot whose PDF changes when
someone later edits the template.

```ts
interface Snapshot {
  id: `snp_${string}`;
  docId: string;
  label: string;
  description?: string;

  yjsState: Buffer;                 // full state — enables exact restore/branch
  contentJson: ContentDoc;          // materialized, human-diffable
  contentHash: string;              // sha256 of canonical JSON
  contentVersion: number;

  templateId: string;
  templateVersion: number;
  templateHash: string;

  fieldValues: Record<string, unknown>;

  resolverVersion: string;
  macroSet: string[];               // registered macro names, sorted
  resolvedHash: string | null;      // H(contentHash, templateHash, fieldValuesHash,
                                    //   resolverVersion, macroSet); null until built

  annotations: Annotation[];        // frozen copy, not a live FK
  clientIdentities: Record<number, string>;

  createdBy: string;
  createdAt: string;
}
```

Annotations are **copied, not referenced.** A snapshot labelled "submitted to
committee" must show the review state as it was at submission; a live FK would let
later resolutions mutate history.

### Example — annotated snapshot

```json
{
  "id": "snp_01JQ8X4M2K",
  "docId": "doc_9f2ab",
  "label": "Submitted to committee",
  "description": "Frozen at submission deadline.",

  "contentHash": "sha256:4f1c9e…a071",
  "contentVersion": 11842,

  "templateId": "tpl_thesis",
  "templateVersion": 3,
  "templateHash": "sha256:9ab22c…ff10",

  "fieldValues": {
    "title": [{ "text": "Transformer Attention in Low-Resource MT" }],
    "author": "A. G. Pattanshetty",
    "supervisor": "Dr. R. Mehta",
    "institution": "University of Edinburgh",
    "submittedOn": "2026-04-02",
    "figureCount": 23,
    "bodyWords": 41208
  },

  "resolverVersion": "1.4.0",
  "resolvedHash": "sha256:61ba07…9c3d",

  "clientIdentities": { "2847193021": "usr_akshaj", "991044117": "usr_rmehta" },

  "annotations": [
    {
      "id": "ann_01JQ8W7T",
      "threadId": "thr_01JQ8W7S",
      "kind": "comment",
      "status": "open",
      "anchor": {
        "kind": "textRange", "blockId": "blk_p_412", "field": "text",
        "start": "AQTfkZ2WAQAFCg==", "end": "AQTfkZ2WAQAFHQ==",
        "anchoredAtVersion": 11790
      },
      "quote": "attention collapses under 10k pairs",
      "body": [{ "text": "Needs a citation — see Tang et al." }],
      "createdBy": "usr_rmehta",
      "createdAt": "2026-04-01T09:12:44Z"
    },
    {
      "id": "ann_01JQ8W9Q",
      "threadId": "thr_01JQ8W9P",
      "kind": "suggestion",
      "status": "orphaned",
      "anchor": {
        "kind": "textRange", "blockId": "blk_p_377", "field": "text",
        "start": "AQTfkZ2WAQACBA==", "end": "AQTfkZ2WAQACFA==",
        "anchoredAtVersion": 11402
      },
      "quote": "we show empirically that",
      "patch": {
        "op": "replaceText", "blockId": "blk_p_377",
        "start": "AQTfkZ2WAQACBA==", "end": "AQTfkZ2WAQACFA==",
        "with": [{ "text": "we demonstrate that" }]
      },
      "createdBy": "usr_rmehta",
      "createdAt": "2026-03-28T16:40:02Z"
    }
  ],

  "artifacts": [
    { "kind": "pdf", "storageKey": "snapshots/snp_01JQ8X4M2K/thesis.pdf",
      "sha256": "sha256:c0ff33…be71", "bytes": 4821994, "pageCount": 118,
      "engineVersion": "paged-chromium/126.0" }
  ],

  "createdBy": "usr_akshaj",
  "createdAt": "2026-04-02T23:51:07Z"
}
```

`ann_01JQ8W9Q` is `orphaned` — the anchored text was rewritten before submission, so
the relative position no longer resolves. The annotation is preserved with its quote
rather than deleted or silently reattached to the wrong sentence.

---

## 8. Persistence (Prisma)

Additions and changes to `packages/db/prisma/schema.prisma`. Existing
`User`/`Workspace`/`Role`/authz models are unchanged.

```prisma
model Document {
  id              String   @id @default(cuid())
  workspaceId     String   @map("workspace_id")
  title           String                                  // denormalized from fieldValues.title
  templateId      String   @map("template_id")
  templateVersion Int      @map("template_version")
  fieldValues     Json     @default("{}") @map("field_values")
  contentVersion  BigInt   @default(0) @map("content_version")
  schemaVersion   Int      @default(1) @map("schema_version")
  visibility      Visibility @default(PRIVATE)            // default closed
  provisionedAt   DateTime? @map("provisioned_at")         // null => not connectable
  createdById     String   @map("created_by")
  createdAt       DateTime @default(now()) @map("created_at")
  updatedAt       DateTime @updatedAt @map("updated_at")
  deletedAt       DateTime? @map("deleted_at")

  template  TemplateVersion @relation(fields: [templateId, templateVersion],
                                      references: [templateId, version])
  checkpoint  DocumentCheckpoint?
  annotations Annotation[]
  snapshots   Snapshot[]

  @@index([workspaceId, deletedAt])
  @@map("documents")
}

model DocumentCheckpoint {
  documentId  String   @id @map("document_id")
  state       Bytes                                        // Y.encodeStateAsUpdate
  stateVector Bytes    @map("state_vector")
  throughSeq  BigInt   @map("through_seq")
  contentJson Json     @map("content_json")                // materialized ContentDoc
  contentHash String   @map("content_hash")
  updatedAt   DateTime @updatedAt @map("updated_at")

  document Document @relation(fields: [documentId], references: [id], onDelete: Cascade)
  @@map("document_checkpoints")
}

model DocumentUpdate {
  documentId String   @map("document_id")
  seq        BigInt   @default(autoincrement())
  update     Bytes
  clientId   BigInt   @map("client_id")
  userId     String?  @map("user_id")
  createdAt  DateTime @default(now()) @map("created_at")

  @@id([documentId, seq])
  @@index([documentId, createdAt])
  @@map("document_updates")
}

model DocumentClientIdentity {
  documentId String   @map("document_id")
  clientId   BigInt   @map("client_id")
  userId     String   @map("user_id")
  sessionId  String   @map("session_id")
  firstSeen  DateTime @default(now()) @map("first_seen")

  @@id([documentId, clientId])
  @@map("document_client_identities")
}

model Template {
  id          String   @id @default(cuid())
  workspaceId String?  @map("workspace_id")                // null => system template
  slug        String
  name        String
  description String?
  createdById String   @map("created_by")
  createdAt   DateTime @default(now()) @map("created_at")

  versions TemplateVersion[]
  @@unique([workspaceId, slug])
  @@map("templates")
}

model TemplateVersion {
  templateId  String   @map("template_id")
  version     Int
  status      TemplateStatus @default(DRAFT)
  spec        Json                                         // authored TemplateSpec
  flatSpec    Json     @map("flat_spec")                   // after extends-resolution
  specHash    String   @map("spec_hash")
  extendsId      String? @map("extends_id")
  extendsVersion Int?    @map("extends_version")
  publishedAt DateTime? @map("published_at")
  createdById String   @map("created_by")
  createdAt   DateTime @default(now()) @map("created_at")

  template  Template   @relation(fields: [templateId], references: [id], onDelete: Cascade)
  documents Document[]
  snapshots Snapshot[]

  @@id([templateId, version])
  @@map("template_versions")
}

model Annotation {
  id          String   @id @default(cuid())
  documentId  String   @map("document_id")
  threadId    String   @map("thread_id")
  kind        AnnotationKind
  status      AnnotationStatus @default(OPEN)
  anchor      Json
  quote       String?
  body        Json?
  patch       Json?
  createdById String   @map("created_by")
  createdAt   DateTime @default(now()) @map("created_at")
  resolvedById String? @map("resolved_by")
  resolvedAt  DateTime? @map("resolved_at")

  document Document @relation(fields: [documentId], references: [id], onDelete: Cascade)

  @@index([documentId, status])
  @@index([threadId])
  @@map("annotations")
}

model Snapshot {
  id               String   @id @default(cuid())
  documentId       String   @map("document_id")
  label            String
  description      String?
  yjsState         Bytes    @map("yjs_state")
  contentJson      Json     @map("content_json")
  contentHash      String   @map("content_hash")
  contentVersion   BigInt   @map("content_version")
  templateId       String   @map("template_id")
  templateVersion  Int      @map("template_version")
  templateHash     String   @map("template_hash")
  fieldValues      Json     @map("field_values")
  resolverVersion  String   @map("resolver_version")
  resolvedHash     String?  @map("resolved_hash")
  annotations      Json     @default("[]")                 // frozen copy
  clientIdentities Json     @default("{}") @map("client_identities")
  createdById      String   @map("created_by")
  createdAt        DateTime @default(now()) @map("created_at")

  document  Document        @relation(fields: [documentId], references: [id], onDelete: Cascade)
  template  TemplateVersion @relation(fields: [templateId, templateVersion],
                                      references: [templateId, version])
  artifacts SnapshotArtifact[]

  @@index([documentId, createdAt])
  @@map("snapshots")
}

model SnapshotArtifact {
  id            String   @id @default(cuid())
  snapshotId    String   @map("snapshot_id")
  kind          ArtifactKind
  storageKey    String   @map("storage_key")
  sha256        String
  bytes         BigInt
  pageCount     Int?     @map("page_count")
  engineVersion String   @map("engine_version")
  createdAt     DateTime @default(now()) @map("created_at")

  snapshot Snapshot @relation(fields: [snapshotId], references: [id], onDelete: Cascade)
  @@map("snapshot_artifacts")
}

model Asset {
  id          String   @id @default(cuid())
  workspaceId String   @map("workspace_id")
  storageKey  String   @map("storage_key")
  mime        String
  bytes       BigInt
  width       Int?
  height      Int?
  sha256      String
  createdById String   @map("created_by")
  createdAt   DateTime @default(now()) @map("created_at")

  @@unique([workspaceId, sha256])                          // dedupe
  @@map("assets")
}

enum Visibility        { PRIVATE WORKSPACE LINK PUBLIC }
enum TemplateStatus    { DRAFT PUBLISHED DEPRECATED }
enum AnnotationKind    { COMMENT SUGGESTION HIGHLIGHT }
enum AnnotationStatus  { OPEN RESOLVED DISMISSED ORPHANED }
enum ArtifactKind      { PDF HTML DOCX }
```

### Required DB-level guards

```sql
-- published template versions are immutable
-- (migration 20261220100000_template_version_immutable)
create or replace function tpl_immutable() returns trigger as $$
begin
  if old.status = 'PUBLISHED' then
    raise exception 'template version %@% is published and immutable',
      old.template_id, old.version;
  end if;
  return new;
end $$ language plpgsql;

create trigger tpl_no_update before update on template_versions
  for each row execute function tpl_immutable();

-- query the materialized content model
create index doc_content_gin on document_checkpoints using gin (content_json jsonb_path_ops);
```

---

## 9. Deltas from the current schema

| # | Current | Required | Why |
|---|---|---|---|
| 1 | `Snapshot.lexicalState Json` | `contentJson` + `yjsState` + `contentHash` | Lexical state is an editor detail; snapshots must be renderer-independent and verifiable |
| 2 | Snapshots don't pin a template | `templateId` + `templateVersion` + `templateHash` | otherwise published PDFs mutate when templates are edited |
| 3 | `Template.schema Json`, mutated in place via `updatedAt` | `TemplateVersion` with immutability trigger | same reason; in-place template edits are retroactive |
| 4 | `Document` has no template reference | `templateId` + `templateVersion` FK | documents are currently unbound to any template |
| 5 | `TemplateVariable.defaultValue String`, `DocumentVariable.value String` | typed `FieldSpec` + `fieldValues Json` | strings can't express rich text, dates, assets, or computed fields |
| 6 | No annotations table | `Annotation` with relative-position anchors | requirement 1 |
| 7 | No materialized content | `DocumentCheckpoint.contentJson` + GIN index | nothing can currently query the document without mounting Lexical |
| 8 | `Document.isPublic @default(true)` | `visibility @default(PRIVATE)` | a SaaS product must default closed |
| 9 | No `provisionedAt` | server provisions before first connect | removes the concurrent-blank-document race structurally |
| 10 | No assets table | `Asset` with content-hash dedupe | figures currently have nothing to point at |

---

## 10. Validation invariants

Enforced by the Yjs update validator on write and re-checked at publish:

**Content**
1. `id` unique within the document; `id` and `type` never mutate after creation.
2. Region ids match `RegionIdSchema` (`/^[a-z][A-Za-z0-9_-]*$/`).
3. Parent/child types obey §2.4 (`ALLOWED_CHILDREN.region` at the top level of
   every region); no cycles; `children` only on container types.
4. `labelKey` unique within the document when present.
5. `figure.attrs.assetId` references an `Asset` in the same workspace
   (`"ast_pending"` until the author uploads one; renderers show a placeholder).
   Assets are PNG, JPEG, GIF or WebP (told by their bytes), at most 10 MB,
   content-addressed and never changed once stored (object storage, key
   `assets/<workspaceId>/<sha256>`); the PDF embeds them.
6. Every `RefAtom.target` resolves to an existing `labelKey` → else `UNRESOLVED_REF`.

**Template (at publish)**
7. `extends` chain terminates, has no cycles, and all referenced versions are `PUBLISHED`.
8. Every `{ counter }` in any `label`, `refs`, or `generated.entries` is declared in `counters`.
9. Every `counters[*].resetBy` names a declared counter; the reset graph is acyclic.
10. Every `{ field }` run names a declared field or `self.*` for the block's own attrs.
11. Every `styles[*].inherit` resolves; inheritance graph acyclic.
12. Every `generated[*].place.region` is a declared region and `id` values are unique.
13. Every `counters[*].incrementOn.region` is a declared region.
14. A `@region` suffix in any `blocks`/`refs` rule key (§3.5) names a declared region.
14a. `skeleton` entries are valid (§3.8).

**Regions (at publish)** — `validateRegions()`:
15. At least one region is declared, and at least one is `kind: "content"`.
16. Region ids are unique.
17. A `kind: "template"` region has `lines` and no `topLevel`; a `kind: "content"`
    region has no `lines`. (The two settings are mutually exclusive by kind.)
18. `topLevel` lists only types in `ALLOWED_CHILDREN.region`. `levels` (content
    regions with a palette only) lists section palette entries, each at one
    level, at most 6; every section entry with a variant is placed by some
    region's `levels` (`validateLevels`, §3.9).
19. Runs in `lines`/`header`/`footer` can't use `{ counter }` (running text is
    identical on every page); `{ field }` runs there must name a declared
    field, never `self.*`.
20. `{ pageNumber }` runs are only allowed in `header`/`footer`, and only when
    the region declares `pageNumbering`.

**Documents**
21. All `fields` with `required: true` and no `default` have a value before publish.
22. `fieldValues` keys are a subset of declared fields; computed fields are not
    writable; each value fits its field's type (§3.4). Checked on every save.
23. `RegionContent.pageStart`, when present, parses in the region's numeral
    style (`parseNumeral`) → else `INVALID_PAGE_START`.
24. Every skeleton slot the template declares is present once, with the
    entry's kind and fixed title (§3.8). Checked on every content save.
25. A document binds only a `PUBLISHED` template version, from the system or
    the document's workspace.

---

## 11. Package layout

```
packages/
  doc-model/        ContentDoc types, Zod schemas, normalize(), canonical JSON + hashing
  template/         TemplateSpec types, Zod, extends-flattening, publish validation
  macros/           Generated-page macros (toc, listOfFigures, listOfTables, abbreviations).
                     Depends only on doc-model.
  resolver/         resolve() — pure, isomorphic, golden-file tested. No React, no DOM.
  render-dom/       ResolveResult → React (editor preview)
  render-pdf/       ResolveResult → paginated output + pass-2 pageMap
  collab-server/    Yjs transport, update validator, provisioning, checkpointing
```

`resolver` must not depend on `lexical`, `react`, or `yjs`. If it does, the split has
failed — that dependency is the exact coupling this schema exists to remove.
