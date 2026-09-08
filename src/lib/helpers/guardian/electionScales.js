/**
 * Australian election colour scales.
 *
 * These are presets, deliberately kept out of the generic scale constructor in
 * ./scales.js. They encode editorial convention — party colour families, the
 * safe/fairly-safe/safe/very-safe margin bands — which does not belong in a
 * reusable colour-scale layer.
 *
 * Unlike a normal scale, these take two arguments: a value and the category it
 * belongs to. `resolveElectionScale` reports that through `arity` and names the
 * feature properties it needs, so callers do not have to hardcode the
 * knowledge that "election" means "read Margin and Notional incumbent".
 */

import { createColourScale } from '@andyball/breaks';
import { NO_DATA_COLOUR } from './scales.js';

/** Two-party-preferred margin bands: safe, fairly safe, safe, very safe. */
export const MARGIN_BANDS = [6, 12, 18, 24];

/**
 * Party-family ramps, from ColorBrewer.
 *
 * Kept as hex to match ./colours.js rather than the rgb() strings the previous
 * implementation used, so the two colour systems in this project are at least
 * written the same way.
 */
export const PARTY_RAMPS = {
  coalition: ['#bdd7e7', '#6baed6', '#3182bd', '#08519c'],
  labor: ['#fcae91', '#fb6a4a', '#de2d26', '#a50f15'],
  other: ['#cbc9e2', '#9e9ac8', '#756bb1', '#54278f']
};

/**
 * Which ramp a party code uses. Matched case-insensitively.
 * @type {Record<string, keyof typeof PARTY_RAMPS>}
 */
const PARTY_FAMILY = {
  lib: 'coalition',
  lnp: 'coalition',
  nat: 'coalition',
  np: 'coalition',
  coal: 'coalition',
  alp: 'labor'
};

/**
 * The ramp for a party code; independents and minors fall back to `other`.
 * @param {unknown} party
 * @returns {keyof typeof PARTY_RAMPS}
 */
export function partyFamily(party) {
  if (typeof party !== 'string') return 'other';
  return PARTY_FAMILY[party.trim().toLowerCase()] ?? 'other';
}

/**
 * A margin scale: how safe a seat is, coloured by who holds it.
 *
 * @returns {(margin: number | string | null | undefined, party: unknown) => string}
 */
export function createMarginScale() {
  const scales = Object.fromEntries(
    Object.entries(PARTY_RAMPS).map(([family, colours]) => [
      family,
      createColourScale({
        type: 'threshold',
        domain: MARGIN_BANDS,
        colours,
        unknown: NO_DATA_COLOUR
      })
    ])
  );

  return (margin, party) => scales[partyFamily(party)](margin);
}

/**
 * A swing scale: diverging around zero, red for a swing one way and blue the
 * other.
 *
 * @param {number} [range] the swing, in points, at which the ramp saturates
 */
export function createSwingScale(range = 10) {
  // Built as one diverging scale rather than the previous pair of one-sided
  // linear scales, so the midpoint is explicit and the two arms cannot drift.
  const scale = createColourScale({
    type: 'diverging',
    domain: [-range, 0, range],
    colours: [PARTY_RAMPS.labor[3], '#f7f7f7', PARTY_RAMPS.coalition[3]],
    unknown: NO_DATA_COLOUR
  });

  return (/** @type {number | string | null | undefined} */ swing) => scale(swing);
}

/**
 * Resolve an election preset into the same shape ./scales.js returns, so the
 * map and legend can consume it without special-casing.
 *
 * @param {unknown} preset  'election' or 'swing'
 * @returns {object|null}  null when the preset is not an election one
 */
export function resolveElectionScale(preset) {
  const name = String(preset ?? '').trim().toLowerCase();

  if (name === 'election') {
    const scale = createMarginScale();
    return {
      type: 'election',
      scale,
      // Two arguments, not one. Stated rather than assumed by the caller.
      arity: 2,
      valueProperty: 'Margin',
      categoryProperty: 'Notional incumbent',
      breaks: MARGIN_BANDS,
      categories: null,
      // The legend shows one family; which one is an editorial choice the
      // caller can override by reading PARTY_RAMPS directly.
      colours: PARTY_RAMPS.coalition,
      labels: MARGIN_BANDS.map((b) => `${b}%`),
      warnings: [],
      source: 'preset',
      recommendation: null
    };
  }

  if (name === 'swing') {
    const scale = createSwingScale();
    return {
      type: 'swing',
      scale,
      // The previous version accepted a second `prediction` argument and never
      // used it. One argument is the truth.
      arity: 1,
      valueProperty: '2PPSwing',
      categoryProperty: null,
      breaks: [-10, -5, 0, 5, 10],
      categories: null,
      colours: [
        PARTY_RAMPS.labor[3],
        PARTY_RAMPS.labor[1],
        '#f7f7f7',
        PARTY_RAMPS.coalition[1],
        PARTY_RAMPS.coalition[3]
      ],
      labels: ['-10', '-5', '0', '+5', '+10'],
      warnings: [],
      source: 'preset',
      recommendation: null
    };
  }

  return null;
}

/**
 * True when a scale type names an election preset rather than a generic scale.
 * @param {unknown} scaleType
 */
export function isElectionPreset(scaleType) {
  const name = String(scaleType ?? '').trim().toLowerCase();
  return name === 'election' || name === 'swing';
}
