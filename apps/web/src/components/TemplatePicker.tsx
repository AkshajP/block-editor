"use client";

import { useEffect, useState } from "react";

export interface TemplateOption {
  templateId: string;
  slug: string;
  name: string;
  description: string | null;
  /** Published versions, newest first. */
  versions: number[];
}

export interface TemplateChoice {
  templateId: string;
  version: number;
}

/** The templates the user can use, from GET /api/templates. */
export function useTemplates(enabled: boolean): { templates: TemplateOption[] | null; error: string | null } {
  const [templates, setTemplates] = useState<TemplateOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || templates) return;
    let live = true;
    fetch("/api/templates")
      .then(async (res) => {
        if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Couldn't load templates");
        return res.json();
      })
      .then((list: TemplateOption[]) => live && setTemplates(list))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [enabled, templates]);
  return { templates, error };
}

/** A list of templates, one selectable, with a version picker for the
 * selected one (latest by default). */
export function TemplatePicker({
  templates,
  value,
  onChange,
  current,
}: {
  templates: TemplateOption[];
  value: TemplateChoice | null;
  onChange: (choice: TemplateChoice) => void;
  /** The document's current template, marked in the list. */
  current?: TemplateChoice;
}) {
  if (templates.length === 0) return <p className="text-sm text-neutral-500">No published templates.</p>;
  return (
    <ul className="flex flex-col gap-2" role="radiogroup" aria-label="Template" data-template-picker="">
      {templates.map((t) => {
        const selected = value?.templateId === t.templateId;
        return (
          <li key={t.templateId}>
            <label
              className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm ${selected ? "border-neutral-900 bg-neutral-50" : "border-neutral-200 hover:bg-neutral-50"}`}
              data-template-slug={t.slug}
            >
              <input
                type="radio"
                name="template"
                className="mt-1"
                checked={selected}
                onChange={() => onChange({ templateId: t.templateId, version: t.versions[0] })}
              />
              <span className="min-w-0 flex-1">
                <span className="font-medium text-neutral-900">{t.name}</span>
                {current?.templateId === t.templateId && <span className="ml-2 text-xs text-neutral-500">(current: v{current.version})</span>}
                {t.description && <span className="mt-0.5 block text-neutral-500">{t.description}</span>}
              </span>
              <select
                className="rounded border border-neutral-300 bg-white px-1 py-0.5 text-xs"
                aria-label={`${t.name} version`}
                value={selected ? value.version : t.versions[0]}
                onChange={(e) => onChange({ templateId: t.templateId, version: Number(e.target.value) })}
                onClick={(e) => e.stopPropagation()}
              >
                {t.versions.map((v, i) => (
                  <option key={v} value={v}>
                    v{v}
                    {i === 0 ? " (latest)" : ""}
                  </option>
                ))}
              </select>
            </label>
          </li>
        );
      })}
    </ul>
  );
}
