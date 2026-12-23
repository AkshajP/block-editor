import { z } from "zod";

export const BlockIdSchema = z
  .string()
  .refine((v): v is `blk_${string}` => v.startsWith("blk_"), {
    message: "BlockId must start with 'blk_'",
  });

const AssetIdSchema = z
  .string()
  .refine((v): v is `ast_${string}` => v.startsWith("ast_"), {
    message: "assetId must start with 'ast_'",
  });

const GeneratedIdSchema = z
  .string()
  .refine((v): v is `gen_${string}` => v.startsWith("gen_"), {
    message: "generatedId must start with 'gen_'",
  });

/** A locked-skeleton slot name (`TemplateSpec.skeleton[].slot`). */
export const SlotSchema = z.string().regex(/^[a-z][A-Za-z0-9_-]*$/, "slot names are lowercase-first identifiers");

export const MarkSchema: z.ZodType = z.discriminatedUnion("t", [
  z.object({ t: z.literal("bold") }),
  z.object({ t: z.literal("italic") }),
  z.object({ t: z.literal("underline") }),
  z.object({ t: z.literal("strike") }),
  z.object({ t: z.literal("code") }),
  z.object({ t: z.literal("sup") }),
  z.object({ t: z.literal("sub") }),
  z.object({ t: z.literal("link"), href: z.string() }),
  z.object({ t: z.literal("lang"), tag: z.string() }),
]);

// Inline is recursive (FootnoteAtom.content: Inline[]), so lazy() is required.
// TextRun has no `type` discriminant, so this can't be a discriminatedUnion —
// aliased to InlineUnionSchema (defined below) which uses a plain union.
export const InlineSchema: z.ZodType = z.lazy(() => InlineUnionSchema);

// TextRun has no `type` discriminant field in the data model; we fold it into
// the discriminated union below by giving it a synthetic literal via .and()
// is not supported with discriminatedUnion, so we instead treat the union as
// "has type field" vs TextRun specially. See InlineUnionSchema below.
const TextRunSchema = z.object({
  text: z.string(),
  marks: z.array(MarkSchema).optional(),
});

const RefAtomSchema = z.object({
  type: z.literal("ref"),
  target: z.string(),
  display: z.enum(["full", "numberOnly", "page"]),
});

const FootnoteAtomSchema: z.ZodType = z.object({
  type: z.literal("footnote"),
  content: z.lazy(() => z.array(InlineUnionSchema)),
});

const BreakAtomSchema = z.object({
  type: z.literal("break"),
});

const AbbrAtomSchema = z.object({
  type: z.literal("abbr"),
  short: z.string().min(1),
  expansion: z.string().min(1).optional(),
});

// TextRun doesn't have a `type` field, so we can't put it in a plain
// discriminatedUnion with the others. Use a union with a preprocessing check.
export const InlineUnionSchema: z.ZodType = z.lazy(() =>
  z.union([RefAtomSchema, FootnoteAtomSchema, BreakAtomSchema, AbbrAtomSchema, TextRunSchema])
);

const InlineArraySchema = z.array(InlineUnionSchema);

export const SectionBlockSchema: z.ZodType = z.lazy(() =>
  z.object({
    id: BlockIdSchema,
    type: z.literal("section"),
    attrs: z.object({
      title: InlineArraySchema,
      numbered: z.boolean(),
      tocDepthOverride: z.number().optional(),
      slot: SlotSchema.optional(),
      labelKey: z.string().optional(),
    }),
    children: z.array(BlockSchema),
  })
);

export const ParagraphBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("paragraph"),
  attrs: z.object({
    role: z.enum(["body", "abstract", "epigraph", "note"]).optional(),
    variant: z.string().min(1).optional(),
    slot: SlotSchema.optional(),
  }),
  text: InlineArraySchema,
});

export const ListBlockSchema: z.ZodType = z.lazy(() =>
  z.object({
    id: BlockIdSchema,
    type: z.literal("list"),
    attrs: z.object({ ordered: z.boolean(), variant: z.string().min(1).optional(), slot: SlotSchema.optional() }),
    children: z.array(BlockSchema),
  })
);

export const ListItemBlockSchema: z.ZodType = z.lazy(() =>
  z.object({
    id: BlockIdSchema,
    type: z.literal("listItem"),
    attrs: z.object({}),
    children: z.array(BlockSchema),
  })
);

export const FigureBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("figure"),
  attrs: z.object({
    assetId: AssetIdSchema,
    title: InlineArraySchema,
    alt: z.string(),
    numbered: z.boolean(),
    labelKey: z.string().optional(),
    variant: z.string().min(1).optional(),
    slot: SlotSchema.optional(),
  }),
});

export const TableBlockSchema: z.ZodType = z.lazy(() =>
  z.object({
    id: BlockIdSchema,
    type: z.literal("table"),
    attrs: z.object({
      title: InlineArraySchema,
      numbered: z.boolean(),
      labelKey: z.string().optional(),
      header: z.enum(["none", "firstRow", "firstColumn", "both"]),
      columns: z.number(),
      cols: z.array(z.object({ width: z.number().positive().finite().optional(), numeric: z.boolean().optional() })).optional(),
      variant: z.string().min(1).optional(),
      slot: SlotSchema.optional(),
    }),
    children: z.array(BlockSchema),
  })
);

export const TableRowBlockSchema: z.ZodType = z.lazy(() =>
  z.object({
    id: BlockIdSchema,
    type: z.literal("tableRow"),
    attrs: z.object({}),
    children: z.array(BlockSchema),
  })
);

export const TableCellBlockSchema: z.ZodType = z.lazy(() =>
  z.object({
    id: BlockIdSchema,
    type: z.literal("tableCell"),
    attrs: z.object({}),
    children: z.array(BlockSchema),
  })
);

export const EquationBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("equation"),
  attrs: z.object({
    latex: z.string(),
    numbered: z.boolean(),
    labelKey: z.string().optional(),
    variant: z.string().min(1).optional(),
    slot: SlotSchema.optional(),
  }),
});

export const QuoteBlockSchema: z.ZodType = z.lazy(() =>
  z.object({
    id: BlockIdSchema,
    type: z.literal("quote"),
    attrs: z.object({ attribution: z.string().optional(), variant: z.string().min(1).optional(), slot: SlotSchema.optional() }),
    children: z.array(BlockSchema),
  })
);

export const CodeBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("code"),
  attrs: z.object({
    language: z.string().optional(),
    code: z.string(),
    variant: z.string().min(1).optional(),
    slot: SlotSchema.optional(),
  }),
});

export const FieldBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("field"),
  attrs: z.object({ fieldKey: z.string(), slot: SlotSchema.optional() }),
});

export const GeneratedBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("generated"),
  attrs: z.object({ generatedId: GeneratedIdSchema }),
});

// Several block schemas (section/list/listItem/table/tableRow/tableCell/quote)
// are themselves z.lazy()-wrapped since they recurse into BlockSchema, so they
// have no statically-readable `.shape` — z.discriminatedUnion requires that on
// every option and throws at parse time otherwise. Plain z.union works fine
// since it just tries each option in order.
export const BlockSchema: z.ZodType = z.lazy(() =>
  z.union([
    SectionBlockSchema,
    ParagraphBlockSchema,
    ListBlockSchema,
    ListItemBlockSchema,
    FigureBlockSchema,
    TableBlockSchema,
    TableRowBlockSchema,
    TableCellBlockSchema,
    EquationBlockSchema,
    QuoteBlockSchema,
    CodeBlockSchema,
    FieldBlockSchema,
    GeneratedBlockSchema,
  ])
);

export const RegionIdSchema = z
  .string()
  .regex(/^[a-z][A-Za-z0-9_-]*$/, "region ids are lowercase-first identifiers");

export const RegionContentSchema = z.object({
  blocks: z.array(BlockSchema),
  pageStart: z.string().trim().min(1).optional(),
  role: z.enum(["front", "body", "back"]).optional(),
});

export const ContentDocSchema = z.object({
  schemaVersion: z.literal(1),
  regions: z.record(RegionIdSchema, RegionContentSchema),
});
