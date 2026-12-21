import type { BlockId } from "@block-editor/doc-model";
import { CORE_BASE, flattenTemplate, provisionSkeleton, REPORT_V1, THESIS_V1 } from "@block-editor/template";
import { notFound } from "next/navigation";

import { DEV_CONTENT, DEV_FIELDS } from "@/editor/devFixture";
import { DocumentEditor } from "@/editor/DocumentEditor";

const TEMPLATES = { report: REPORT_V1, thesis: THESIS_V1, base: CORE_BASE };

// Development only: the editor over fixture data, with no database, sign-in,
// or saving, so the real editor can be driven by browser tests.
export default async function DevEditorPage({ searchParams }: { searchParams: Promise<{ template?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { template = "report" } = await searchParams;
  const raw = TEMPLATES[template as keyof typeof TEMPLATES] ?? REPORT_V1;
  const spec = flattenTemplate(raw, (id, v) => (id === "core-base" && v === 1 ? CORE_BASE : null));
  // Provisioned as the server would provision a new document (thesis: a
  // locked Abstract, and the fixture's Acknowledgements adopted).
  let n = 0;
  const { content } = provisionSkeleton(DEV_CONTENT, spec, () => `blk_dev${n++}` as BlockId);
  return <DocumentEditor title="Dev: System Design Report" spec={spec} content={content} fieldValues={DEV_FIELDS} readOnly={false} />;
}
