/**
 * The files an asset was made FROM (wave 8 engines, verify C1; a floor: "licences told as they are"). One helper, read by every rule
 * that must follow a file's origins: library credits, the non-commercial mark and the archive rule (libraryCredits.ts libraryOrigins),
 * and the untimed walk of timing relations (lineage.ts timingRelations), so an edit by a recording's times names a copy made from it
 * instead of skipping it silently.
 *
 * madeFrom = provenance.derived.sourceAssetIds ∪ provenance.engine.inputs[*].assetId ∪ provenance.made.assetIds, in that order,
 * without repeats. A generated voice's reference recording is NOT here: libraryOrigins visits it itself (its duties follow), and it
 * is not a timed source of the speech. Ids that are no longer in the project are kept (callers skip what they cannot find).
 */
import type { Asset } from './schema.ts';

export function madeFromAssetIds(asset: Pick<Asset, 'provenance'>): string[] {
  const out: string[] = [];
  const add = (id: string) => { if (!out.includes(id)) out.push(id); };
  for (const id of asset.provenance.derived?.sourceAssetIds ?? []) add(id);
  const eng = asset.provenance.engine;
  if (eng) for (const i of Object.values(eng.inputs)) if ('assetId' in i) add(i.assetId);
  for (const id of asset.provenance.made?.assetIds ?? []) add(id);
  return out;
}
