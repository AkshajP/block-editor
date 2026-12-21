import type { ResolveResult } from "@block-editor/resolver";
import { GeneratedContext } from "./GeneratedContext";
import { RegionView } from "./RegionView";

export function DocumentView({ doc }: { doc: ResolveResult }) {
  return (
    <GeneratedContext.Provider value={doc.generated}>
      <div data-document-view="true">
        {doc.regions.map((region, i) => (
          <RegionView key={region.id} region={region} first={i === 0} />
        ))}
      </div>
    </GeneratedContext.Provider>
  );
}
