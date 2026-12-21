import { CORE_BASE, flattenTemplate, REPORT_V1, type TemplateSpec, THESIS_V1 } from "@block-editor/template";
import { notFound } from "next/navigation";

import { TemplateStudio } from "@/templates/TemplateStudio";

const SYSTEM: Record<string, { name: string; spec: TemplateSpec; description: string }> = {
  "core-base": { name: "Core Base", spec: CORE_BASE, description: "System default template." },
  report: { name: "Report", spec: REPORT_V1, description: "A report with a cover, prelims, main matter and appendices." },
  thesis: { name: "Thesis", spec: THESIS_V1, description: "A thesis with a locked abstract and acknowledgements." },
};
const flatOf = (id: string, v: number) => (v === 1 && SYSTEM[id] ? flattenTemplate(SYSTEM[id].spec, flatOf) : null);

// Development only: the template studio over the system templates, as an
// editable draft, with no database, sign-in, or saving.
export default async function DevTemplatesPage({ searchParams }: { searchParams: Promise<{ template?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { template = "report" } = await searchParams;
  const slug = SYSTEM[template] ? template : "report";
  const { name, spec, description } = SYSTEM[slug];
  const parentFlat = spec.extends ? flatOf(spec.extends.id, spec.extends.version) : null;
  const now = new Date(0).toISOString();

  return (
    <TemplateStudio
      template={{ id: `dev-${slug}`, slug, name, description, workspaceName: "Dev Workspace", createdBy: "Dev" }}
      versions={[{ version: 1, status: "DRAFT", documents: 0, createdAt: now, publishedAt: null }]}
      version={1}
      status="DRAFT"
      spec={spec}
      parentFlat={parentFlat}
      canEdit
      parents={Object.entries(SYSTEM)
        .filter(([s]) => s !== slug)
        .map(([s, t]) => ({ templateId: `dev-${s}`, slug: s, name: t.name, versions: [1], system: true, flats: { 1: flatOf(s, 1)! } }))}
      persist={false}
    />
  );
}
