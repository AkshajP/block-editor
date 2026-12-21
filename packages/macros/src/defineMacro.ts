import type { z } from "zod";
import type {
  AbbrAtom,
  Block,
  BlockId,
  BlockPredicate,
  Inline,
  RegionRole,
} from "@block-editor/doc-model";

/** A block as seen by macros: where it sits, plus the counter values at it.
 * Produced by the resolver during its walk (or by `walkContent` in tests). */
export interface WalkedBlock {
  block: Block;
  /** Template region id, and that region's role if it declares one. */
  region: string;
  role?: RegionRole;
  depth: number;
  counters: Readonly<Record<string, number>>;
}

/** Inline atoms a macro can collect, keyed by their `type`. */
export interface AtomTypes {
  abbr: AbbrAtom;
}

export interface WalkedAtom<T extends keyof AtomTypes> {
  atom: AtomTypes[T];
  /** The block whose text or title contains the atom. */
  host: WalkedBlock;
}

/** The parts of the template's per-block rule that macros may read. Kept
 * minimal so macros don't depend on the template package. */
export interface BlockRuleView {
  /** `null` excludes the block from the table of contents. */
  tocDepth?: number | null;
}

export type MacroDiagnosticCode = "ABBR_NO_EXPANSION" | "ABBR_CONFLICT";

export interface MacroDiagnostic {
  severity: "error" | "warning";
  code: MacroDiagnosticCode;
  blockId?: string;
  message: string;
}

export interface MacroContext {
  /** Every block in document order, depth-first. */
  blocks(): Iterable<WalkedBlock>;
  /** Every inline atom of a type in document order, including atoms inside
   * titles and footnotes. */
  atoms<T extends keyof AtomTypes>(type: T): Iterable<WalkedAtom<T>>;
  matches(block: WalkedBlock, predicate: BlockPredicate): boolean;
  /** The template's rule for this block (depth-specific for sections). */
  blockRule(block: WalkedBlock): BlockRuleView | undefined;
  report(diagnostic: MacroDiagnostic): void;
}

export type EntryFieldValue = Inline[] | string | number;

export interface MacroEntry {
  /** 1-based; selects the template's `entries[depth]` format. */
  depth: number;
  /** The block the entry points at (for links and as a default page target). */
  targetId: BlockId;
  /** Exposed to the template's entry runs as `self.<key>`. */
  fields: Record<string, EntryFieldValue>;
  /** Counter snapshot the entry's `{ counter }` runs read from. */
  counters: Readonly<Record<string, number>>;
  /** Blocks whose page numbers the entry shows (filled in pass 2). Empty
   * means the entry shows no page. */
  pageTargets: BlockId[];
}

export interface MacroDef<O = unknown> {
  /** Name used in a template's `generated[].macro`. Permanent once a
   * template using it is published. */
  name: string;
  /** Human-readable label for a future template-authoring UI. */
  label: string;
  /** Validates `generated[].options` at publish time; defaults fill in
   * omitted options. */
  options: z.ZodType<O, z.ZodTypeDef, unknown>;
  /** Fields each entry exposes as `self.*`. A template referencing any other
   * `self.*` field is rejected at publish. */
  entryFields: readonly string[];
  /** Deepest entry depth emitted; bounds the template's `entries` keys. */
  maxDepth: number;
  /** Content this macro reads, for diagnostics and documentation. */
  reads?: { blockTypes?: string[]; inlineAtoms?: (keyof AtomTypes)[] };
  /** Pure: no I/O, no clock, no ambient locale. */
  collect(ctx: MacroContext, options: O): MacroEntry[];
}

export function defineMacro<O>(def: MacroDef<O>): MacroDef<O> {
  return def;
}
