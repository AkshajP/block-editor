import {
  type Block,
  BLOCK_TYPES,
  type ContentDoc,
  depthOf,
  type Inline,
  matchesPredicate,
  type RegionRole,
} from "@block-editor/doc-model";
import { createMacroContext, getMacro, type WalkedBlock } from "@block-editor/macros";
import {
  allowedMarks,
  hasVariantRule,
  INSERTABLE_TYPES,
  missingParts,
  type PaletteItem,
  paletteEntryFor,
  paletteOf,
  resolveRule,
  stripMarks,
  type RequirablePart,
  type RunningSlotsSpec,
  type TemplateLineSpec,
  type TemplateSpec,
  typeSections,
} from "@block-editor/template";
import { displayFields, evaluateComputedFields } from "./computed";
import { buildRuns, type RunContext, runsText, valueToInlines } from "./labels";
import { formatNumeral } from "./numerals";
import { hasSlots, layoutContent, pageNumberingFor } from "./regions";
import { StyleResolver } from "./styles";
import { cellRole, colWidths, type TableContext, tableProblems } from "./tables";
import type {
  Diagnostic,
  DiagnosticCode,
  ResolvedGenerated,
  ResolvedGeneratedEntry,
  ResolvedBlock,
  ResolvedInline,
  ResolvedLabel,
  ResolvedLine,
  ResolvedRegion,
  ResolvedSlots,
  ResolvedWatermark,
  ResolvedWatermarkItem,
  ResolveResult,
} from "./types";

/** Where a block sits: its template region and that region's role. */
interface Position {
  region: string;
  role?: RegionRole;
}

/** Bump whenever resolver output changes for the same input (SCHEMA.md §1). */
export const RESOLVER_VERSION = "0.10.0";

const KNOWN_BLOCK_TYPES = new Set<string>(BLOCK_TYPES);
const INSERTABLE = new Set<string>(INSERTABLE_TYPES);

const UNRESOLVED = "??";

/** How a missing required part reads in a diagnostic: "Image needs alt text". */
const PART_NAMES: Record<RequirablePart, string> = {
  title: "a title",
  text: "text",
  alt: "alt text",
  latex: "its LaTeX",
  code: "code",
  children: "content",
};

function attrsOf(block: Block): Record<string, unknown> {
  return ((block as { attrs?: Record<string, unknown> }).attrs ?? {}) as Record<
    string,
    unknown
  >;
}

function getBlockText(block: Block): Inline[] | undefined {
  const withText = block as { text?: Inline[] };
  if (Array.isArray(withText.text)) return withText.text;
  const title = attrsOf(block).title;
  return Array.isArray(title) ? (title as Inline[]) : undefined;
}

function getBlockChildren(block: Block): Block[] | undefined {
  return (block as { children?: Block[] }).children;
}

interface RefPair {
  resolved: ResolvedInline;
  source: Extract<Inline, { type: "ref" }>;
  blockId: string;
}

/** The table context a child walks in (see `TableContext`). */
function childContext(parent: Block, index: number, ctx: TableContext): TableContext {
  switch (parent.type) {
    case "table":
      return { table: { attrs: parent.attrs, row: index } };
    case "tableRow":
      return ctx.table ? { cell: cellRole(ctx.table.attrs, ctx.table.row, index) } : {};
    case "tableCell":
      return { inCell: true };
    default:
      return ctx.inCell ? { inCell: true } : {};
  }
}

class Walker {
  readonly counters = new Map<string, number>();
  readonly labelIndex = new Map<string, ResolvedBlock>();
  readonly refPairs: RefPair[] = [];
  readonly diagnostics: Diagnostic[] = [];
  /** Every walked block in document order, for macros. */
  readonly walked: WalkedBlock[] = [];
  readonly byId = new Map<string, ResolvedBlock>();
  /** Blocks with a numbering rule whose counter didn't advance on them. */
  readonly unnumbered = new Set<string>();
  private readonly reported = new Set<string>();
  readonly styles: StyleResolver;
  readonly palette: PaletteItem[] | undefined;

  constructor(
    readonly spec: TemplateSpec,
    readonly fields: Record<string, unknown>
  ) {
    this.styles = new StyleResolver(spec.styles);
    this.palette = paletteOf(spec);
    for (const [name, counter] of Object.entries(spec.counters)) {
      this.counters.set(name, counter.startAt - 1);
    }
  }

  report(
    severity: Diagnostic["severity"],
    code: DiagnosticCode,
    message: string,
    blockId?: string
  ) {
    // Template-level problems (unknown style, undeclared counter) would
    // otherwise repeat once per block; report each distinct message once.
    const key = `${code}|${blockId ?? ""}|${message}`;
    if (this.reported.has(key)) return;
    this.reported.add(key);
    this.diagnostics.push({ severity, code, message, ...(blockId ? { blockId } : {}) });
  }

  runContext(
    selfAttrs: Record<string, unknown>,
    counters: Record<string, number>,
    blockId: string | undefined
  ): RunContext {
    return {
      selfAttrs,
      fields: this.fields,
      counters,
      counterSpecs: this.spec.counters,
      styles: this.styles,
      report: (code, message) =>
        this.report("warning", code, message, code === "UNKNOWN_FIELD" ? blockId : undefined),
    };
  }

  /** Increment matching counters (counters start one below `startAt`, so the
   * first matching block shows `startAt`), resetting dependants transitively. */
  private advanceCounters(block: Block, pos: Position, depth: number): Set<string> {
    const advanced = new Set<string>();
    for (const [name, counter] of Object.entries(this.spec.counters)) {
      if (!matchesPredicate(block, { ...pos, depth }, counter.incrementOn)) continue;
      this.counters.set(name, (this.counters.get(name) ?? counter.startAt - 1) + 1);
      this.resetDependants(name, new Set([name]));
      advanced.add(name);
    }
    return advanced;
  }

  private resetDependants(name: string, seen: Set<string>) {
    for (const [other, spec] of Object.entries(this.spec.counters)) {
      if (spec.resetBy !== name || seen.has(other)) continue;
      seen.add(other);
      this.counters.set(other, spec.startAt - 1);
      this.resetDependants(other, seen);
    }
  }

  private resolveInline(inline: Inline, blockId: string): ResolvedInline {
    if ("text" in inline) {
      return { text: inline.text, ...(inline.marks?.length ? { marks: inline.marks } : {}) };
    }
    if (inline.type === "ref") {
      const resolved: ResolvedInline = { type: "ref", target: inline.target };
      this.refPairs.push({ resolved, source: inline, blockId });
      return resolved;
    }
    if (inline.type === "abbr") {
      return {
        type: "abbr",
        short: inline.short,
        ...(inline.expansion !== undefined ? { expansion: inline.expansion } : {}),
      };
    }
    if (inline.type === "footnote") {
      return {
        type: "footnote",
        content: inline.content.map((c) => this.resolveInline(c, blockId)),
      };
    }
    return { type: "break" };
  }

  walk(block: Block, pos: Position, enclosingDepth: number, ctx: TableContext = {}): ResolvedBlock | null {
    if (!KNOWN_BLOCK_TYPES.has(block.type)) {
      if (this.spec.onUnknownBlock === "error") {
        this.report("error", "UNKNOWN_BLOCK_TYPE", `Unknown block type "${block.type}"`, block.id);
        return null;
      }
      this.report(
        "warning",
        "UNKNOWN_BLOCK_TYPE",
        `Unknown block type "${block.type}" rendered as a paragraph`,
        block.id
      );
      const text = getBlockText(block);
      return {
        id: block.id,
        type: "paragraph",
        attrs: {},
        region: pos.region,
        depth: enclosingDepth,
        counters: Object.fromEntries(this.counters),
        ...(text ? { text: text.map((i) => this.resolveInline(i, block.id)) } : {}),
        ...this.styleFor(this.spec.blocks.paragraph?.style, "paragraph"),
      };
    }

    const depth = depthOf(block, enclosingDepth);
    const { block: checked, paletteKey } = this.applyAuthoring(block);
    block = checked;
    const advanced = this.advanceCounters(block, pos, depth);
    const counters = Object.fromEntries(this.counters);
    this.walked.push({ block, ...pos, depth, counters });
    const attrs = attrsOf(block);
    // A generated page is styled by `blocks["generated#<id>"]`; a table cell
    // by its role (`tableCell#head`, …) and a paragraph inside a cell by
    // `paragraph#cell` unless it names a variant of its own.
    const variant =
      block.type === "generated"
        ? String(attrs.generatedId)
        : typeof attrs.variant === "string"
          ? attrs.variant
          : block.type === "tableCell"
            ? ctx.cell?.role
            : block.type === "paragraph" && ctx.inCell
              ? "cell"
              : undefined;
    const renderSpec = resolveRule(this.spec.blocks, block.type, depth, variant, pos.region);
    const breakBefore =
      renderSpec?.startOnPage === "next" ? "page" : renderSpec?.startOnPage === "recto" ? "recto" : undefined;

    // A block is numbered when its `numbering.counter` advanced on it — so
    // a front-matter "Abstract" or an unnumbered "Acknowledgements" gets no
    // "0" label. Without a declared numbering counter, fall back to the
    // block's own `numbered` attr.
    let numbered = attrs.numbered !== false;
    let number: string | undefined;
    if (renderSpec?.numbering) {
      const counterName = renderSpec.numbering.counter;
      const counterSpec = this.spec.counters[counterName];
      numbered = advanced.has(counterName);
      if (!counterSpec) {
        this.report(
          "warning",
          "UNDECLARED_COUNTER",
          `blocks.${block.type}.numbering references undeclared counter "${counterName}"`
        );
      } else if (numbered) {
        number = formatNumeral(counters[counterName], counterSpec.numeral);
      }
      if (!numbered) this.unnumbered.add(block.id);
    }

    // Unnumbered blocks get no label; renderers fall back to the block's
    // own title.
    let label: ResolvedLabel | undefined;
    if (renderSpec?.label && numbered) {
      const runs = buildRuns(
        renderSpec.label.runs,
        renderSpec.label.style,
        this.runContext(attrs, counters, block.id)
      );
      label = {
        placement: renderSpec.labelPlacement ?? "before",
        runs,
        text: runsText(runs),
        includesTitle: renderSpec.label.runs.some((r) => "field" in r && r.field === "self.title"),
      };
    }

    let text: ResolvedInline[] | undefined;
    if (block.type === "field") {
      text = this.fieldText(String(attrs.fieldKey ?? ""), block.id);
    } else {
      text = getBlockText(block)?.map((i) => this.resolveInline(i, block.id));
    }

    const children = getBlockChildren(block)
      ?.map((child, i) => this.walk(child, pos, depth, childContext(block, i, ctx)))
      .filter((c): c is ResolvedBlock => c !== null);

    let table: Pick<ResolvedBlock, "colWidths"> = {};
    if (block.type === "table") {
      for (const p of tableProblems(block)) this.report("warning", p.code, p.message, block.id);
      const widths = colWidths(block.attrs);
      if (widths) table = { colWidths: widths };
    }

    const resolved: ResolvedBlock = {
      id: block.id,
      type: block.type,
      attrs,
      region: pos.region,
      depth,
      counters,
      ...(variant ? { variant } : {}),
      ...(paletteKey ? { paletteKey } : {}),
      ...(breakBefore ? { breakBefore } : {}),
      ...(number !== undefined ? { number } : {}),
      ...(label ? { label } : {}),
      ...(text !== undefined ? { text } : {}),
      ...this.styleFor(renderSpec?.style, block.type),
      ...this.frameStyleFor(renderSpec?.frameStyle, block.type),
      ...table,
      ...(ctx.cell?.scope ? { headerScope: ctx.cell.scope } : {}),
      ...(children !== undefined ? { children } : {}),
    };

    this.byId.set(block.id, resolved);
    const labelKey = typeof attrs.labelKey === "string" ? attrs.labelKey : undefined;
    if (labelKey) {
      if (this.labelIndex.has(labelKey)) {
        this.report("error", "DUPLICATE_LABEL_KEY", `Duplicate labelKey "${labelKey}"`, block.id);
      } else {
        this.labelIndex.set(labelKey, resolved);
      }
    }

    return resolved;
  }

  /**
   * Apply the template's palette to an authorable block: match its entry,
   * report empty required parts, and strip marks the entry doesn't allow
   * (so labels, macros, and renderers only ever see allowed marks).
   * Templates without a palette allow everything.
   */
  private applyAuthoring(block: Block): { block: Block; paletteKey?: string } {
    if (!INSERTABLE.has(block.type)) return { block };
    const variant = attrsOf(block).variant;

    if (!this.palette) {
      if (typeof variant === "string" && !hasVariantRule(this.spec.blocks, block.type, variant)) {
        this.report("warning", "UNKNOWN_VARIANT", `No template rule for ${block.type}#${variant}; rendered as a plain ${block.type}`, block.id);
      }
      return { block };
    }

    const item = paletteEntryFor(this.palette, block);
    // Field blocks are governed by `template.fields`, not by the palette.
    if (!item && block.type === "field") return { block };
    if (!item) {
      const what = typeof variant === "string" ? `${block.type}#${variant}` : block.type;
      this.report("warning", "NOT_IN_PALETTE", `This template doesn't offer ${what} blocks`, block.id);
      return { block };
    }

    for (const part of missingParts(item.entry, block)) {
      this.report("error", "REQUIRED_MISSING", `${item.entry.label} needs ${PART_NAMES[part]}`, block.id);
    }

    const allowed = allowedMarks(item.entry);
    if (allowed === "all") return { block, paletteKey: item.key };

    let next = block;
    const stripped = new Set<string>();
    const text = (block as { text?: Inline[] }).text;
    if (Array.isArray(text)) {
      const r = stripMarks(text, allowed);
      r.stripped.forEach((m) => stripped.add(m));
      if (r.inlines !== text) next = { ...next, text: r.inlines } as Block;
    }
    const title = attrsOf(block).title;
    if (Array.isArray(title)) {
      const r = stripMarks(title as Inline[], allowed);
      r.stripped.forEach((m) => stripped.add(m));
      if (r.inlines !== title) next = { ...next, attrs: { ...attrsOf(next), title: r.inlines } } as Block;
    }
    if (stripped.size) {
      this.report(
        "warning",
        "MARK_NOT_ALLOWED",
        `${item.entry.label} doesn't allow ${[...stripped].join(", ")}; removed`,
        block.id
      );
    }
    return { block: next, paletteKey: item.key };
  }

  private styleFor(name: string | undefined, type: string): { style?: ResolvedBlock["style"] } {
    if (!name) return {};
    if (!this.styles.has(name)) {
      this.report("warning", "UNKNOWN_STYLE", `blocks.${type}.style references unknown style "${name}"`);
      return {};
    }
    const style = this.styles.resolve(name);
    return style ? { style } : {};
  }

  private frameStyleFor(name: string | undefined, type: string): { frameStyle?: ResolvedBlock["frameStyle"] } {
    if (!name) return {};
    if (!this.styles.has(name)) {
      this.report("warning", "UNKNOWN_STYLE", `blocks.${type}.frameStyle references unknown style "${name}"`);
      return {};
    }
    const frameStyle = this.styles.resolve(name);
    return frameStyle ? { frameStyle } : {};
  }

  private fieldText(fieldKey: string, blockId: string): ResolvedInline[] | undefined {
    if (!(fieldKey in this.spec.fields)) {
      this.report("warning", "UNKNOWN_FIELD", `Field block references unknown field "${fieldKey}"`, blockId);
      return undefined;
    }
    return valueToInlines(this.fields[fieldKey])?.map((i) => this.resolveInline(i, blockId));
  }

  /** Runs after the walk so forward references resolve. */
  resolveRefs(pageRefsPending: Set<string>) {
    for (const { resolved, source, blockId } of this.refPairs) {
      const target = this.labelIndex.get(source.target);
      if (!target) {
        resolved.resolvedLabel = UNRESOLVED;
        resolved.runs = [{ text: UNRESOLVED }];
        this.report("error", "UNRESOLVED_REF", `Reference to unknown label "${source.target}"`, blockId);
        continue;
      }
      resolved.targetId = target.id;

      if (source.display === "page") pageRefsPending.add(target.id);

      const format = resolveRule(this.spec.refs, target.type, target.depth, target.variant, target.region)?.[source.display];
      if (source.display === "page" && !format) {
        // A page ref shows the target's page, filled in by layout (pass 2).
        resolved.runs = [{ text: "", pageNumber: true }];
        resolved.resolvedLabel = "";
      } else if (format) {
        const runs = buildRuns(
          format.runs,
          format.style,
          this.runContext(target.attrs, target.counters, blockId)
        );
        resolved.runs = runs;
        resolved.resolvedLabel = runsText(runs);
      } else {
        // No ref format for this block type/display: fall back to its number,
        // then its label, so a reference never silently disappears.
        const fallback = target.number ?? target.label?.text;
        resolved.resolvedLabel = fallback ?? UNRESOLVED;
        resolved.runs = fallback ? [{ text: fallback }] : [{ text: UNRESOLVED }];
        if (!fallback) {
          this.report(
            "warning",
            "UNRESOLVED_REF",
            `"${source.target}" has no number or label to reference`,
            blockId
          );
        }
      }

      if (source.display === "page") {
        this.report(
          "warning",
          "PAGE_REF_PENDING",
          `Page reference to "${source.target}" needs layout (pass 2)`,
          blockId
        );
      }
    }
  }
}

function isMissing(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

/** Apply template defaults and flag required fields that are still empty. */
function effectiveFields(
  spec: TemplateSpec,
  fieldValues: Record<string, unknown>,
  report: Walker["report"]
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...fieldValues };
  for (const [key, field] of Object.entries(spec.fields)) {
    if ("computed" in field) continue; // evaluated separately
    if (isMissing(out[key]) && field.default !== undefined) out[key] = field.default;
    if (field.required && isMissing(out[key])) {
      report("error", "MISSING_REQUIRED_FIELD", `Required field "${key}" (${field.label}) has no value`);
    }
  }
  return out;
}

/** Run each generated page's macro over the walked document and format its
 * entries with the template's `entries[depth]` runs. Unknown macros, invalid
 * options, and missing entry formats are diagnostics, never exceptions. */
function runMacros(spec: TemplateSpec, walker: Walker, pageRefsPending: Set<string>): ResolvedGenerated[] {
  const ctx = createMacroContext({
    blocks: walker.walked,
    blockRule: (b) => {
      const variant = attrsOf(b.block).variant;
      return resolveRule(spec.blocks, b.block.type, b.depth, typeof variant === "string" ? variant : undefined, b.region);
    },
    report: (d) => walker.report(d.severity, d.code, d.message, d.blockId),
  });

  return spec.generated.map((gen) => {
    const page: ResolvedGenerated = { id: gen.id, macro: gen.macro, title: gen.title, place: gen.place, entries: [] };
    const macro = getMacro(gen.macro);
    if (!macro) {
      walker.report("error", "UNKNOWN_MACRO", `Generated page "${gen.id}" uses unknown macro "${gen.macro}"`);
      return page;
    }
    const options = macro.options.safeParse(gen.options ?? {});
    if (!options.success) {
      walker.report(
        "error",
        "INVALID_MACRO_OPTIONS",
        `Generated page "${gen.id}" has invalid ${macro.name} options: ${options.error.issues.map((i) => i.message).join("; ")}`
      );
      return page;
    }

    for (const entry of macro.collect(ctx, options.data)) {
      const format = gen.entries[String(entry.depth)];
      if (!format) {
        walker.report(
          "warning",
          "MISSING_ENTRY_FORMAT",
          `Generated page "${gen.id}" has no entries["${entry.depth}"] format; depth-${entry.depth} entries are left out`
        );
        continue;
      }
      const showPage = format.showPage === true && entry.pageTargets.length > 0;
      const variant = format.unnumbered && walker.unnumbered.has(entry.targetId) ? format.unnumbered : format;
      // An unnumbered format without a style of its own keeps the entry's.
      const style = variant.style ?? format.style;
      const resolved: ResolvedGeneratedEntry = {
        depth: entry.depth,
        targetId: entry.targetId,
        runs: buildRuns(variant.runs, undefined, walker.runContext(entry.fields, entry.counters, undefined)),
        ...(style ? { style: walker.styles.resolve(style) } : {}),
        leader: format.leader ?? "none",
        showPage,
        pageKeys: showPage ? [...entry.pageTargets] : [],
        pages: null,
      };
      if (style && !walker.styles.has(style)) {
        walker.report("warning", "UNKNOWN_STYLE", `generated ${gen.id} entries["${entry.depth}"].style "${style}" is unknown`);
        delete resolved.style;
      }
      for (const key of resolved.pageKeys) pageRefsPending.add(key);
      page.entries.push(resolved);
    }
    return page;
  });
}

function resolveLine(spec: TemplateSpec, walker: Walker, line: TemplateLineSpec): ResolvedLine {
  const named = (name: string | undefined) =>
    name && walker.styles.has(name) ? walker.styles.resolve(name) : undefined;
  const style = named(line.style);
  const ctx = walker.runContext({}, {}, undefined);
  if ("runs" in line) return { ...(style ? { style } : {}), runs: buildRuns(line.runs, undefined, ctx) };
  if ("image" in line) return { ...(style ? { style } : {}), image: { assetId: line.image.assetId, width: line.image.width ?? 30 } };
  const { fields, labelStyle, valueStyle } = line.fieldTable;
  const label = named(labelStyle);
  const value = named(valueStyle);
  return {
    ...(style ? { style } : {}),
    fieldTable: {
      ...(label ? { labelStyle: label } : {}),
      ...(value ? { valueStyle: value } : {}),
      rows: fields.map((field) => ({
        field,
        label: [{ text: spec.fields[field]?.label ?? field }],
        value: buildRuns([{ field }], undefined, ctx),
      })),
    },
  };
}

/** The position of a template-placed generated page: a `generated` block
 * styled (and paginated) by `blocks["generated#<id>"]`. */
function generatedBlock(spec: TemplateSpec, walker: Walker, gen: ResolvedGenerated): ResolvedBlock {
  const rule = resolveRule(spec.blocks, "generated", 0, gen.id, gen.place.region);
  const style = rule?.style && walker.styles.has(rule.style) ? walker.styles.resolve(rule.style) : undefined;
  const breakBefore = rule?.startOnPage === "next" ? "page" : rule?.startOnPage === "recto" ? "recto" : undefined;
  return {
    id: gen.id,
    type: "generated",
    attrs: { generatedId: gen.id },
    region: gen.place.region,
    depth: 0,
    counters: {},
    variant: gen.id,
    ...(breakBefore ? { breakBefore } : {}),
    ...(style ? { style } : {}),
  };
}

/** Place generated pages: one the content already positions (a
 * GeneratedBlock with its id) stays there; the rest are appended to their
 * region after its content, in ascending `place.order`. */
function placeGenerated(
  spec: TemplateSpec,
  walker: Walker,
  generated: ResolvedGenerated[],
  regions: Map<string, ResolvedBlock[]>
) {
  const known = new Set(generated.map((g) => g.id));
  const placedByContent = new Set<string>();
  for (const w of walker.walked) {
    if (w.block.type !== "generated") continue;
    const id = String(attrsOf(w.block).generatedId);
    if (known.has(id)) placedByContent.add(id);
    else walker.report("warning", "UNKNOWN_GENERATED", `This template has no generated page "${id}"`, w.block.id);
  }

  const toPlace = generated
    .map((g, index) => ({ g, index }))
    .filter(({ g }) => !placedByContent.has(g.id))
    .sort((a, b) => a.g.place.order - b.g.place.order || a.index - b.index);
  for (const { g } of toPlace) {
    const target = regions.get(g.place.region);
    if (target) target.push(generatedBlock(spec, walker, g));
    else walker.report("error", "UNKNOWN_REGION", `Generated page "${g.id}" is placed in unknown region "${g.place.region}"`);
  }
}

/**
 * Resolve a ContentDoc + field values against a (flattened) TemplateSpec:
 * materializes counters, labels, ref targets, resolved styles, and generated
 * sections (e.g. table of contents / list of figures).
 *
 * Pure function — no React, no DOM, no I/O. Never throws on content
 * problems; they are reported in `diagnostics`.
 *
 * Page numbers come from layout (pass 2): every block whose page is needed —
 * page refs, generated entries with `showPage` — is listed in
 * `pageRefsPending`, and `applyPageMap` fills them in.
 */
export function resolve(
  contentIn: ContentDoc,
  fieldValues: Record<string, unknown>,
  flatSpec: TemplateSpec
): ResolveResult {
  const preflight: Diagnostic[] = [];
  const report = (severity: Diagnostic["severity"], code: DiagnosticCode, message: string, blockId?: string) =>
    preflight.push({ severity, code, message, ...(blockId ? { blockId } : {}) });

  const layout = layoutContent(contentIn, flatSpec, report);
  // Sections take their type (variant) from where they sit: the template
  // region's `levels` at their depth.
  const content: ContentDoc = typeSections({ schemaVersion: 1, regions: Object.fromEntries(layout) }, flatSpec);
  const roles = Object.fromEntries(flatSpec.regions.map((r) => [r.id, r.role]));
  const order = flatSpec.regions.map((r) => r.id);

  // Fields first (defaults, then computed), so labels and field blocks can
  // read them.
  const fields = evaluateComputedFields(
    flatSpec,
    content,
    effectiveFields(flatSpec, fieldValues, report),
    report,
    { order, roles }
  );

  const walker = new Walker(flatSpec, displayFields(flatSpec, fields));
  walker.diagnostics.push(...preflight);

  // Walk regions in template order; counters run across regions (reset
  // only via explicit resetBy relationships).
  const blocksByRegion = new Map<string, ResolvedBlock[]>();
  for (const region of flatSpec.regions) {
    const pos: Position = { region: region.id, ...(region.role ? { role: region.role } : {}) };
    const blocks: ResolvedBlock[] = [];
    for (const block of content.regions[region.id]?.blocks ?? []) {
      if (region.topLevel && !region.topLevel.includes(block.type)) {
        walker.report(
          "warning",
          "TOP_LEVEL_NOT_ALLOWED",
          `"${region.label}" holds only ${region.topLevel.join(", ")} at its top level`,
          block.id
        );
      }
      const resolved = walker.walk(block, pos, 0);
      if (resolved) blocks.push(resolved);
    }
    blocksByRegion.set(region.id, blocks);
  }

  const pageRefsPending = new Set<string>();
  walker.resolveRefs(pageRefsPending);

  const generated = runMacros(flatSpec, walker, pageRefsPending);
  placeGenerated(flatSpec, walker, generated, blocksByRegion);

  const regions: ResolvedRegion[] = flatSpec.regions.map((region) => {
    const slots = (spec: RunningSlotsSpec | null | undefined): ResolvedSlots | undefined => {
      if (!hasSlots(spec)) return undefined;
      const ctx = walker.runContext({}, {}, undefined);
      const out: ResolvedSlots = {};
      if (spec.style && walker.styles.has(spec.style)) out.style = walker.styles.resolve(spec.style);
      for (const side of ["left", "center", "right"] as const) {
        if (spec[side]?.length) out[side] = buildRuns(spec[side]!, undefined, ctx);
      }
      return out;
    };
    const header = slots(region.header);
    const footer = slots(region.footer);
    const mark = region.watermark === undefined ? flatSpec.watermark : region.watermark;
    const items: ResolvedWatermarkItem[] = (mark?.items ?? []).flatMap((item): ResolvedWatermarkItem[] => {
      const placement = {
        position: item.position ?? "center",
        offset: { x: item.offset?.x ?? 0, y: item.offset?.y ?? 0 },
        rotate: item.rotate ?? 0,
        opacity: item.opacity ?? 0.15,
        layer: item.layer ?? "behind",
      } as const;
      if ("image" in item) return [{ image: { assetId: item.image.assetId, width: item.image.width ?? 50 }, ...placement }];
      if (!item.text.trim()) return [];
      return [{ text: item.text, ...(item.style && walker.styles.has(item.style) ? { style: walker.styles.resolve(item.style) } : {}), ...placement }];
    });
    const watermark: ResolvedWatermark | undefined = items.length ? { items } : undefined;
    return {
      id: region.id,
      label: region.label,
      kind: region.kind,
      ...(region.role ? { role: region.role } : {}),
      blocks: blocksByRegion.get(region.id) ?? [],
      ...(region.kind === "template" || region.lines?.length
        ? { lines: (region.lines ?? []).map((line) => resolveLine(flatSpec, walker, line)) }
        : {}),
      pageNumbering: pageNumberingFor(region, layout.get(region.id)?.pageStart, (sev, code, msg) =>
        walker.report(sev, code, msg)
      ),
      ...(header ? { header } : {}),
      ...(footer ? { footer } : {}),
      ...(region.border ? { border: region.border } : {}),
      ...(watermark ? { watermark } : {}),
      breakBefore: region.startOnPage === "recto" ? "recto" : "page",
    };
  });

  return {
    resolverVersion: RESOLVER_VERSION,
    page: flatSpec.page,
    regions,
    generated,
    fields,
    diagnostics: walker.diagnostics,
    pageRefsPending: [...pageRefsPending],
  };
}
