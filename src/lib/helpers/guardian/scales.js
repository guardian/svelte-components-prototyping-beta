/**
 * Colour scales for choropleth maps.
 *
 * Built on @andyball/breaks. This module has one job: turn a mapping row from
 * the config sheet (plus the data it describes) into a single resolved object
 * that both the map and the legend consume. Deriving it once is the point —
 * the previous version had MapContainer and KeyLegend each parse the same
 * strings with different logic, so the two could silently disagree.
 *
 * It does not compute statistics itself and it contains no project-specific
 * business logic. Election scales live in ./electionScales.js.
 */

import {
  createColourScale,
  normaliseScaleType,
  recommend,
  getPalette
} from '@andyball/breaks';

/** Colour for features with no data, or a value the scale cannot place. */
export const NO_DATA_COLOUR = '#eee';

/** Scale types that classify numbers into bands using n-1 thresholds. */
const THRESHOLD_LIKE = new Set(['threshold', 'quantile', 'quantize']);

// ── Parsing ──────────────────────────────────────────────────────────────

/**
 * Split a comma-separated config cell into trimmed, non-empty entries.
 * @param {unknown} raw
 * @returns {string[]}
 */
export function parseList(raw) {
  if (typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Coerce config break values to numbers.
 *
 * Always explicit. The previous implementation passed raw strings to d3.min
 * and d3.max, which compare lexicographically — so the maximum of
 * ["-500","0","100","250","500","750","1000","5000","1000","15000"] came back
 * as "750". Every numeric path here goes through Number().
 *
 * @param {unknown} raw
 * @returns {{ numbers: number[], invalid: string[] }}
 */
export function parseBreakValues(raw) {
  const entries = parseList(raw);
  /** @type {number[]} */
  const numbers = [];
  /** @type {string[]} */
  const invalid = [];

  for (const entry of entries) {
    const n = Number(entry.replace(/[$£€,\s]/g, ''));
    if (Number.isFinite(n)) numbers.push(n);
    else invalid.push(entry);
  }

  return { numbers, invalid };
}

/**
 * Format a break value for a legend tick.
 * @param {number} value
 * @returns {string}
 */
export function formatBreak(value) {
  if (!Number.isFinite(value)) return String(value);
  if (Number.isInteger(value)) return value.toLocaleString('en-GB');
  const abs = Math.abs(value);
  const decimals = abs >= 100 ? 0 : abs >= 1 ? 1 : 2;
  return value.toLocaleString('en-GB', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals
  });
}

// ── Validation ───────────────────────────────────────────────────────────

/**
 * Check author-supplied breaks and reconcile them with the colour count.
 *
 * n colours describe n classes, which need exactly n-1 thresholds. Anything
 * else is a config error worth surfacing rather than silently absorbing.
 *
 * @param {number[]} numbers
 * @param {string[]} colours
 * @param {{ invalid?: string[] }} [options]
 * @returns {{ breaks: number[], colours: string[], warnings: {code:string,message:string}[] }}
 */
export function validateBreaks(numbers, colours, { invalid = [] } = {}) {
  /** @type {{code:string,message:string}[]} */
  const warnings = [];

  if (invalid.length > 0) {
    warnings.push({
      code: 'invalid-break',
      message: `Ignored ${invalid.length} break value(s) that are not numbers: ${invalid.join(', ')}.`
    });
  }

  // Duplicates create a class no feature can fall into.
  const unique = [...new Set(numbers)];
  if (unique.length !== numbers.length) {
    const dupes = numbers.filter((v, i) => numbers.indexOf(v) !== i);
    warnings.push({
      code: 'duplicate-break',
      message: `Duplicate break value(s) removed: ${[...new Set(dupes)].join(', ')}. Each break must be distinct.`
    });
  }

  // Thresholds must ascend or d3.scaleThreshold classifies unpredictably.
  const ascending = [...unique].sort((a, b) => a - b);
  const wasOutOfOrder = unique.some((v, i) => v !== ascending[i]);
  if (wasOutOfOrder) {
    warnings.push({
      code: 'unsorted-breaks',
      message: `Break values were out of order (${unique.join(', ')}) and have been sorted. Check for a typo.`
    });
  }

  // Reconcile against the palette.
  const wanted = Math.max(0, colours.length - 1);
  let breaks = ascending;
  let usedColours = colours;

  if (ascending.length > wanted) {
    breaks = ascending.slice(0, wanted);
    warnings.push({
      code: 'too-many-breaks',
      message:
        `${ascending.length} breaks were given for ${colours.length} colours, which need ${wanted}. ` +
        `Using the first ${wanted}: ${breaks.map(formatBreak).join(', ')}.`
    });
  } else if (ascending.length < wanted) {
    usedColours = colours.slice(0, ascending.length + 1);
    warnings.push({
      code: 'too-few-breaks',
      message:
        `${ascending.length} breaks were given for ${colours.length} colours, which need ${wanted}. ` +
        `Using the first ${usedColours.length} colours.`
    });
  }

  return { breaks, colours: usedColours, warnings };
}

// ── Resolution ───────────────────────────────────────────────────────────

/**
 * A problem found while resolving a scale.
 * @typedef {{ code: string, message: string }} ScaleWarning
 */

/**
 * Everything the map and the legend need, resolved once.
 *
 * @typedef  {object}            ResolvedScale
 * @property {string}            type         normalised scale type, or 'none'
 * @property {(value: any, category?: any) => string} scale
 * @property {number[]}          breaks       n-1 thresholds; empty for categories
 * @property {string[]|null}     categories   category values, for ordinal scales
 * @property {string[]}          colours      one colour per class
 * @property {string[]}          labels       legend text, already formatted
 * @property {ScaleWarning[]}    warnings
 * @property {string}            source       config | recommended | none | preset
 * @property {any}               recommendation  the breaks Recommendation, if suggested
 */

/**
 * Turn a mapping row into everything the map and legend need.
 *
 * @param {object}          [options]
 * @param {string}          [options.scaleType]  the sheet's `scale` cell
 * @param {string}          [options.values]     the sheet's `values` cell
 * @param {string}          [options.colours]    the sheet's `colours` cell
 * @param {any[]|null}      [options.data]       data rows, for auto-recommendation
 * @param {string|null}     [options.column]     the column being mapped
 *
 * @returns {ResolvedScale}
 */
export function resolveColourScale({
  scaleType = '',
  values = '',
  colours = '',
  data = null,
  column = null
} = {}) {
  const type = normaliseScaleType(scaleType || 'threshold');
  const colourList = parseList(colours);
  const valueList = parseList(values);

  // Nothing authored: recommend from the data. This is what makes the
  // component a template — name a column in the sheet and leave the rest blank.
  if (valueList.length === 0 || colourList.length === 0) {
    return recommendFromData({ data, column, scaleType, requestedType: type });
  }

  if (type === 'ordinal') {
    return resolveOrdinal(valueList, colourList);
  }

  if (THRESHOLD_LIKE.has(type)) {
    return resolveThreshold(type, colourList, values, data, column);
  }

  return resolveContinuous(type, colourList, values);
}

/** @param {string[]} categories @param {string[]} colours @returns {ResolvedScale} */
function resolveOrdinal(categories, colours) {
  /** @type {{code:string,message:string}[]} */
  const warnings = [];
  let usedColours = colours;

  if (colours.length < categories.length) {
    warnings.push({
      code: 'too-few-colours',
      message:
        `${categories.length} categories were given but only ${colours.length} colours, ` +
        `so ${categories.length - colours.length} category/categories will reuse a colour. ` +
        `Add ${categories.length - colours.length} more colour(s) to tell them apart.`
    });
    // d3.scaleOrdinal recycles its range, which silently gives two categories
    // the same colour. Being explicit about it is better than pretending.
    usedColours = categories.map((_, i) => colours[i % colours.length]);
  }

  const scale = createColourScale({
    type: 'ordinal',
    domain: categories,
    colours: usedColours,
    unknown: NO_DATA_COLOUR
  });

  return {
    type: 'ordinal',
    scale,
    breaks: [],
    categories,
    colours: usedColours.slice(0, categories.length),
    labels: categories,
    warnings,
    source: 'config',
    recommendation: null
  };
}

/** @param {string} type @param {string[]} colours @param {string} rawValues @param {any[]|null} data @param {string|null} column @returns {ResolvedScale} */
function resolveThreshold(type, colours, rawValues, data, column) {
  const { numbers, invalid } = parseBreakValues(rawValues);
  const validated = validateBreaks(numbers, colours, { invalid });
  const warnings = [...validated.warnings];

  if (validated.breaks.length === 0) {
    return emptyScale(warnings, 'No usable break values were found.');
  }

  // A quantile scale must see the real distribution, not the break list.
  // d3 computes its own boundaries from whatever domain it is handed, so
  // passing the legend stops would silently produce a different scale from
  // the one the legend describes.
  if (type === 'quantile') {
    const observed = numericColumn(data, column);
    if (observed.length > 0) {
      const scale = createColourScale({
        type: 'quantile',
        domain: observed,
        colours: validated.colours,
        unknown: NO_DATA_COLOUR
      });
      // The legend must show the quantile boundaries d3 actually chose, not
      // the author's values, or the two will disagree.
      // `d3` is the escape hatch breaks exposes; only a quantile scale has
      // .quantiles(), so it is typed loosely and narrowed here.
      const d3Scale = /** @type {{ quantiles?: () => number[] }} */ (scale.d3);
      const actual = d3Scale?.quantiles?.() ?? validated.breaks;
      return {
        type: 'quantile',
        scale,
        breaks: actual,
        categories: null,
        colours: validated.colours,
        labels: actual.map(formatBreak),
        warnings,
        source: 'config',
        recommendation: null
      };
    }
    warnings.push({
      code: 'quantile-without-data',
      message:
        'A quantile scale needs the full distribution but no data was available; ' +
        'the supplied values have been used as fixed thresholds instead.'
    });
  }

  const scale = createColourScale({
    type: 'threshold',
    domain: validated.breaks,
    colours: validated.colours,
    unknown: NO_DATA_COLOUR
  });

  return {
    type: 'threshold',
    scale,
    breaks: validated.breaks,
    categories: null,
    colours: validated.colours,
    labels: validated.breaks.map(formatBreak),
    warnings,
    source: 'config',
    recommendation: null
  };
}

/** @param {string} type @param {string[]} colours @param {string} rawValues @returns {ResolvedScale} */
function resolveContinuous(type, colours, rawValues) {
  const { numbers, invalid } = parseBreakValues(rawValues);
  /** @type {{code:string,message:string}[]} */
  const warnings = [];

  if (invalid.length > 0) {
    warnings.push({
      code: 'invalid-break',
      message: `Ignored ${invalid.length} non-numeric value(s): ${invalid.join(', ')}.`
    });
  }

  if (numbers.length < 2) {
    return emptyScale(warnings, 'A continuous scale needs at least two numeric values.');
  }

  const sorted = [...numbers].sort((a, b) => a - b);
  const scale = createColourScale({
    type: type === 'diverging' ? 'diverging' : 'linear',
    domain: sorted,
    colours,
    unknown: NO_DATA_COLOUR
  });

  return {
    type,
    scale,
    breaks: sorted,
    categories: null,
    colours,
    labels: sorted.map(formatBreak),
    warnings,
    source: 'config',
    recommendation: null
  };
}

/**
 * Recommend a scale from the data when the sheet does not specify one.
 *
 * The statistics come from the actual values, not from the legend stops — the
 * distinction the previous implementation got wrong.
 */
/** @param {{ data: any[]|null, column: string|null, scaleType: string, requestedType: string }} options @returns {ResolvedScale} */
function recommendFromData({ data, column, scaleType, requestedType }) {
  const observed = rawColumn(data, column);

  if (observed.length === 0) {
    return emptyScale(
      [
        {
          code: 'no-values',
          message: column
            ? `No breaks or colours were set for "${column}" and no data was available to suggest any.`
            : 'No breaks or colours were set and no column was selected.'
        }
      ],
      null
    );
  }

  let recommendation;
  try {
    recommendation = recommend(observed, {
      purpose: 'choropleth',
      // Only force the type when the sheet actually asked for one.
      type: scaleType && requestedType === 'ordinal' ? 'categorical' : undefined
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return emptyScale(
      [{ code: 'recommend-failed', message: `Could not suggest a scale: ${reason}` }],
      null
    );
  }

  /** @type {ScaleWarning[]} */
  const warnings = recommendation.warnings.map((w) => ({
    code: String(w.code),
    message: w.message
  }));
  warnings.unshift({
    code: 'auto-scale',
    message:
      `No breaks were set for "${column}", so they were suggested from the data: ` +
      `${recommendation.classification}, ${recommendation.classes} classes, ` +
      `${recommendation.palette.name} (${recommendation.palette.direction}).`
  });

  if (recommendation.categories) {
    const scale = createColourScale({
      type: 'ordinal',
      domain: recommendation.categories,
      colours: recommendation.palette.colours,
      unknown: NO_DATA_COLOUR
    });
    return {
      type: 'ordinal',
      scale,
      breaks: [],
      categories: recommendation.categories,
      colours: recommendation.palette.colours.slice(0, recommendation.categories.length),
      labels: recommendation.categories,
      warnings,
      source: 'recommended',
      recommendation
    };
  }

  const scale = createColourScale({
    type: 'threshold',
    domain: recommendation.breaks,
    colours: recommendation.palette.colours,
    unknown: NO_DATA_COLOUR
  });

  return {
    type: 'threshold',
    scale,
    breaks: recommendation.breaks,
    categories: null,
    colours: recommendation.palette.colours,
    labels: recommendation.breaks.map(formatBreak),
    warnings,
    source: 'recommended',
    recommendation
  };
}

// ── Helpers ──────────────────────────────────────────────────────────────

/**
 * Every non-empty value of `column` across the data rows, uncoerced.
 * @param {any[]|null} data
 * @param {string|null} column
 * @returns {unknown[]}
 */
export function rawColumn(data, column) {
  if (!Array.isArray(data) || !column) return [];
  /** @type {unknown[]} */
  const out = [];
  for (const row of data) {
    if (!row) continue;
    const v = row[column];
    if (v === null || v === undefined || v === '') continue;
    out.push(v);
  }
  return out;
}

/**
 * Every finite numeric value of `column`.
 * @param {any[]|null} data
 * @param {string|null} column
 * @returns {number[]}
 */
export function numericColumn(data, column) {
  return rawColumn(data, column)
    .map((v) => (typeof v === 'number' ? v : Number(String(v).replace(/[$£€,\s]/g, ''))))
    .filter((v) => Number.isFinite(v));
}

/** A scale that paints everything as no-data, so the map still renders. */
/** @param {ScaleWarning[]} warnings @param {string|null} extraMessage @returns {ResolvedScale} */
function emptyScale(warnings, extraMessage) {
  const all = [...warnings];
  if (extraMessage) all.push({ code: 'no-scale', message: extraMessage });
  return {
    type: 'none',
    scale: () => NO_DATA_COLOUR,
    breaks: [],
    categories: null,
    colours: [],
    labels: [],
    warnings: all,
    source: 'none',
    recommendation: null
  };
}

/**
 * Suggest a full mapping row for a column, for the auto-generated config.
 *
 * Returns the `values` and `colours` strings in the sheet's own format, so a
 * suggestion can be written back into the config and edited by hand.
 *
 * @param {any[]|null} data
 * @param {string|null} column
 * @param {object} [options] passed through to recommend()
 */
export function suggestMapping(data, column, options = {}) {
  const observed = rawColumn(data, column);
  if (observed.length === 0) return null;

  let recommendation;
  try {
    recommendation = recommend(observed, { purpose: 'choropleth', ...options });
  } catch {
    return null;
  }

  const categories = recommendation.categories ?? null;

  return {
    values: categories ? categories.join(',') : recommendation.breaks.join(', '),
    colours: recommendation.palette.colours
      .slice(0, categories ? categories.length : undefined)
      .join(','),
    scale: categories ? 'ordinal' : 'threshold',
    recommendation
  };
}

export { getPalette };
