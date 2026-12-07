// Price display and can-mix arithmetic for tinted paint. Pure functions,
// no DOM, Node-testable.
//
// Every price here is a RANGE (price_min – price_max): the final price of a
// tinted can depends on the colour, so nothing may ever present an exact
// total — no averaging, no single-number estimates.

import { STRINGS } from "./strings.js";

/** Two decimals, RM prefix, e.g. 44.48 → "44.48". */
function formatAmount(value) {
  return value.toFixed(2);
}

/**
 * One size's price display per the shop's display rules:
 * - min ≠ max → "RM 44.48 – RM 50.55"
 * - min = max → "From RM 118.42"
 * Returns null for unusable sizes.
 */
export function formatPriceRange(size) {
  if (!size || !Number.isFinite(size.price_min) || !Number.isFinite(size.price_max)) {
    return null;
  }
  if (size.price_min === size.price_max) {
    return STRINGS.price.from(formatAmount(size.price_min));
  }
  return STRINGS.price.range(formatAmount(size.price_min), formatAmount(size.price_max));
}

/** "1L / 5L / 15L" style size label. */
export function formatSizeL(sizeL) {
  return `${sizeL}L`;
}

/**
 * The lowest price_min across a product's sizes (the catalogue card's
 * "From RM X" starting price). null for enquiry products.
 */
export function startingPrice(product) {
  if (!product || product.price_status !== "range" || !Array.isArray(product.sizes) || product.sizes.length === 0) {
    return null;
  }
  return Math.min(...product.sizes.map((s) => s.price_min));
}

function gcd(a, b) {
  while (b) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
}

/**
 * Cheapest combination of can sizes covering `litres`. Never under-supplies.
 * "Cheapest" = lowest sum of price_min; on a tie, fewer tins, then less
 * leftover. Priced as a range (sums of price_min and price_max).
 *
 * Exact DP over "remaining need" (integer millilitres, integer sen): edges
 * always go from a smaller remaining need to a larger one, so one ascending
 * sweep is exact for the lexicographic tie-break chain.
 *
 * @returns {{tins: {size: Size, count: number}[], totalLitres: number,
 *   totalMin: number, totalMax: number} | null} null when the product has
 *   no usable sizes.
 */
export function cheapestCans(product, litres) {
  const sizes = (product && product.price_status === "range" ? product.sizes : [])
    .filter((s) => Number.isFinite(s.price_min) && Number.isFinite(s.price_max) && s.size_l > 0);
  if (sizes.length === 0) return null;
  if (!(litres > 0)) {
    return { tins: [], totalLitres: 0, totalMin: 0, totalMax: 0 };
  }

  const tinSpecs = sizes.map((s) => ({
    size: s,
    ml: Math.round(s.size_l * 1000),
    senMin: Math.round(s.price_min * 100),
    senMax: Math.round(s.price_max * 100),
  }));

  // Work in units of the gcd of the can sizes so the DP state count stays
  // small (e.g. 1 L units when cans are 1/5/15/20 L, even for huge needs).
  let unit = tinSpecs[0].ml;
  for (const t of tinSpecs) unit = gcd(unit, t.ml);
  const steps = tinSpecs.map((t) => ({ ...t, units: t.ml / unit }));

  const needMl = Math.ceil(litres * 1000 - 1e-6);
  const n = Math.ceil(needMl / unit);

  const price = new Float64Array(n + 1);
  price.fill(Infinity);
  price[0] = 0;
  const count = new Int32Array(n + 1);
  const left = new Int32Array(n + 1);
  const prev = new Int32Array(n + 1);
  const choice = new Int32Array(n + 1);

  for (let r = 1; r <= n; r++) {
    let bestI = -1;
    let bestPrev = 0;
    let bestP = Infinity;
    let bestC = 0;
    let bestL = 0;
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i].units;
      const pr = s <= r ? r - s : 0;
      if (price[pr] === Infinity) continue;
      const p = price[pr] + steps[i].senMin;
      const c = count[pr] + 1;
      const l = left[pr] + (s > r ? s - r : 0);
      if (
        bestI === -1 ||
        p < bestP ||
        (p === bestP && (c < bestC || (c === bestC && l < bestL)))
      ) {
        bestP = p;
        bestC = c;
        bestL = l;
        bestI = i;
        bestPrev = pr;
      }
    }
    price[r] = bestP;
    count[r] = bestC;
    left[r] = bestL;
    prev[r] = bestPrev;
    choice[r] = bestI;
  }

  const counts = new Array(steps.length).fill(0);
  for (let r = n; r > 0; r = prev[r]) {
    counts[choice[r]] += 1;
  }

  let totalMl = 0;
  let totalMinSen = 0;
  let totalMaxSen = 0;
  for (let i = 0; i < steps.length; i++) {
    totalMl += steps[i].ml * counts[i];
    totalMinSen += steps[i].senMin * counts[i];
    totalMaxSen += steps[i].senMax * counts[i];
  }

  return {
    tins: steps.map((t, i) => ({ size: t.size, count: counts[i] })).filter((t) => t.count > 0),
    totalLitres: totalMl / 1000,
    totalMin: totalMinSen / 100,
    totalMax: totalMaxSen / 100,
  };
}

/** A whole plan's cost range: sums of the line minima and maxima.
 *  Lines without a cost (e.g. price-on-enquiry) are skipped. */
export function estimateCostRange(lines) {
  let min = 0;
  let max = 0;
  for (const line of lines) {
    if (!Number.isFinite(line.costMinRm) || !Number.isFinite(line.costMaxRm)) continue;
    min += line.costMinRm;
    max += line.costMaxRm;
  }
  return { totalMinRm: Math.round(min * 100) / 100, totalMaxRm: Math.round(max * 100) / 100 };
}
