"use client";

import type { Diagnostic, ResolveResult } from "@block-editor/resolver";
import type { TemplateSpec } from "@block-editor/template";
import { createContext, useContext } from "react";

/** What decorators and the toolbar need from the document around them. */
export interface EditorEnv {
  spec: TemplateSpec;
  /** Diagnostics by block id, from the latest resolve. */
  diagnostics: Map<string, Diagnostic[]>;
  /** The latest resolve, for resolved labels and field values. */
  result: ResolveResult | null;
  /** Label keys defined in the document → how a reference to each reads
   * ("Figure 2", "Section 1.2"), for the ref picker and ref chips. */
  labels: Map<string, string>;
  readOnly: boolean;
}

export const EditorEnvContext = createContext<EditorEnv | null>(null);

export function useEditorEnv(): EditorEnv {
  const env = useContext(EditorEnvContext);
  if (!env) throw new Error("EditorEnvContext missing");
  return env;
}

export function useBlockDiagnostics(id: string | undefined): Diagnostic[] {
  const env = useContext(EditorEnvContext);
  return (id && env?.diagnostics.get(id)) || [];
}
