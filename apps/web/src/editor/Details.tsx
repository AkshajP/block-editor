"use client";

import type { Inline } from "@block-editor/doc-model";
import { formatNumeral } from "@block-editor/resolver";
import type { TemplateSpec } from "@block-editor/template";

import { fromPlainText, plainText } from "./plain";

const input = "w-full rounded border border-neutral-300 bg-white px-2 py-1 text-sm outline-none focus:border-neutral-500 disabled:bg-neutral-50";
const heading = "mb-2 text-xs font-medium uppercase tracking-wide text-neutral-500";

/** The template's fields: authors fill these; computed ones show their value. */
function Fields({
  spec,
  values,
  computed,
  missing,
  errors,
  readOnly,
  onChange,
}: {
  spec: TemplateSpec;
  values: Record<string, unknown>;
  computed: Record<string, unknown>;
  missing: Set<string>;
  errors: Record<string, string>;
  readOnly: boolean;
  onChange: (key: string, value: unknown) => void;
}) {
  const entries = Object.entries(spec.fields);
  if (entries.length === 0) return null;
  return (
    <section aria-label="Fields" data-fields-card="">
      <div className={heading}>Fields</div>
      <div className="space-y-3">
        {entries.map(([key, field]) => {
          const id = `field-${key}`;
          if ("computed" in field) {
            const v = computed[key];
            return (
              <div key={key}>
                <div className="mb-0.5 text-xs text-neutral-600">{field.label}</div>
                <div className="text-sm text-neutral-500" data-field-key={key}>
                  {v === undefined ? "—" : String(v)} <span className="text-xs">(computed)</span>
                </div>
              </div>
            );
          }
          const value = values[key];
          const error = errors[key];
          const invalid = missing.has(key) || !!error;
          const common = {
            id,
            "data-field-key": key,
            "aria-invalid": invalid || undefined,
            disabled: readOnly || field.type === "asset",
            className: `${input} ${invalid ? "border-red-400" : ""}`,
          };
          let control: React.ReactNode;
          if (field.type === "date") {
            control = <input type="date" {...common} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(key, e.target.value || undefined)} />;
          } else if (field.type === "number") {
            control = (
              <input type="number" {...common} value={typeof value === "number" ? value : ""} onChange={(e) => onChange(key, e.target.value === "" ? undefined : Number(e.target.value))} />
            );
          } else if (field.type === "richText") {
            const inlines = Array.isArray(value) ? (value as Inline[]) : undefined;
            control = <input {...common} value={plainText(inlines)} onChange={(e) => onChange(key, fromPlainText(e.target.value, inlines))} />;
          } else if (field.type === "asset") {
            control = <input {...common} value="" placeholder="Uploads come later" readOnly />;
          } else {
            control = <input {...common} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(key, e.target.value)} />;
          }
          return (
            <div key={key}>
              <label htmlFor={id} className="mb-0.5 block text-xs text-neutral-600">
                {field.label}
                {"required" in field && field.required ? <span className="text-red-500"> *</span> : null}
              </label>
              {control}
              {error && (
                <span className="mt-0.5 block text-xs text-red-600" data-field-error={key}>
                  {error}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Where each numbered region's page numbers start, where the template allows a choice. */
function PageNumbering({
  spec,
  pageStarts,
  readOnly,
  onChange,
}: {
  spec: TemplateSpec;
  pageStarts: Record<string, string | undefined>;
  readOnly: boolean;
  onChange: (regionId: string, value: string | undefined) => void;
}) {
  const numbered = spec.regions.filter((r) => r.pageNumbering);
  if (numbered.length === 0) return null;
  return (
    <section aria-label="Page numbering" data-page-numbering="">
      <div className={heading}>First page numbers</div>
      <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-x-2 gap-y-1.5">
        {numbered.map((region) => {
          const numbering = region.pageNumbering!;
          const locked = numbering.authorOverride === false;
          const placeholder = numbering.start === "continue" ? "continues" : formatNumeral(numbering.start, numbering.numeral);
          return [
            <label key={`${region.id}-l`} htmlFor={`page-start-${region.id}`} className="truncate text-xs text-neutral-600">
              {region.label}
            </label>,
            <input
              key={`${region.id}-i`}
              id={`page-start-${region.id}`}
              className="h-6 w-full rounded border border-neutral-200 px-1 text-sm text-neutral-800 disabled:bg-neutral-50"
              placeholder={placeholder}
              value={pageStarts[region.id] ?? ""}
              disabled={readOnly || locked}
              title={locked ? "The template fixes where this numbering starts" : "Any form: 3, iii, III"}
              aria-label={`${region.label} first page number`}
              onChange={(e) => onChange(region.id, e.target.value || undefined)}
            />,
          ];
        })}
      </div>
    </section>
  );
}

/** The sidebar's Details tab: template fields and page numbering. */
export function Details({
  spec,
  values,
  computed,
  missing,
  errors = {},
  pageStarts,
  readOnly,
  onFieldChange,
  onPageStartChange,
}: {
  spec: TemplateSpec;
  values: Record<string, unknown>;
  computed: Record<string, unknown>;
  missing: Set<string>;
  /** Values that don't fit the field's type, by key. */
  errors?: Record<string, string>;
  pageStarts: Record<string, string | undefined>;
  readOnly: boolean;
  onFieldChange: (key: string, value: unknown) => void;
  onPageStartChange: (regionId: string, value: string | undefined) => void;
}) {
  const empty = Object.keys(spec.fields).length === 0 && !spec.regions.some((r) => r.pageNumbering);
  return (
    <div className="space-y-6">
      {empty && <div className="text-sm text-neutral-400">This template has nothing to fill in.</div>}
      <Fields spec={spec} values={values} computed={computed} missing={missing} errors={errors} readOnly={readOnly} onChange={onFieldChange} />
      <PageNumbering spec={spec} pageStarts={pageStarts} readOnly={readOnly} onChange={onPageStartChange} />
    </div>
  );
}
