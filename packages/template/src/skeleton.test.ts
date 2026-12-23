import { describe, expect, it } from "vitest";
import { type Block, type BlockId, type ContentDoc, ContentDocSchema, emptyContentDoc } from "@block-editor/doc-model";
import { CORE_BASE } from "./core-base";
import { flattenTemplate } from "./flatten";
import { plainTitle, provisionSkeleton, skeletonProblems, validateSkeleton } from "./skeleton";
import { THESIS_V1 } from "./templates/thesis";
import type { TemplateSpec } from "./types";
import { validateTemplateForPublish } from "./validate";

const thesis = flattenTemplate(THESIS_V1, (id, v) => (id === "core-base" && v === 1 ? CORE_BASE : null));

function ids() {
  let n = 0;
  return () => `blk_${n++}` as BlockId;
}

const section = (id: string, title: string, extra: Record<string, unknown> = {}): Block =>
  ({ id: `blk_${id}`, type: "section", attrs: { title: [{ text: title }], numbered: true, ...extra }, children: [] }) as Block;

const doc = (regions: ContentDoc["regions"]): ContentDoc => ({ schemaVersion: 1, regions });

const slots = (content: ContentDoc, region: string) =>
  content.regions[region].blocks.map((b) => [(b.attrs as { slot?: string }).slot ?? null, plainTitle(b)]);

describe("provisionSkeleton", () => {
  it("provisions the thesis skeleton into an empty document, in order, as valid content", () => {
    const { content, added, adopted } = provisionSkeleton(emptyContentDoc(), thesis, ids());
    expect(added).toEqual(["abstract", "acknowledgements"]);
    expect(adopted).toEqual([]);
    expect(content.regions.prelims.role).toBe("front");
    expect(slots(content, "prelims")).toEqual([
      ["abstract", "Abstract"],
      ["acknowledgements", "Acknowledgements"],
    ]);
    // The heading palette entry starts a section with a paragraph.
    expect((content.regions.prelims.blocks[0] as { children: Block[] }).children.map((c) => c.type)).toEqual(["paragraph"]);
    expect(ContentDocSchema.safeParse(content).success).toBe(true);
    expect(skeletonProblems(content, thesis)).toEqual([]);
  });

  it("is idempotent and leaves the input alone", () => {
    const first = provisionSkeleton(emptyContentDoc(), thesis, ids()).content;
    const snapshot = JSON.stringify(first);
    const again = provisionSkeleton(first, thesis, ids());
    expect(again.added).toEqual([]);
    expect(again.content).toBe(first);
    expect(JSON.stringify(first)).toBe(snapshot);
  });

  it("adopts an existing section with the same kind and title instead of duplicating it", () => {
    const content = doc({ prelims: { blocks: [section("ack", "acknowledgements "), section("pref", "Preface")] } });
    const result = provisionSkeleton(content, thesis, ids());
    expect(result.adopted).toEqual(["acknowledgements"]);
    expect(result.added).toEqual(["abstract"]);
    // Abstract goes before the adopted Acknowledgements; the title is the template's.
    expect(slots(result.content, "prelims")).toEqual([
      ["abstract", "Abstract"],
      ["acknowledgements", "Acknowledgements"],
      [null, "Preface"],
    ]);
    expect(result.content.regions.prelims.blocks[1].id).toBe("blk_ack");
    expect(content.regions.prelims.blocks[0].attrs).not.toHaveProperty("slot");
  });

  it("keeps later slots after earlier ones that are already placed", () => {
    const content = doc({
      prelims: { blocks: [section("pref", "Preface"), section("abs", "Abstract", { slot: "abstract" }), section("x", "Other")] },
    });
    const result = provisionSkeleton(content, thesis, ids());
    expect(slots(result.content, "prelims")).toEqual([
      [null, "Preface"],
      ["abstract", "Abstract"],
      ["acknowledgements", "Acknowledgements"],
      [null, "Other"],
    ]);
  });

  it("doesn't re-add a slot that sits elsewhere in the document", () => {
    const content = doc({ main: { blocks: [section("abs", "Abstract", { slot: "abstract" })] } });
    const result = provisionSkeleton(content, thesis, ids());
    expect(result.added).toEqual(["acknowledgements"]);
  });

  it("does nothing for templates without a skeleton", () => {
    const content = emptyContentDoc();
    expect(provisionSkeleton(content, CORE_BASE, ids())).toEqual({ content, added: [], adopted: [] });
  });
});

describe("skeletonProblems", () => {
  const provisioned = provisionSkeleton(emptyContentDoc(), thesis, ids()).content;
  const edit = (fn: (blocks: Block[]) => Block[]): ContentDoc =>
    doc({ ...provisioned.regions, prelims: { ...provisioned.regions.prelims, blocks: fn(provisioned.regions.prelims.blocks) } });

  it("reports a deleted slot", () => {
    const problems = skeletonProblems(edit((b) => b.slice(1)), thesis);
    expect(problems).toEqual([{ slot: "abstract", problem: "missing", message: '"Abstract" is required by the template and can\'t be removed' }]);
  });

  it("reports a retitled or retyped slot", () => {
    const retitled = edit((b) => [{ ...b[0], attrs: { ...b[0].attrs, title: [{ text: "Summary" }] } } as Block, b[1]]);
    expect(skeletonProblems(retitled, thesis).map((p) => p.problem)).toEqual(["title"]);
    const retyped = edit((b) => [{ id: b[0].id, type: "paragraph", attrs: { slot: "abstract" }, text: [] } as Block, b[1]]);
    expect(skeletonProblems(retyped, thesis).map((p) => p.problem)).toEqual(["type", "title"]);
  });

  it("types a slotted section by where it sits: moved to the main matter, a heading is a Chapter", () => {
    const [abstract, acks] = provisioned.regions.prelims.blocks;
    const moved = doc({ ...provisioned.regions, prelims: { blocks: [acks] }, main: { blocks: [abstract] } });
    expect(skeletonProblems(moved, thesis).map((p) => [p.slot, p.problem])).toEqual([["abstract", "type"]]);
    const nested = edit(() => [{ ...acks, children: [abstract] } as Block]);
    expect(skeletonProblems(nested, thesis)).toEqual([]);
  });

  it("reports a duplicated slot, and ignores slots the template doesn't declare", () => {
    const dup = edit((b) => [...b, { ...b[0], id: "blk_copy" } as Block]);
    expect(skeletonProblems(dup, thesis).map((p) => p.problem)).toEqual(["duplicate"]);
    const foreign = edit((b) => [...b, section("y", "Y", { slot: "dedication" })]);
    expect(skeletonProblems(foreign, thesis)).toEqual([]);
  });

  it("allows moving a slot and editing its content", () => {
    const moved = edit((b) => [b[1], { ...b[0], children: [] } as Block]);
    expect(skeletonProblems(moved, thesis)).toEqual([]);
  });
});

describe("validateSkeleton", () => {
  const withSkeleton = (skeleton: TemplateSpec["skeleton"]): TemplateSpec => ({ ...thesis, skeleton });

  it("passes for the thesis template", () => {
    expect(validateSkeleton(thesis)).toEqual([]);
    expect(validateTemplateForPublish(thesis).errors).toEqual([]);
  });

  it("rejects bad slots, regions, palette entries and titles", () => {
    const errors = validateSkeleton(
      withSkeleton([
        { slot: "a", region: "prelims", palette: "heading" },
        { slot: "a", region: "nowhere", palette: "heading" },
        { slot: "b", region: "cover", palette: "heading" },
        { slot: "c", region: "prelims", palette: "missing" },
        { slot: "d", region: "prelims", palette: "paragraph", title: "Hi" },
        { slot: "e", region: "main", palette: "paragraph" },
      ])
    );
    expect(errors).toEqual([
      'skeleton[1] ("a"): slot names must be unique',
      'skeleton[1] ("a") is in undeclared region "nowhere"',
      'skeleton[2] ("b") is in "cover", which is a template region',
      'skeleton[3] ("c") names unknown palette entry "missing"',
      'skeleton[4] ("d") sets a title, but paragraph blocks have none',
      'skeleton[5] ("e"): "main" allows only section at its top level',
    ]);
  });

  it("accepts insertable base types when the template has no palette", () => {
    const spec: TemplateSpec = { ...CORE_BASE, authoring: undefined, skeleton: [{ slot: "intro", region: "body", palette: "section", title: "Introduction" }] };
    expect(validateSkeleton(spec)).toEqual([]);
    const { content } = provisionSkeleton(emptyContentDoc(), spec, ids());
    expect(slots(content, "body")).toEqual([["intro", "Introduction"]]);
  });
});
