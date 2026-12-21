import { createContext, useContext } from "react";
import type { ResolvedGenerated } from "@block-editor/resolver";

export const GeneratedContext = createContext<ResolvedGenerated[]>([]);

export function useGenerated(): ResolvedGenerated[] {
  return useContext(GeneratedContext);
}

export function findGenerated(
  generated: ResolvedGenerated[],
  generatedId: unknown
): ResolvedGenerated | undefined {
  return generated.find((g) => g.id === generatedId);
}
