import type { ResolveResult } from "@block-editor/resolver";
import { AssetContext, type AssetUrl } from "./AssetContext";
import { GeneratedContext } from "./GeneratedContext";
import { RegionView } from "./RegionView";

export function DocumentView({ doc, assetUrl }: { doc: ResolveResult; assetUrl?: AssetUrl }) {
  const view = (
    <GeneratedContext.Provider value={doc.generated}>
      <div data-document-view="true">
        {doc.regions.map((region, i) => (
          <RegionView key={region.id} region={region} first={i === 0} />
        ))}
      </div>
    </GeneratedContext.Provider>
  );
  return assetUrl ? <AssetContext.Provider value={assetUrl}>{view}</AssetContext.Provider> : view;
}
