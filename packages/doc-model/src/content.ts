import type { ContentDoc } from "./types";

export function emptyContentDoc(): ContentDoc {
  return { schemaVersion: 1, regions: {} };
}
