"use client";

import { FONT_FAMILIES } from "@block-editor/fonts";
import { watermarkItemCss } from "@block-editor/render-dom";
import { styleToCss } from "@block-editor/render-dom";
import { type StyleSpec, type TemplateSpec, WATERMARK_POSITIONS, type WatermarkItem, type WatermarkPosition, type WatermarkSpec } from "@block-editor/template";
import { ArrowDown, ArrowUp, Bold, ImagePlus, Italic, Sparkles, Trash2, Type } from "lucide-react";
import { useRef, useState } from "react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { assetUrl, IMAGE_ACCEPT, uploadAsset } from "@/lib/assetClient";
import { cn } from "@/lib/utils";

import {
  addWatermarkItem,
  applyStyle,
  type CanvasSelection,
  copyWatermark,
  moveWatermarkItem,
  pruneStyles,
  removeWatermarkItem,
  setWatermark,
  styleNameAt,
  updateWatermarkItem,
  WATERMARK_TEXT_STYLE,
  watermarkAt,
  type WatermarkScope,
} from "./canvasModel";
import { useStudio } from "./context";
import { inputCls } from "./controls";
import { effectiveSpec, resolveStyle } from "./model";
import { useBundledFonts } from "./records";

const PAGE_PT = { A4: { w: 595.28, h: 841.89 }, Letter: { w: 612, h: 792 } } as const;

/** Starting points: one or more items, each with its own text style. */
interface Preset {
  id: string;
  label: string;
  hint: string;
  /** Uses an uploaded image (asked for first). */
  image?: boolean;
  items: (assetId: string) => { item: WatermarkItem; style?: Partial<StyleSpec> }[];
}

export const WATERMARK_PRESETS: Preset[] = [
  { id: "diagonal", label: "Diagonal text", hint: "DRAFT across the page", items: () => [{ item: { text: "DRAFT", rotate: -45 } }] },
  { id: "banner", label: "Text across the top", hint: "CONFIDENTIAL above the text", items: () => [{ item: { text: "CONFIDENTIAL", position: "top", offset: { y: -36 }, opacity: 0.35 }, style: { size: 18, bold: true, color: "#b91c1c" } }] },
  { id: "logo", label: "Logo in the centre", hint: "A faint image behind the text", image: true, items: (id) => [{ item: { image: { assetId: id, width: 45 }, opacity: 0.12 } }] },
  {
    id: "logo-text",
    label: "Logo with text over it",
    hint: "An image, and text on top of it",
    image: true,
    items: (id) => [
      { item: { image: { assetId: id, width: 45 }, opacity: 0.12 } },
      { item: { text: "CONFIDENTIAL", rotate: -30, opacity: 0.25 }, style: { size: 48, bold: true, color: "#555555" } },
    ],
  },
  { id: "corner", label: "Corner logo", hint: "A small image, bottom right", image: true, items: (id) => [{ item: { image: { assetId: id, width: 12 }, position: "bottom-right", opacity: 0.4 } }] },
];

/** A watermark in a few words: “DRAFT” + image, … */
export function describeWatermark(mark: WatermarkSpec | null | undefined): string {
  if (!mark) return "None";
  return mark.items.map((i) => ("text" in i ? `“${i.text.trim()}”` : "image")).join(" + ") || "Empty";
}

const filled = (item: WatermarkItem) => ({
  position: item.position ?? "center",
  offset: { x: item.offset?.x ?? 0, y: item.offset?.y ?? 0 },
  rotate: item.rotate ?? 0,
  opacity: item.opacity ?? 0.15,
});

/**
 * One layer of a watermark as it sits on a page: items on the text area,
 * placed by the renderer's own mapping (`watermarkItemCss`). With
 * `onSelectItem`, items can be clicked (the canvas).
 */
export function WatermarkLayer({
  mark,
  spec,
  layer,
  scope,
  selected,
  onSelectItem,
  className,
}: {
  mark: WatermarkSpec;
  spec: TemplateSpec;
  layer: "behind" | "front";
  scope?: WatermarkScope;
  selected?: number;
  onSelectItem?: (index: number) => void;
  className?: string;
}) {
  const size = PAGE_PT[spec.page.size] ?? PAGE_PT.A4;
  const m = spec.page.margins;
  const items = mark.items.map((item, index) => ({ item, index })).filter(({ item }) => (item.layer ?? "behind") === layer);
  if (!items.length) return null;
  return (
    <div className={cn("pointer-events-none absolute", className)} style={{ top: `${m.top}pt`, bottom: `${m.bottom}pt`, left: `${m.inner}pt`, right: `${m.outer}pt` }} data-canvas-watermark={layer} data-watermark-scope-of={scope}>
      {items.map(({ item, index }) => {
        const src = "image" in item ? assetUrl(item.image.assetId) : undefined;
        const css = "text" in item && item.style && spec.styles[item.style] ? styleToCss(resolveStyle(spec.styles, item.style)) : undefined;
        return (
          <div
            key={index}
            className={cn("absolute text-center whitespace-pre", onSelectItem && "pointer-events-auto cursor-pointer", selected === index && "outline-2 outline-offset-2 outline-blue-500")}
            style={watermarkItemCss(filled(item))}
            onClick={
              onSelectItem &&
              ((e) => {
                e.stopPropagation();
                onSelectItem(index);
              })
            }
            data-canvas-watermark-item={index}
            {...(selected === index ? { "data-canvas-selected": "" } : {})}
          >
            {"image" in item ? (
              src ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={src} alt="" className="block max-w-none" style={{ width: `${(size.w * (item.image.width ?? 50)) / 100}pt` }} />
              ) : (
                <div className="flex items-center justify-center border border-dashed border-neutral-400 font-sans text-[10pt] text-neutral-500" style={{ width: `${(size.w * (item.image.width ?? 50)) / 100}pt`, height: "60pt" }}>
                  image
                </div>
              )
            ) : (
              <div style={{ ...css, margin: 0 }}>{item.text}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Nine spots on the text area, as a 3 × 3 grid. */
export function PositionPicker({ value, onChange, disabled, small }: { value: WatermarkPosition; onChange: (p: WatermarkPosition) => void; disabled?: boolean; small?: boolean }) {
  return (
    <div className={cn("grid shrink-0 grid-cols-3 gap-0.5 rounded border bg-white p-0.5", small ? "size-12" : "size-16")} role="radiogroup" aria-label="Position">
      {WATERMARK_POSITIONS.map((p) => (
        <button
          key={p}
          type="button"
          role="radio"
          aria-checked={value === p}
          aria-label={p}
          title={p}
          disabled={disabled}
          className={cn("rounded-sm", value === p ? "bg-blue-600" : "bg-neutral-200 hover:bg-neutral-300")}
          onClick={() => onChange(p)}
          data-position={p}
        />
      ))}
    </div>
  );
}

export const ANGLES = [
  { value: 0, label: "Horizontal" },
  { value: -45, label: "Diagonal ↗" },
  { value: 45, label: "Diagonal ↘" },
  { value: -30, label: "Slanted ↗" },
  { value: -90, label: "Vertical" },
];

/**
 * Every section's watermark in one place: the document's (on every page),
 * and per section whether it follows that, has none, or has its own. One
 * section's watermark can be copied to others.
 */
export function WatermarkSections({ initial }: { initial?: WatermarkScope }) {
  const { flat, setOwn, readOnly } = useStudio();
  const [scope, setScope] = useState<WatermarkScope>(initial ?? "document");
  const current = scope === "document" || flat.regions.some((r) => r.id === scope) ? scope : "document";
  const ownMark = current !== "document" ? flat.regions.find((r) => r.id === current)?.watermark : undefined;
  const status = (id: string) => {
    const w = flat.regions.find((r) => r.id === id)?.watermark;
    if (w === undefined) return { kind: "inherit" as const, text: flat.watermark ? `Document’s: ${describeWatermark(flat.watermark)}` : "None (follows the document)" };
    if (w === null) return { kind: "none" as const, text: "None here" };
    return { kind: "own" as const, text: `Own: ${describeWatermark(w)}` };
  };
  const [copying, setCopying] = useState<string[] | null>(null);

  return (
    <div className="grid grid-cols-[15rem_minmax(0,1fr)] gap-5" data-watermark-sections="">
      <nav className="flex flex-col gap-1" aria-label="Where">
        <ScopeButton active={current === "document"} onClick={() => setScope("document")} scope="document" title="Whole document" subtitle={flat.watermark ? describeWatermark(flat.watermark) : "None"} tone={flat.watermark ? "own" : "none"} />
        <div className="mt-2 mb-0.5 px-1 text-[10px] font-semibold tracking-wide text-neutral-500 uppercase">Sections</div>
        {flat.regions.map((r, i) => {
          const s = status(r.id);
          return <ScopeButton key={r.id} active={current === r.id} onClick={() => setScope(r.id)} scope={r.id} title={`${i + 1}. ${r.label}`} subtitle={s.text} tone={s.kind === "own" ? "own" : s.kind === "none" ? "none" : flat.watermark ? "inherit" : "none"} />;
        })}
      </nav>
      <div className="flex min-w-0 flex-col gap-3">
        <div className="text-sm font-medium">{current === "document" ? "Whole document: every section that doesn’t set its own" : `Section: ${flat.regions.find((r) => r.id === current)?.label}`}</div>
        <WatermarkEditor key={current} scope={current} />
        {ownMark && !readOnly && (
          <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-xs">
            {copying === null ? (
              <button type="button" className="h-7 rounded-md border px-2 hover:bg-neutral-50" onClick={() => setCopying([])} data-watermark-copy="">
                Copy to other sections…
              </button>
            ) : (
              <>
                <span className="text-neutral-600">Copy to:</span>
                {flat.regions
                  .filter((r) => r.id !== current)
                  .map((r) => (
                    <label key={r.id} className="flex items-center gap-1">
                      <input type="checkbox" checked={copying.includes(r.id)} onChange={(e) => setCopying(e.target.checked ? [...copying, r.id] : copying.filter((x) => x !== r.id))} data-watermark-copy-to={r.id} />
                      {r.label}
                    </label>
                  ))}
                <button
                  type="button"
                  className="h-7 rounded-md bg-blue-600 px-2 text-white disabled:opacity-50"
                  disabled={!copying.length}
                  onClick={() => {
                    setOwn((o) => copyWatermark(o, flat, current, copying));
                    setCopying(null);
                  }}
                  data-watermark-copy-apply=""
                >
                  Copy
                </button>
                <button type="button" className="h-7 rounded-md border px-2" onClick={() => setCopying(null)}>
                  Cancel
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ScopeButton({ active, onClick, scope, title, subtitle, tone }: { active: boolean; onClick: () => void; scope: string; title: string; subtitle: string; tone: "own" | "inherit" | "none" }) {
  return (
    <button
      type="button"
      className={cn("flex flex-col items-start rounded-md border px-2.5 py-1.5 text-left", active ? "border-blue-400 bg-blue-50/60 ring-1 ring-blue-400" : "border-neutral-200 hover:bg-neutral-50")}
      onClick={onClick}
      data-watermark-scope={scope}
    >
      <span className="text-sm font-medium">{title}</span>
      <span className={cn("max-w-full truncate text-[11px]", tone === "own" ? "text-blue-700" : tone === "inherit" ? "text-neutral-600" : "text-neutral-400")} data-watermark-status="">
        {subtitle}
      </span>
    </button>
  );
}

/**
 * One scope's watermark as a stack of items, like blocks: text (with a
 * style of its own) or images, each placed, turned, faded and layered on its
 * own, painted in order so later items sit on top.
 */
export function WatermarkEditor({ scope }: { scope: WatermarkScope }) {
  const { flat, parentFlat, setOwn, readOnly, assetOwner } = useStudio();
  useBundledFonts();
  const value = watermarkAt(flat, scope);
  const items = value?.items ?? [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const pending = useRef<{ kind: "add" } | { kind: "replace"; index: number } | { kind: "preset"; preset: Preset } | null>(null);

  const edit = (fn: (own: TemplateSpec) => TemplateSpec) => !readOnly && setOwn(fn);
  /** Removing items drops styles this version made that nothing names any more. */
  const pruned = (spec: TemplateSpec, names: (string | undefined)[]) => pruneStyles(spec, parentFlat, effectiveSpec(spec, parentFlat), names);
  const addItems = (list: { item: WatermarkItem; style?: Partial<StyleSpec> }[]) =>
    edit((o) => {
      let spec = o;
      for (const { item, style } of list) spec = addWatermarkItem(spec, effectiveSpec(spec, parentFlat), scope, item, { ...WATERMARK_TEXT_STYLE, ...style }).spec;
      return spec;
    });
  const pickImage = (p: NonNullable<typeof pending.current>) => {
    pending.current = p;
    fileInput.current?.click();
  };
  const onFile = async (file: File | undefined) => {
    const p = pending.current;
    pending.current = null;
    if (!file || !p) return;
    setBusy(true);
    setError(null);
    try {
      const id = await uploadAsset(file, assetOwner);
      if (p.kind === "add") addItems([{ item: { image: { assetId: id, width: 40 } } }]);
      else if (p.kind === "preset") addItems(p.preset.items(id));
      else {
        const it = items[p.index];
        if (it && "image" in it) edit((o) => updateWatermarkItem(o, flat, scope, p.index, { image: { ...it.image, assetId: id } }));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const mode = value === undefined ? "inherit" : value === null ? "none" : "own";
  const size = PAGE_PT[flat.page.size] ?? PAGE_PT.A4;
  const thumb = 150;
  const showItems = scope === "document" || mode !== "inherit";

  return (
    <div className="flex flex-col gap-3" data-watermark-editor={scope}>
      {scope !== "document" && (
        <div className="inline-flex self-start rounded-md border bg-neutral-50 p-0.5 text-xs" role="radiogroup" aria-label="This section's watermark">
          {(
            [
              ["inherit", flat.watermark ? "Same as the document" : "Same as the document (none)"],
              ["none", "None here"],
              ["own", "Its own"],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              disabled={readOnly}
              data-watermark-mode={m}
              className={cn("rounded px-2 py-1", mode === m ? "bg-white font-medium shadow-sm" : "text-neutral-600")}
              // Its own starts as a copy of the document's, to change from there.
              onClick={() => edit((o) => setWatermark(o, flat, scope, m === "inherit" ? undefined : m === "none" ? null : (flat.watermark ?? { items: [] })))}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {scope !== "document" && mode === "inherit" && <p className="text-xs text-neutral-500">{flat.watermark ? `This section shows the document’s watermark: ${describeWatermark(flat.watermark)}.` : "The document has no watermark."}</p>}

      {showItems && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-5">
          <div className="flex min-w-0 flex-col gap-2">
            {items.length === 0 && (
              <p className="text-xs text-neutral-500">
                {scope === "document" ? "No watermark yet." : "No watermark in this section."} Add text or an image, or start from a style{scope === "document" ? "" : ", to give it its own"}.
              </p>
            )}
            {items.length > 1 && <p className="text-[11px] text-neutral-500">Painted top to bottom: later items sit on top of earlier ones.</p>}
            {items.map((item, index) => (
              <ItemCard
                key={index}
                scope={scope}
                index={index}
                item={item}
                count={items.length}
                busy={busy}
                onMove={(d) => edit((o) => moveWatermarkItem(o, flat, scope, index, d))}
                onRemove={() => edit((o) => pruned(removeWatermarkItem(o, flat, scope, index), ["text" in item ? item.style : undefined]))}
                onPatch={(p) => edit((o) => updateWatermarkItem(o, flat, scope, index, p))}
                onReplaceImage={() => pickImage({ kind: "replace", index })}
              />
            ))}
            {!readOnly && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" className="inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs hover:bg-neutral-50" onClick={() => addItems([{ item: { text: "DRAFT", rotate: -45 } }])} data-watermark-add="text">
                  <Type className="size-3.5" /> Add text
                </button>
                <button type="button" className="inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs hover:bg-neutral-50 disabled:opacity-50" disabled={busy} onClick={() => pickImage({ kind: "add" })} data-watermark-add="image">
                  <ImagePlus className="size-3.5" /> {busy ? "Uploading…" : "Add image"}
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" className="inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs hover:bg-neutral-50" data-watermark-presets="">
                      <Sparkles className="size-3.5" /> Styles ▾
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-64">
                    {WATERMARK_PRESETS.map((p) => (
                      <DropdownMenuItem key={p.id} onSelect={() => (p.image ? pickImage({ kind: "preset", preset: p }) : addItems(p.items("")))} data-watermark-preset={p.id}>
                        <div className="flex flex-col">
                          <span>{p.label}</span>
                          <span className="text-[11px] text-neutral-500">
                            {p.hint}
                            {p.image ? " (choose an image)" : ""}
                          </span>
                        </div>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
            <input
              ref={fileInput}
              type="file"
              accept={IMAGE_ACCEPT}
              className="hidden"
              data-watermark-upload=""
              onChange={(e) => {
                void onFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            {error && (
              <p className="text-xs text-red-600" role="alert">
                {error}
              </p>
            )}
          </div>
          <div className="flex flex-col items-center gap-1">
            <div className="relative overflow-hidden border bg-white shadow-sm" style={{ width: thumb, height: (thumb * size.h) / size.w }} aria-hidden>
              <div className="absolute top-0 left-0 origin-top-left" style={{ width: `${size.w}pt`, height: `${size.h}pt`, transform: `scale(${thumb / ((size.w * 4) / 3)})` }}>
                {value && <WatermarkLayer mark={value} spec={flat} layer="behind" />}
                <div className="absolute flex flex-col gap-[6pt]" style={{ top: `${flat.page.margins.top}pt`, left: `${flat.page.margins.inner}pt`, right: `${flat.page.margins.outer}pt` }}>
                  {Array.from({ length: 14 }, (_, i) => (
                    <div key={i} className="h-[7pt] rounded-sm bg-neutral-200/80" style={{ width: i % 5 === 4 ? "60%" : "100%" }} />
                  ))}
                </div>
                {value && <WatermarkLayer mark={value} spec={flat} layer="front" />}
              </div>
            </div>
            <span className="text-[10px] text-neutral-500">Page preview</span>
          </div>
        </div>
      )}
    </div>
  );
}

function ItemCard({
  scope,
  index,
  item,
  count,
  busy,
  onMove,
  onRemove,
  onPatch,
  onReplaceImage,
}: {
  scope: WatermarkScope;
  index: number;
  item: WatermarkItem;
  count: number;
  busy: boolean;
  onMove: (d: -1 | 1) => void;
  onRemove: () => void;
  onPatch: (p: Parameters<typeof updateWatermarkItem>[4]) => void;
  onReplaceImage: () => void;
}) {
  const { flat, readOnly, setOwn } = useStudio();
  const sel: CanvasSelection = { kind: "watermark", scope, index };
  const styleName = "text" in item ? styleNameAt(flat, { kind: "watermark", scope, index }) : undefined;
  const st = styleName && flat.styles[styleName] ? resolveStyle(flat.styles, styleName) : {};
  const fmt = (p: Partial<StyleSpec>) => !readOnly && setOwn((o) => applyStyle(o, flat, sel, p));
  const f = filled(item);
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-white p-2.5" data-watermark-item-card={index}>
      <div className="flex items-center gap-2 text-xs">
        {"text" in item ? <Type className="size-3.5 text-neutral-500" /> : <ImagePlus className="size-3.5 text-neutral-500" />}
        <span className="font-medium">{"text" in item ? "Text" : "Image"}</span>
        {styleName && <span className="rounded bg-blue-50 px-1 font-mono text-[10px] text-blue-800">{styleName}</span>}
        {!readOnly && (
          <span className="ml-auto flex items-center gap-0.5">
            <button type="button" className="rounded p-1 text-neutral-500 hover:bg-neutral-100 disabled:opacity-30" disabled={index === 0} title="Move up the list: painted under the item above" aria-label="Move up the list" onClick={() => onMove(-1)}>
              <ArrowUp className="size-3.5" />
            </button>
            <button type="button" className="rounded p-1 text-neutral-500 hover:bg-neutral-100 disabled:opacity-30" disabled={index === count - 1} title="Move down the list: painted over the item below" aria-label="Move down the list" onClick={() => onMove(1)}>
              <ArrowDown className="size-3.5" />
            </button>
            <button type="button" className="rounded p-1 text-neutral-500 hover:bg-red-50 hover:text-red-700" aria-label="Remove item" onClick={onRemove} data-watermark-remove={index}>
              <Trash2 className="size-3.5" />
            </button>
          </span>
        )}
      </div>
      {"text" in item ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <input className={cn(inputCls, "h-7 w-44 text-xs")} value={item.text} disabled={readOnly} onChange={(e) => onPatch({ text: e.target.value })} aria-label="Watermark text" data-watermark-text={index} />
          <select className={cn(inputCls, "h-7 w-36 text-xs")} value={st.font ?? ""} disabled={readOnly} aria-label="Font" onChange={(e) => fmt({ font: e.target.value || undefined })}>
            <option value="">(inherit)</option>
            {FONT_FAMILIES.map((ff) => (
              <option key={ff.family} value={ff.family}>
                {ff.family}
              </option>
            ))}
          </select>
          <input className={cn(inputCls, "h-7 w-14 text-xs")} type="number" min={1} value={st.size ?? ""} disabled={readOnly} aria-label="Size" title="Size (pt)" onChange={(e) => e.target.valueAsNumber > 0 && fmt({ size: e.target.valueAsNumber })} />
          <button type="button" aria-pressed={!!st.bold} aria-label="Bold" disabled={readOnly} className={cn("rounded p-1", st.bold ? "bg-blue-100 text-blue-800" : "hover:bg-neutral-100")} onClick={() => fmt({ bold: !st.bold })}>
            <Bold className="size-3.5" />
          </button>
          <button type="button" aria-pressed={!!st.italic} aria-label="Italic" disabled={readOnly} className={cn("rounded p-1", st.italic ? "bg-blue-100 text-blue-800" : "hover:bg-neutral-100")} onClick={() => fmt({ italic: !st.italic })}>
            <Italic className="size-3.5" />
          </button>
          <input type="color" className="h-7 w-8" value={/^#[0-9a-f]{6}$/i.test(st.color ?? "") ? st.color : "#888888"} disabled={readOnly} aria-label="Colour" onChange={(e) => fmt({ color: e.target.value })} />
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <div className="flex h-10 w-14 items-center justify-center overflow-hidden rounded border bg-neutral-50">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {assetUrl(item.image.assetId) ? <img src={assetUrl(item.image.assetId)} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-[9px] text-neutral-400">no preview</span>}
          </div>
          <button type="button" className="h-7 rounded-md border px-2 text-xs hover:bg-neutral-50 disabled:opacity-50" disabled={readOnly || busy} onClick={onReplaceImage}>
            Replace
          </button>
          <label className="flex items-center gap-1.5 text-xs text-neutral-600">
            Width
            <input type="range" min={5} max={100} step={5} value={item.image.width ?? 50} disabled={readOnly} onChange={(e) => onPatch({ image: { ...item.image, width: Number(e.target.value) } })} aria-label="Image width" />
            {item.image.width ?? 50}%
          </label>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-600">
        <PositionPicker small value={f.position} disabled={readOnly} onChange={(position) => onPatch({ position: position === "center" ? undefined : position })} />
        <label className="flex items-center gap-1" title="Nudge right/down, pt">
          Nudge
          <input type="number" className={cn(inputCls, "h-7 w-14 text-xs")} value={item.offset?.x ?? ""} placeholder="x" disabled={readOnly} aria-label="Offset x" onChange={(e) => onPatch({ offset: cleanOffset({ ...item.offset, x: e.target.value === "" ? undefined : e.target.valueAsNumber }) })} />
          <input type="number" className={cn(inputCls, "h-7 w-14 text-xs")} value={item.offset?.y ?? ""} placeholder="y" disabled={readOnly} aria-label="Offset y" onChange={(e) => onPatch({ offset: cleanOffset({ ...item.offset, y: e.target.value === "" ? undefined : e.target.valueAsNumber }) })} />
        </label>
        <select className={cn(inputCls, "h-7 w-32 text-xs")} value={f.rotate} disabled={readOnly} aria-label="Angle" onChange={(e) => onPatch({ rotate: Number(e.target.value) || undefined })}>
          {[...ANGLES, ...(ANGLES.some((a) => a.value === f.rotate) ? [] : [{ value: f.rotate, label: `${f.rotate}°` }])].map((a) => (
            <option key={a.value} value={a.value}>
              {a.label}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1">
          Opacity
          <input type="range" min={0.05} max={1} step={0.05} value={f.opacity} disabled={readOnly} onChange={(e) => onPatch({ opacity: Number(e.target.value) })} aria-label="Opacity" />
          {Math.round(f.opacity * 100)}%
        </label>
        <select className={cn(inputCls, "h-7 w-36 text-xs")} value={item.layer ?? "behind"} disabled={readOnly} aria-label="Layer" onChange={(e) => onPatch({ layer: e.target.value === "front" ? "front" : undefined })}>
          <option value="behind">Behind text</option>
          <option value="front">In front of text</option>
        </select>
      </div>
    </div>
  );
}

function cleanOffset(o: { x?: number; y?: number }): { x?: number; y?: number } | undefined {
  const out = Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === "number" && Number.isFinite(v) && v !== 0));
  return Object.keys(out).length ? out : undefined;
}
