/**
 * The resolved colour scale for the current mapping selection.
 *
 * Derived once here and read by both the map and the legend. Previously each
 * of them parsed `mapping.values` and `mapping.colours` itself, with different
 * logic — the map took `values.slice(0, colours.length - 1)` while the legend
 * built its ticks from the same slice independently — so the colours on the
 * map and the numbers under the legend could describe different classifications
 * without anything reporting a problem.
 *
 * Everything downstream reads `colourScale.current`.
 */

import { database } from './choro.svelte.js';
import { resolveColourScale } from '$lib/helpers/guardian/scales.js';
import { isElectionPreset, resolveElectionScale } from '$lib/helpers/guardian/electionScales.js';

const resolved = $derived.by(() => {
  const mapping = database.mapping?.[database.currentIndex] ?? {};
  const scaleType = mapping.scale ?? '';

  // Election presets carry their own colours and their own call signature.
  if (isElectionPreset(scaleType)) {
    return resolveElectionScale(scaleType);
  }

  return {
    ...resolveColourScale({
      scaleType,
      values: mapping.values ?? '',
      colours: mapping.colours ?? '',
      data: database.data ?? null,
      column: database.currentKey || mapping.data || null
    }),
    arity: 1,
    valueProperty: database.currentKey || mapping.data || null,
    categoryProperty: null
  };
});

export const colourScale = {
  get current() {
    return resolved;
  }
};

/**
 * Paint a feature.
 *
 * The arity branch lives here rather than in the map component: which
 * properties a scale reads is a property of the scale, not something every
 * caller should have to know.
 */
export function colourFor(feature) {
  const spec = colourScale.current;
  if (!spec || !feature?.properties) return '#eee';

  const value = feature.properties[spec.valueProperty];
  if (value === null || value === undefined || value === '') return '#eee';

  if (spec.arity === 2) {
    return spec.scale(value, feature.properties[spec.categoryProperty]);
  }

  return spec.scale(value);
}
