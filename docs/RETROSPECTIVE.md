# Retrospective: why "bring your content — we format it" is hard to build from here

A look at how the project grew, why the current shape resists the features in
[GOALS.md](GOALS.md), and what the architecture should have been.

---

## Part 1 — ELI5

### The LEGO analogy

Imagine you want to build a machine that takes someone's story and prints it as a
beautiful book. People can also write the story together at the same time, and leave
sticky notes on it.

There are really **two separate machines** here:

1. A machine that holds **what the story says** — "chapter two", "a picture of a cat
   with the caption 'my cat'", "a paragraph".
2. A machine that decides **what it looks like** — "chapters are big and bold",
   "picture captions say `2.3: my cat` with the title in italics", "put a table of
   contents at the front".

We built one machine that does both at the same time, glued together. And that glue
is the text editor.

### What goes wrong when it's one machine

**The "how it looks" rules are written in pencil on the inside of the editor.**
Right now, "headings are big and bold" is literally typed into a list inside the
editor component. A template designer can't change it. The PDF printer can't read it
— it's written in a language only web browsers understand. There's no door to put a
template through.

**Nobody can ask the story questions.** To write `2.3` under a picture, you need to
count: "which chapter are we in? how many pictures have we seen in this chapter?"
That's easy counting — *if you can walk through the story and look at each piece*.
But the only copy of the story lives inside the editor, in the user's browser tab,
in a format only the editor understands. So you can't count. A table of contents has
the same problem: it needs a list of all the headings, and nothing can produce that
list.

**Everyone shows up to the party in a random order.** When you open a document, five
things have to happen: get permission, connect to the server, create the shared
document, start the editor, show other people's cursors. Each one waits on the one
before it — but they're all tangled together in the same place, so sometimes they
finish in the wrong order. That's what the "weird bugs" are. They aren't five
separate bugs; they're one problem wearing five hats.

**Worse: nobody is in charge of creating a brand-new document.** The editor was told
"don't make the first page, the server will." The server was told "only send back
pages that already exist." So for a blank new document, *neither one does it*. If two
people open a brand-new document at the exact same moment, they can disagree about
what's in it — forever.

**The tests are a smoke alarm.** The test file for the cursors feature is 594 lines
long. The thing it tests is 310 lines. When tests are twice the size of the code,
it's because the code is stuck somewhere hard to reach — you have to build the whole
editor just to check whether counting works.

### The one-sentence version

Everything in the system can only talk to everything else *through the editor*, so
the four things we still want to build — templates, automatic numbering, tables of
contents, and PDFs — all need "the document", and the only document that exists is
*whatever the editor happens to be holding in one browser tab right now*.

### The good news

The parts we built **outside** the editor — logins, permissions, sharing — are clean
and well-separated. We already know how to do this. We just never did it for the
document itself, because the editor arrived first and everything grew around it.

---

## Part 2 — The technical diagnosis

### The asymmetry

`packages/authz` (policies, permission service), the API routes, and the user model
are properly layered. Everything the editor touches is monolithic. Modularity
happened wherever the editor wasn't — which tells you the editor was the organizing
principle, and it shouldn't have been.

### 1. `Editor.tsx` has seven responsibilities

In 195 lines, `apps/web/src/components/Editor.tsx` is:

- the auth client (fetches `/api/documents/[id]/ws-token`)
- the transport builder (`new WebsocketProvider`)
- the CRDT lifecycle owner (`getDocFromMap`)
- the schema/node registry (`nodes: [HeadingNode, ListNode, ListItemNode]`)
- the awareness owner
- the page layout shell
- **the stylesheet**

That last one is the fatal coupling:

```ts
const theme = {
  heading: { h1: "text-3xl font-bold mb-4 text-gray-900", ... },
};
```

This object *is* the template — hardcoded, expressed as Tailwind classes, inside a
`"use client"` component. A PDF renderer cannot consume Tailwind class names, and a
template author has no way to reach it. Configurable templates require `theme` to
become a **derived value computed from a template document**, which means
presentation must stop being a compile-time constant inside the editing surface.

### 2. There is no document model — only an editor

The only two representations are Lexical nodes in memory and opaque Yjs binary in
Postgres. There is no answer to "list every figure in document order, grouped by
chapter" except `editor.getEditorState().read()` inside a mounted React tree.

This is why numbering, TOC, and cross-references feel *impossible* rather than
merely unimplemented. Computing `3.2` is a trivial counter pass over a queryable
tree. There is no queryable tree.

`withHeadlessCollaborationEditor` (`apps/web/src/lib/collaboration.ts:9`) is the
system already signalling this. It exists because the document was needed outside the
browser; it reaches into the private `editor._editorState` and silently falls back to
`new Doc()` when that's falsy. A boundary trying to form in the wrong place.

### 3. The race conditions are structural, not incidental

| Where | Problem |
|---|---|
| `Editor.tsx:51-63` | `wsToken` arrives via `useEffect`, so the Y.Doc, provider, and Lexical instance are all constructed on a render gated by an async fetch. |
| `Editor.tsx:131` | `providerFactory` is a `useCallback` keyed on `wsToken`. A token refresh changes callback identity and can tear down + rebuild the provider mid-session. |
| `Editor.tsx:127` | `setCurrentAwareness(awareness)` is called *inside* `providerFactory` — a React setState fired during the plugin's own setup. `MultiCursorPlugin` sees `null` on first paint, a value one render later. Ordering between "awareness ready" and "Lexical bound to Yjs" is undefined. |
| `Editor.tsx:105` + `:175` | `editorState: null` + `shouldBootstrap={false}` means **nobody provisions a new document**. Client bootstrap is off; the server's `bindState` only replays what exists. Two clients opening a blank doc simultaneously is the unprovisioned-document race — and it cannot be fixed from inside the editor, because the editor is the wrong owner. |
| `Editor.tsx:112-122` | `getDocFromMap` calls `doc.load()` on an existing doc (a subdoc API, no-op here). The `yjsDocMap` is owned by Lexical's plugin, not by us, so doc creation/destruction order isn't ours to control. |
| `packages/collab-server/index.ts:93` | `flushActiveDocs` calls `pgdb.getStateVector(docName)` for its *compaction side effect* — a read API used as a write trigger. Correct today, silently dead if y-postgresql changes. |

### 4. The test-size tell

`MultiCursorPlugin.offline.test.tsx` is 594 lines for a 310-line component. That
ratio is the signature of logic trapped inside React. In a layered design, numbering
and TOC resolution are pure functions tested with golden files and no DOM.

### 5. Why it isn't modular

`auth → token → provider → Y.Doc → Lexical nodes → Tailwind classes` is a single
rigid chain with **no stable intermediate representation**. Four prospective
consumers — template engine, PDF renderer, annotation service, TOC generator — all
need "the document," and the only document that exists is whatever Lexical holds in
one browser tab. There is no interface that could be implemented a second time, which
is the practical definition of non-modular.

---

## Part 3 — The architecture it should have had

1. **Semantic document model** — blocks with stable UUIDs, a type, and semantic
   attributes. A figure is `{ type: "figure", assetId, title }`. No number, no font,
   no size. If a field can be derived, it is never stored.

2. **Annotations as a sidecar store** — attribution, comments, and suggestions keyed
   to block IDs and Yjs relative positions, never embedded in the block tree. Gives
   per-annotation creator attribution for free and keeps anchors stable under
   concurrent edits.

3. **A resolution pass** — a pure function `(semanticDoc, template) → resolvedDoc`
   that runs counters, assigns `3.2` to figures, resolves cross-references, and
   materializes generated pages (a TOC is a *query plus a format spec*, not a block
   users edit). This is the actual product. It is a deterministic compiler, it belongs
   in a shared package, and it must run identically in the browser (live preview) and
   on the server (PDF). Testable with golden files, zero editor involved.

4. **Templates as versioned data** — numbering expressed as structured runs, not
   format strings:

   ```ts
   [
     { field: "chapterNum" },
     { lit: "." },
     { field: "figureNum" },
     { lit: ": " },
     { field: "title", style: "italic" },
   ]
   ```

   Plus counter scopes, page rules, and generated-page definitions. Documents pin a
   template **version** — otherwise every previously published PDF silently changes
   when someone edits a template.

5. **Two renderers over the same resolved doc** — DOM for editing, paginated for PDF
   (headless Chromium + CSS Paged Media, or Typst). Both consume the resolved doc;
   neither computes anything.

6. **Authorization in front of collab, not beside it** — an ACL/capability service
   the WebSocket server consults per connection, per document. (This layer we
   substantially have.)

### Build order

Schema → resolution engine (headless, golden tests) → PDF → **editor as a view over
the model** → collaboration → sharing.

The editor fourth, not first. That ordering is what forces the content/presentation
split to exist before anything can depend on its absence.
