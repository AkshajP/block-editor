import type { ResolvedBlock, ResolveResult } from "@block-editor/resolver";
import { type LabelRun, resolveRule, ruleKeys, type TemplateSpec } from "@block-editor/template";

import type { SectionId } from "./model";

// What a click in the preview points at, as places in the spec. Pointers
// are JSON Pointers (RFC 6901) into the spec; the flattened spec and a
// version's own spec share their shape, so one pointer serves both.

/** What was clicked, read off the paged HTML. */
export type PickSource =
  | { kind: "line"; region: string; index: number }
  | { kind: "band"; region: string; band: "header" | "footer" }
  | { kind: "block"; blockId: string };

export interface PickTarget {
  /** e.g. "Line 4 of Cover", "Style vtuTitle". */
  label: string;
  pointer: string;
  /** Why it matters, e.g. "inherits from base". */
  detail?: string;
}

export interface Pick {
  title: string;
  subtitle?: string;
  /** Most specific first: the thing itself, then what styles it. */
  targets: PickTarget[];
  /** Outlines what's picked in the preview; null when it can't be singled out. */
  selector: string | null;
}

export function pointer(...segments: (string | number)[]): string {
  return segments.map((s) => `/${String(s).replace(/~/g, "~0").replace(/\//g, "~1")}`).join("");
}

export function pointerSegments(p: string): string[] {
  return p
    .split("/")
    .slice(1)
    .map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
}

/** The style and the styles it inherits from, nearest first. */
function styleTargets(spec: TemplateSpec, name: string | undefined, role = "Style"): PickTarget[] {
  const out: PickTarget[] = [];
  const seen = new Set<string>();
  for (let at = name; at && !seen.has(at); at = spec.styles[at]?.inherit) {
    seen.add(at);
    const inherit = spec.styles[at]?.inherit;
    out.push({
      label: `${out.length ? "Inherits" : role} ${at}`,
      pointer: pointer("styles", at),
      detail: spec.styles[at] ? (inherit ? `inherits from ${inherit}` : undefined) : "undeclared",
    });
  }
  return out;
}

function fieldTargets(spec: TemplateSpec, runs: LabelRun[] | undefined): PickTarget[] {
  const fields = new Set<string>();
  for (const r of runs ?? []) if ("field" in r && !r.field.startsWith("self.")) fields.add(r.field);
  return [...fields].map((f) => ({ label: `Field ${f}`, pointer: pointer("fields", f), detail: spec.fields[f]?.label ?? "undeclared" }));
}

function findBlock(blocks: ResolvedBlock[], id: string): ResolvedBlock | undefined {
  for (const b of blocks) {
    if (b.id === id) return b;
    const inner = b.children && findBlock(b.children, id);
    if (inner) return inner;
  }
  return undefined;
}

function plain(block: ResolvedBlock): string {
  const text = (block.text ?? []).map((i) => ("text" in i && typeof i.text === "string" ? i.text : "")).join("");
  return text.length > 48 ? `${text.slice(0, 47)}…` : text;
}

/** A value for a quoted CSS attribute selector. */
const attr = (s: string) => s.replace(/["\\]/g, "\\$&");

const unique = (targets: PickTarget[]) => targets.filter((t, i) => targets.findIndex((u) => u.pointer === t.pointer) === i);

/** Where in the spec the picked thing comes from. */
export function describePick(source: PickSource, spec: TemplateSpec, result: ResolveResult | null): Pick | null {
  if (source.kind === "line" || source.kind === "band") {
    const index = spec.regions.findIndex((r) => r.id === source.region);
    const region = spec.regions[index];
    if (!region) return null;
    if (source.kind === "band") {
      const slots = region[source.band];
      const word = source.band === "header" ? "Header" : "Footer";
      return {
        title: `${word} of ${region.label}`,
        subtitle: `regions › ${region.id} › ${source.band}`,
        targets: unique([
          { label: `${word} of ${region.label}`, pointer: pointer("regions", index, source.band) },
          ...styleTargets(spec, slots?.style),
          ...fieldTargets(spec, [...(slots?.left ?? []), ...(slots?.center ?? []), ...(slots?.right ?? [])]),
        ]),
        selector: null,
      };
    }
    const line = region.lines?.[source.index];
    if (!line) return null;
    return {
      title: `Line ${source.index + 1} of ${region.label}`,
      subtitle: `regions › ${region.id} › lines › ${source.index}`,
      targets: unique([
        { label: `Line ${source.index + 1} of ${region.label}`, pointer: pointer("regions", index, "lines", source.index) },
        ...styleTargets(spec, line.style),
        ...("runs" in line
          ? fieldTargets(spec, line.runs)
          : !("fieldTable" in line)
            ? []
            : [
              ...styleTargets(spec, line.fieldTable.labelStyle, "Label style"),
              ...styleTargets(spec, line.fieldTable.valueStyle, "Value style"),
              ...fieldTargets(spec, line.fieldTable.fields.map((field) => ({ field }))),
            ]),
      ]),
      selector: `[data-region="${attr(region.id)}"] [data-region-line="${source.index}"]`,
    };
  }

  const block = result?.regions.map((r) => findBlock(r.blocks, source.blockId)).find(Boolean);
  if (!block) return null;
  const generatedId = block.type === "generated" ? String(block.attrs.generatedId ?? "") : undefined;
  const variant = generatedId || block.variant;
  const keys = ruleKeys(block.type, block.depth, variant, block.region).filter((k) => spec.blocks[k] !== undefined);
  const rule = resolveRule(spec.blocks, block.type, block.depth, variant, block.region);
  const targets: PickTarget[] = [];
  if (generatedId) {
    const g = spec.generated.findIndex((x) => x.id === generatedId);
    if (g >= 0) targets.push({ label: `Generated page ${spec.generated[g].title}`, pointer: pointer("generated", g), detail: spec.generated[g].macro });
  }
  const slot = typeof block.attrs.slot === "string" ? block.attrs.slot : undefined;
  const s = slot ? (spec.skeleton ?? []).findIndex((x) => x.slot === slot) : -1;
  if (s >= 0) targets.push({ label: `Locked slot ${slot}`, pointer: pointer("skeleton", s) });
  for (const key of [...keys].reverse()) targets.push({ label: `Rule ${key}`, pointer: pointer("blocks", key) });
  targets.push(...styleTargets(spec, rule?.style));
  if (rule?.frameStyle) targets.push(...styleTargets(spec, rule.frameStyle, "Frame style"));
  if (rule?.label?.style) targets.push(...styleTargets(spec, rule.label.style, "Label style"));
  if (rule?.numbering) targets.push({ label: `Counter ${rule.numbering.counter}`, pointer: pointer("counters", rule.numbering.counter) });
  if (block.paletteKey) targets.push({ label: `Palette entry ${block.paletteKey}`, pointer: pointer("authoring", "palette", block.paletteKey) });
  const text = plain(block);
  return {
    title: generatedId ? `Generated page` : `${block.type[0].toUpperCase()}${block.type.slice(1)}${block.number ? ` ${block.number}` : ""}`,
    subtitle: text ? `“${text}” · in ${block.region}` : `in ${block.region}`,
    targets: unique(targets),
    selector: `[data-block-id="${attr(block.id)}"]`,
  };
}

/** Read what was clicked off the paged HTML. */
export function pickSourceOf(el: Element): PickSource | null {
  const line = el.closest("[data-region-line]");
  if (line) {
    const region = line.closest("[data-region]")?.getAttribute("data-region");
    const index = Number(line.getAttribute("data-region-line"));
    return region && Number.isInteger(index) ? { kind: "line", region, index } : null;
  }
  const band = el.closest("[data-band]");
  if (band) {
    // A band is cloned into the page margins; the page's region is the
    // region its content belongs to.
    const page = band.closest(".pagedjs_page");
    const region = page?.querySelector(".pagedjs_page_content [data-region]")?.getAttribute("data-region");
    const kind = band.getAttribute("data-band");
    return region && (kind === "header" || kind === "footer") ? { kind: "band", region, band: kind } : null;
  }
  const block = el.closest("[data-block-id]")?.getAttribute("data-block-id");
  return block ? { kind: "block", blockId: block } : null;
}

/** Where the form editor shows a pointer's target. */
export interface FormLocation {
  section: SectionId;
  key?: string;
  /** Regions: which detail tab. */
  tab?: "general" | "lines" | "numbering" | "running" | "border" | "watermark";
}

export function formLocationOf(p: string, spec: TemplateSpec): FormLocation | null {
  const [head, a, b] = pointerSegments(p);
  switch (head) {
    case "page":
    case "watermark":
      return { section: "page" };
    case "fields":
    case "styles":
    case "counters":
    case "blocks":
    case "refs":
      return { section: head, key: a };
    case "authoring":
      return { section: "palette", key: b };
    case "regions": {
      const region = spec.regions[Number(a)];
      const tab = b === "lines" ? "lines" : b === "header" || b === "footer" ? "running" : b === "border" ? "border" : b === "watermark" ? "watermark" : b === "pageNumbering" ? "numbering" : "general";
      return { section: "regions", key: region?.id, tab };
    }
    case "generated":
      return { section: "generated", key: spec.generated[Number(a)]?.id };
    case "skeleton":
      return { section: "skeleton", key: spec.skeleton?.[Number(a)]?.slot };
    case "extends":
    case "onUnknownBlock":
      return { section: "settings" };
    default:
      return null;
  }
}
