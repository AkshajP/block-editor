// Zod schemas for TemplateSpec and all its sub-types.
//
// The schemas are defined alongside their corresponding TypeScript types in
// `types.ts` (so each type and its runtime validator stay in sync next to
// each other). This module re-exports them under a single, dedicated entry
// point so consumers can `import { TemplateSpecSchema, ... } from "./schemas"`
// without needing to know they live in `types.ts`.
export {
  PageSetupSchema,
  NumeralSchema,
  RegionSpecSchema,
  RegionRoleSchema,
  BlockPredicateSchema,
  CounterSpecSchema,
  LabelRunSchema,
  LabelSpecSchema,
  ComputedExprSchema,
  FieldSpecSchema,
  StyleSpecSchema,
  BlockRenderSpecSchema,
  RefFormatSpecSchema,
  GeneratedSpecSchema,
  TemplateSpecSchema,
} from "./types";
