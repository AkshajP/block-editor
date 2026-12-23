"use client";

import type { TemplateSpec } from "@block-editor/template";
import { createContext, useContext } from "react";

import type { AssetOwner } from "@/lib/assetClient";

import type { Issue } from "./model";
import type { FormLocation } from "./pick";

/** Where a jump asked the form editor to go; `nonce` makes repeats count. */
export type StudioFocus = FormLocation & { nonce: number };

export interface StudioNames {
  styles: string[];
  counters: string[];
  fields: string[];
  regions: string[];
  contentRegions: string[];
  palette: string[];
}

export interface StudioEnv {
  /** This version's own spec, what's saved. */
  own: TemplateSpec;
  /** The spec documents get: the parent's flattened spec with `own` over it. */
  flat: TemplateSpec;
  parentFlat: TemplateSpec | null;
  parentName?: string;
  readOnly: boolean;
  setOwn: (update: (own: TemplateSpec) => TemplateSpec) => void;
  issues: Issue[];
  names: StudioNames;
  focus: StudioFocus | null;
  /** Where image uploads go (null in the dev harness: kept in the page). */
  assetOwner: AssetOwner;
}

export const StudioContext = createContext<StudioEnv | null>(null);

export function useStudio(): StudioEnv {
  const env = useContext(StudioContext);
  if (!env) throw new Error("useStudio outside the template studio");
  return env;
}

export function namesOf(flat: TemplateSpec): StudioNames {
  return {
    styles: Object.keys(flat.styles ?? {}),
    counters: Object.keys(flat.counters ?? {}),
    fields: Object.keys(flat.fields ?? {}),
    regions: (flat.regions ?? []).map((r) => r.id),
    contentRegions: (flat.regions ?? []).filter((r) => r.kind === "content").map((r) => r.id),
    palette: Object.entries(flat.authoring?.palette ?? {})
      .filter(([, v]) => v)
      .map(([k]) => k),
  };
}
