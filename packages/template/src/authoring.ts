import {
  ALLOWED_CHILDREN,
  type Block,
  type BlockId,
  BlockSchema,
  type Inline,
  type Mark,
} from "@block-editor/doc-model";
import type {
  AuthoringSpec,
  InsertableType,
  MarkType,
  PaletteEntry,
  RequirablePart,
} from "./types";

// MARK_TYPES (types.ts) must stay in sync with doc-model's closed mark set.
type _MarkDrift = Exclude<Mark["t"], MarkType> | Exclude<MarkType, Mark["t"]>;
const _marksInSync: _MarkDrift extends never ? true : never = true;
void _marksInSync;

/** Which parts each base type has, and so can be required or focused. */
export const PARTS_BY_TYPE: Readonly<Record<InsertableType, readonly RequirablePart[]>> = {
  section: ["title", "children"],
  paragraph: ["text"],
  list: ["children"],
  figure: ["title", "alt"],
  table: ["title", "children"],
  equation: ["latex"],
  quote: ["children"],
  code: ["code"],
  field: [],
};

export interface PaletteItem {
  key: string;
  entry: PaletteEntry;
}

/** The effective palette, in declaration order. `undefined` when the template
 * predates authoring: then every insertable type is allowed, unconstrained. */
export function paletteOf(spec: { authoring?: AuthoringSpec }): PaletteItem[] | undefined {
  if (!spec.authoring) return undefined;
  return Object.entries(spec.authoring.palette)
    .filter((e): e is [string, PaletteEntry] => e[1] !== null)
    .map(([key, entry]) => ({ key, entry }));
}

function attrsOf(block: Block): Record<string, unknown> {
  return ((block as { attrs?: Record<string, unknown> }).attrs ?? {}) as Record<string, unknown>;
}

/** The palette entry a content block was created from: same base type and
 * same variant (both absent counts as a match). */
export function paletteEntryFor(palette: PaletteItem[], block: Block): PaletteItem | undefined {
  const variant = attrsOf(block).variant;
  return palette.find((p) => p.entry.base === block.type && p.entry.variant === variant);
}

function inlinesHaveText(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    (value as Inline[]).some((i) => ("text" in i ? i.text.trim() !== "" : i.type !== "break"))
  );
}

function partIsFilled(block: Block, part: RequirablePart): boolean {
  const attrs = attrsOf(block);
  switch (part) {
    case "title":
      return inlinesHaveText(attrs.title);
    case "text":
      return inlinesHaveText((block as { text?: unknown }).text);
    case "alt":
      return typeof attrs.alt === "string" && attrs.alt.trim() !== "";
    case "latex":
      return typeof attrs.latex === "string" && attrs.latex.trim() !== "";
    case "code":
      return typeof attrs.code === "string" && attrs.code.trim() !== "";
    case "children":
      return ((block as { children?: unknown[] }).children ?? []).length > 0;
  }
}

/** Required parts of `entry` that this block leaves empty. */
export function missingParts(entry: PaletteEntry, block: Block): RequirablePart[] {
  return (entry.require ?? []).filter((part) => !partIsFilled(block, part));
}

/** Allowed marks for a block, or "all". */
export function allowedMarks(entry: PaletteEntry | undefined): "all" | ReadonlySet<string> {
  if (!entry || entry.marks === undefined || entry.marks === "all") return "all";
  return new Set(entry.marks);
}

/** The marks a template doesn't allow, removed from inline runs (recursing
 * into footnotes). Returns the same array when nothing was stripped. */
export function stripMarks(
  inlines: Inline[],
  allowed: "all" | ReadonlySet<string>
): { inlines: Inline[]; stripped: string[] } {
  if (allowed === "all") return { inlines, stripped: [] };
  const stripped = new Set<string>();
  const visit = (list: Inline[]): Inline[] =>
    list.map((inline) => {
      if ("text" in inline) {
        if (!inline.marks?.length) return inline;
        const kept = inline.marks.filter((m) => allowed.has(m.t));
        for (const m of inline.marks) if (!allowed.has(m.t)) stripped.add(m.t);
        if (kept.length === inline.marks.length) return inline;
        return kept.length ? { ...inline, marks: kept } : { text: inline.text };
      }
      if (inline.type === "footnote") return { ...inline, content: visit(inline.content) };
      return inline;
    });
  const result = visit(inlines);
  return stripped.size ? { inlines: result, stripped: [...stripped].sort() } : { inlines, stripped: [] };
}

/** Intrinsic attrs every new block of a base type needs to be valid content. */
const BASE_ATTRS: Record<InsertableType, Record<string, unknown>> = {
  section: { title: [], numbered: true },
  paragraph: {},
  list: { ordered: false },
  figure: { assetId: "ast_pending", title: [], alt: "", numbered: true },
  table: { title: [], numbered: true, header: "firstRow", columns: 2 },
  equation: { latex: "", numbered: true },
  quote: {},
  code: { code: "" },
  field: { fieldKey: "" },
};

/**
 * Build a new content block from a palette entry: base attrs, the entry's
 * defaults and variant (not for sections, whose variant comes from where
 * they sit; see `levels`), intrinsic structure (a list gets one item, a
 * table one row of cells, a quote one paragraph), and the entry's initial
 * children. `newId` supplies fresh block ids.
 */
export function createBlock(
  spec: { authoring?: AuthoringSpec },
  key: string,
  newId: () => BlockId
): Block {
  const palette = paletteOf(spec) ?? [];
  const build = (k: string, seen: string[]): Block => {
    const item = palette.find((p) => p.key === k);
    if (!item) throw new Error(`Unknown palette entry "${k}"`);
    if (seen.includes(k)) throw new Error(`Palette entry "${k}" contains itself: ${[...seen, k].join(" → ")}`);
    const { entry } = item;
    const attrs: Record<string, unknown> = {
      ...BASE_ATTRS[entry.base],
      ...(entry.defaults ?? {}),
      ...(entry.variant && entry.base !== "section" ? { variant: entry.variant } : {}),
    };
    const id = newId();
    const paragraph = (): Block => ({ id: newId(), type: "paragraph", attrs: {}, text: [] });
    const declared = (entry.children ?? []).map((c) => build(c, [...seen, k]));

    switch (entry.base) {
      case "paragraph":
        return { id, type: "paragraph", attrs, text: [] } as Block;
      case "list":
        return { id, type: "list", attrs, children: [{ id: newId(), type: "listItem", attrs: {}, children: [paragraph()] }] } as Block;
      case "table": {
        // A heading row and two rows to fill in.
        const columns = Number(attrs.columns) || 1;
        const row = (): Block => ({
          id: newId(),
          type: "tableRow",
          attrs: {},
          children: Array.from({ length: columns }, (): Block => ({ id: newId(), type: "tableCell", attrs: {}, children: [paragraph()] })),
        });
        return { id, type: "table", attrs, children: [row(), row(), row()] } as Block;
      }
      case "quote":
        return { id, type: "quote", attrs, children: declared.length ? declared : [paragraph()] } as Block;
      case "section":
        return { id, type: "section", attrs, children: declared } as Block;
      default:
        return { id, type: entry.base, attrs } as Block;
    }
  };
  return build(key, []);
}

/** Publish-time checks for `authoring` (flattened spec). */
export function validateAuthoring(spec: { authoring?: AuthoringSpec }): string[] {
  const palette = paletteOf(spec);
  if (!palette) return [];
  const errors: string[] = [];
  const seenBaseVariant = new Map<string, string>();

  for (const { key, entry } of palette) {
    const where = `authoring.palette.${key}`;
    const parts = PARTS_BY_TYPE[entry.base];

    const identity = `${entry.base}#${entry.variant ?? ""}`;
    const clash = seenBaseVariant.get(identity);
    if (clash) {
      errors.push(
        `${where} and authoring.palette.${clash} both insert ${entry.base}${entry.variant ? `#${entry.variant}` : ""}; give one a distinct variant`
      );
    } else {
      seenBaseVariant.set(identity, key);
    }

    for (const part of entry.require ?? []) {
      if (!parts.includes(part)) errors.push(`${where} requires "${part}", which ${entry.base} blocks don't have`);
    }
    if (entry.focus && !parts.includes(entry.focus)) {
      errors.push(`${where} focuses "${entry.focus}", which ${entry.base} blocks don't have`);
    }
    if (entry.defaults && "variant" in entry.defaults) {
      errors.push(`${where}.defaults must not set "variant"; use the entry's variant`);
    }

    for (const child of entry.children ?? []) {
      const childItem = palette.find((p) => p.key === child);
      if (!childItem) {
        errors.push(`${where}.children references unknown palette entry "${child}"`);
      } else if (!(ALLOWED_CHILDREN[entry.base] ?? []).includes(childItem.entry.base)) {
        errors.push(`${where}.children: ${childItem.entry.base} ("${child}") can't be a child of ${entry.base}`);
      }
    }
  }

  // Every entry must produce valid content.
  if (errors.length === 0) {
    let n = 0;
    const newId = () => `blk_new${n++}` as BlockId;
    for (const { key } of palette) {
      try {
        const block = createBlock(spec, key, newId);
        const parsed = BlockSchema.safeParse(block);
        if (!parsed.success) {
          errors.push(
            `authoring.palette.${key} creates an invalid ${block.type} block: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`
          );
        }
      } catch (e) {
        errors.push(`authoring.palette.${key}: ${(e as Error).message}`);
      }
    }
  }

  return errors;
}
