import { z } from "zod";
import { RegionRoleSchema } from "@block-editor/doc-model";
import type { WalkedBlock } from "../defineMacro";

/** Options every block-collecting macro shares: which part of the document
 * to look in. `regions` (template region ids) wins over `roles`. */
export const scopeOptions = (defaultRoles?: z.infer<typeof RegionRoleSchema>[]) => ({
  regions: z.array(z.string()).nonempty().optional(),
  roles: defaultRoles
    ? z.array(RegionRoleSchema).nonempty().default(defaultRoles as [z.infer<typeof RegionRoleSchema>, ...z.infer<typeof RegionRoleSchema>[]])
    : z.array(RegionRoleSchema).nonempty().optional(),
});

export function inScope(walked: WalkedBlock, options: { regions?: string[]; roles?: string[] }): boolean {
  if (options.regions) return options.regions.includes(walked.region);
  if (options.roles) return walked.role !== undefined && options.roles.includes(walked.role);
  return true;
}
