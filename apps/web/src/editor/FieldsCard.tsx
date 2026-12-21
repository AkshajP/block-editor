"use client";

import type { Inline } from "@block-editor/doc-model";
import type { TemplateSpec } from "@block-editor/template";

import { fromPlainText, plainText } from "./plain";

const input = "w-full rounded border border-neutral-300 bg-white px-2 py-1 text-sm outline-none focus:border-neutral-500 disabled:bg-neutral-50";

/** The template's fields: authors fill these; computed ones show their value. */
export function FieldsCard({
  spec,
  values,
  computed,
  missing,
  errors = {},
  readOnly,
  onChange,
}: {
  spec: TemplateSpec;
  values: Record<string, unknown>;
  computed: Record<string, unknown>;
  missing: Set<string>;
  /** Values that don't fit the field's type, by key. */
  errors?: Record<string, string>;
  readOnly: boolean;
  onChange: (key: string, value: unknown) => void;
}) {
  const entries = Object.entries(spec.fields);
  if (entries.length === 0) return null;
  return (
    <section className="mx-8 my-4 rounded-md border border-neutral-200 bg-neutral-50 p-3" aria-label="Fields" data-fields-card="">
      <div className="mb-2 text-xs font-medium uppercase tracking-wide text-neutral-500">Fields</div>
      <div className="grid grid-cols-[8rem_1fr] items-center gap-x-3 gap-y-2">
        {entries.map(([key, field]) => {
          const id = `field-${key}`;
          const label = (
            <label htmlFor={id} className="text-sm text-neutral-600">
              {field.label}
              {"required" in field && field.required ? <span className="text-red-500"> *</span> : null}
            </label>
          );
          if ("computed" in field) {
            const v = computed[key];
            return [
              <span key={`${key}-l`} className="text-sm text-neutral-600">{field.label}</span>,
              <span key={`${key}-v`} className="text-sm text-neutral-500" data-field-key={key}>
                {v === undefined ? "—" : String(v)} <span className="text-xs">(computed)</span>
              </span>,
            ];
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
          return [
            <span key={`${key}-l`}>{label}</span>,
            <span key={`${key}-c`}>
              {control}
              {error && (
                <span className="mt-0.5 block text-xs text-red-600" data-field-error={key}>
                  {error}
                </span>
              )}
            </span>,
          ];
        })}
      </div>
    </section>
  );
}
