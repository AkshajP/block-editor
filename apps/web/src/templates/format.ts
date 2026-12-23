// Readable JSON for template specs: keys in a familiar order (Postgres
// jsonb returns them shortest-first), and short objects and arrays on one
// line, so a cover line or a style reads as one row.

const ORDER: Record<string, string[]> = {
  top: ["specVersion", "extends", "page", "regions", "fields", "styles", "counters", "blocks", "refs", "generated", "authoring", "skeleton", "onUnknownBlock"],
  page: ["size", "facing", "margins"],
  margins: ["top", "bottom", "inner", "outer"],
  region: ["id", "label", "kind", "role", "startOnPage", "pageNumbering", "border", "header", "footer", "topLevel", "levels", "lines"],
  slots: ["style", "left", "center", "right"],
  line: ["style", "runs", "fieldTable", "image"],
  run: ["lit", "field", "counter", "pageNumber", "style"],
  field: ["label", "type", "required", "default", "format", "computed"],
  style: [
    "inherit", "font", "size", "leading", "bold", "italic", "smallCaps", "color", "align",
    "spaceBefore", "spaceAfter", "indentFirstLine", "indentLeft", "width",
    "keepWithNext", "keepTogether", "widows", "orphans",
    "background", "border", "borderTop", "borderBottom", "padding", "bullet", "listNumber",
  ],
  counter: ["incrementOn", "resetBy", "startAt", "numeral"],
  block: ["style", "frameStyle", "numbering", "label", "labelPlacement", "startOnPage", "tocDepth"],
  generated: ["id", "title", "macro", "place", "options", "entries"],
  entry: ["style", "leader", "showPage", "runs", "unnumbered"],
  palette: ["label", "base", "variant", "focus", "require", "marks", "children", "defaults"],
  skeleton: ["slot", "region", "palette", "title"],
};

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

function sortKeys(obj: { [k: string]: Json }, order: string[] | undefined): { [k: string]: Json } {
  if (!order) return obj;
  const rank = (k: string) => {
    const i = order.indexOf(k);
    return i < 0 ? order.length : i;
  };
  return Object.fromEntries(Object.entries(obj).sort(([a], [b]) => rank(a) - rank(b)));
}

const isObj = (v: Json): v is { [k: string]: Json } => typeof v === "object" && v !== null && !Array.isArray(v);
const mapValues = (o: { [k: string]: Json }, f: (v: Json, k: string) => Json) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v, k)]));
const each = (v: Json, kind: string): Json => (isObj(v) ? mapValues(v, (x) => order(x, kind)) : v);
const items = (v: Json, kind: string): Json => (Array.isArray(v) ? v.map((x) => order(x, kind)) : v);

/** Reorder keys by what kind of object `value` is. */
function order(value: Json, kind: string): Json {
  if (!isObj(value)) return value;
  const o = sortKeys(value, ORDER[kind]);
  switch (kind) {
    case "top":
      return mapValues(o, (v, k) => {
        if (k === "page") return order(v, "page");
        if (k === "regions") return items(v, "region");
        if (k === "fields") return each(v, "field");
        if (k === "styles") return each(v, "style");
        if (k === "counters") return each(v, "counter");
        if (k === "blocks") return each(v, "block");
        if (k === "refs" && isObj(v)) return mapValues(v, (r) => (isObj(r) ? mapValues(r, (l) => order(l, "label")) : r));
        if (k === "generated") return items(v, "generated");
        if (k === "authoring" && isObj(v)) return { ...v, palette: each(v.palette ?? {}, "palette") };
        if (k === "skeleton") return items(v, "skeleton");
        return v;
      });
    case "page":
      return mapValues(o, (v, k) => (k === "margins" ? order(v, "margins") : v));
    case "region":
      return mapValues(o, (v, k) => (k === "lines" ? items(v, "line") : k === "header" || k === "footer" ? order(v, "slots") : v));
    case "slots":
      return mapValues(o, (v, k) => (k === "style" ? v : items(v, "run")));
    case "line":
    case "label":
      return mapValues(o, (v, k) => (k === "runs" ? items(v, "run") : v));
    case "block":
      return mapValues(o, (v, k) => (k === "label" ? order(v, "label") : v));
    case "generated":
      return mapValues(o, (v, k) => (k === "entries" ? each(v, "entry") : v));
    case "entry":
      return mapValues(o, (v, k) => (k === "runs" ? items(v, "run") : k === "unnumbered" ? order(v, "label") : v));
    default:
      return o;
  }
}

const WIDTH = 110;

function inline(v: Json): string {
  if (Array.isArray(v)) return v.length ? `[${v.map(inline).join(", ")}]` : "[]";
  if (isObj(v)) {
    const entries = Object.entries(v);
    return entries.length ? `{ ${entries.map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(", ")} }` : "{}";
  }
  return JSON.stringify(v);
}

function print(v: Json, indent: string, prefixLength: number): string {
  const flat = inline(v);
  if (indent.length + prefixLength + flat.length <= WIDTH || (!Array.isArray(v) && !isObj(v))) return flat;
  const inner = `${indent}  `;
  if (Array.isArray(v)) return `[\n${v.map((x) => inner + print(x, inner, 0)).join(",\n")}\n${indent}]`;
  const entries = Object.entries(v);
  return `{\n${entries.map(([k, x]) => `${inner}${JSON.stringify(k)}: ${print(x, inner, JSON.stringify(k).length + 2)}`).join(",\n")}\n${indent}}`;
}

/** A template spec as readable JSON text. */
export function formatSpec(spec: unknown): string {
  return `${print(order(spec as Json, "top"), "", 0)}\n`;
}
