// Tests for js/pricing.js: display rules, cheapest can mixes, cost ranges.
// Run with: node tests/pricing.test.js
import {
  formatPriceRange,
  startingPrice,
  cheapestCans,
  estimateCostRange,
} from "../js/pricing.js";

let failures = 0;
let checks = 0;

function check(label, condition, detail = "") {
  checks += 1;
  if (condition) {
    console.log(`  ok  ${label}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

function approx(a, b, eps = 1e-9) {
  return Math.abs(a - b) <= eps;
}

// ---------- display rules (catalogue spec section 3) ----------

console.log("formatPriceRange");

check("min ≠ max → \"RM 44.48 – RM 50.55\"", formatPriceRange({ price_min: 44.48, price_max: 50.55 }) === "RM 44.48 – RM 50.55");
check("min = max → \"From RM 118.42\"", formatPriceRange({ price_min: 118.42, price_max: 118.42 }) === "From RM 118.42");
check("two decimals always", formatPriceRange({ price_min: 41.3, price_max: 43.3 }) === "RM 41.30 – RM 43.30");
check("unusable size → null", formatPriceRange(null) === null && formatPriceRange({}) === null);

// ---------- starting price ----------

console.log("startingPrice");

const priced = {
  price_status: "range",
  sizes: [
    { size_l: 1, price_min: 44.48, price_max: 50.55 },
    { size_l: 5, price_min: 158.28, price_max: 189.43 },
  ],
};
const enquiry = { price_status: "enquire", sizes: [] };

check("lowest price_min across sizes", approx(startingPrice(priced), 44.48));
check("enquiry product → null", startingPrice(enquiry) === null);
check("no sizes → null", startingPrice({ price_status: "range", sizes: [] }) === null);

// ---------- cheapest cans ----------

console.log("cheapestCans");

{
  // The shop's example: Essence C Plus Matt sizes, 8.3 L → 2 × 5 L
  // (RM 316.56 – RM 378.86), NOT 1 × 5 L + 4 × 1 L.
  const essence = {
    price_status: "range",
    sizes: [
      { size_l: 1, price_min: 44.48, price_max: 50.55 },
      { size_l: 5, price_min: 158.28, price_max: 189.43 },
      { size_l: 15, price_min: 373.61, price_max: 448.01 },
      { size_l: 20, price_min: 475.66, price_max: 574.85 },
    ],
  };
  const r = cheapestCans(essence, 8.3);
  const bySize = Object.fromEntries(r.tins.map((t) => [t.size.size_l, t.count]));
  check("8.3 L → 2 × 5 L (cheapest, not biggest-can-first)", bySize[5] === 2 && r.tins.length === 1, JSON.stringify(r.tins));
  check("8.3 L → RM 316.56 – RM 378.86", approx(r.totalMin, 316.56) && approx(r.totalMax, 378.86), `${r.totalMin} – ${r.totalMax}`);
  check("8.3 L → 10 L covers the need", r.totalLitres >= 8.3);
}

{
  const r = cheapestCans(priced, 7);
  const bySize = Object.fromEntries(r.tins.map((t) => [t.size.size_l, t.count]));
  // 1 × 5 + 2 × 1 = RM 247.24 beats 7 × 1 L (311.36) and 2 × 5 L (316.56).
  check("7 L of 1/5 L → 1 × 5 L + 2 × 1 L (cheapest)", bySize[5] === 1 && bySize[1] === 2, JSON.stringify(r.tins));
  check("never under-supplies (≥ 7 L)", r.totalLitres >= 7 - 1e-9);
  check("range = sums of min and max", approx(r.totalMin, 158.28 + 2 * 44.48) && approx(r.totalMax, 189.43 + 2 * 50.55));
}

{
  // Exact fit: no over-buy.
  const r = cheapestCans(priced, 5);
  const bySize = Object.fromEntries(r.tins.map((t) => [t.size.size_l, t.count]));
  check("exact 5 L → 1 × 5 L only", bySize[5] === 1 && r.tins.length === 1);
}

{
  // Fractional litres round up, never under-supply.
  const r = cheapestCans(priced, 0.3);
  const bySize = Object.fromEntries(r.tins.map((t) => [t.size.size_l, t.count]));
  check("0.3 L → 1 × 1 L", bySize[1] === 1 && r.tins.length === 1);
}

{
  // Small remainder below the smallest can: one more smallest can.
  const sizes = { price_status: "range", sizes: [{ size_l: 5, price_min: 158.28, price_max: 189.43 }] };
  const r = cheapestCans(sizes, 11);
  const bySize = Object.fromEntries(r.tins.map((t) => [t.size.size_l, t.count]));
  check("11 L with only 5 L cans → 3 × 5 L (never under-supply)", bySize[5] === 3);
}

{
  // Tie-break: equal minimum price → fewer tins. 1 L RM10 and 3 L RM30,
  // need 2.2 L: 3 × 1 L = RM30 (3 tins) vs 1 × 3 L = RM30 (1 tin).
  const pair = { price_status: "range", sizes: [{ size_l: 1, price_min: 10, price_max: 10 }, { size_l: 3, price_min: 30, price_max: 30 }] };
  const r = cheapestCans(pair, 2.2);
  check("equal price → fewer tins (1 × 3 L)", r.tins.length === 1 && r.tins[0].size.size_l === 3, JSON.stringify(r.tins));
}

{
  // Tie-break after tins: less leftover. Same price, same tin count,
  // different coverage: 1×4L (4.0 L, 0 leftover) beats 1×3L+1×1L (4 L).
  const two = { price_status: "range", sizes: [
    { size_l: 1, price_min: 10, price_max: 10 },
    { size_l: 3, price_min: 30, price_max: 30 },
    { size_l: 4, price_min: 40, price_max: 40 },
  ] };
  const r = cheapestCans(two, 3.5);
  check("equal price + equal count → less leftover (1 × 4 L)", r.tins.length === 1 && r.tins[0].size.size_l === 4, JSON.stringify(r.tins));
}

{
  // Sweep: total volume always covers the requirement, min ≤ max, and the
  // mix is never beaten on minimum price by any single-size purchase.
  let neverShort = true;
  let rangeSane = true;
  let optimalVsSingleSize = true;
  for (let need = 0.1; need <= 60; need += 0.7) {
    const r = cheapestCans(priced, need);
    if (!r || r.totalLitres < need - 1e-9) neverShort = false;
    if (r.totalMin > r.totalMax) rangeSane = false;
    for (const s of priced.sizes) {
      const singleMin = Math.ceil(need - 1e-9) === Math.ceil(need) ? Math.ceil(need / s.size_l) * s.price_min : Math.ceil(need / s.size_l) * s.price_min;
      if (r.totalMin > singleMin + 1e-9) optimalVsSingleSize = false;
    }
  }
  check("sweep 0–60 L: always covers the need", neverShort);
  check("sweep 0–60 L: totalMin ≤ totalMax", rangeSane);
  check("sweep 0–60 L: never dearer than any single-size buy", optimalVsSingleSize);
}

{
  check("0 L → empty result", (() => {
    const r = cheapestCans(priced, 0);
    return r.tins.length === 0 && r.totalMin === 0 && r.totalMax === 0;
  })());
  check("enquiry product → null", cheapestCans(enquiry, 10) === null);
  check("no sizes → null", cheapestCans({ price_status: "range", sizes: [] }, 10) === null);
}

// ---------- plan cost range ----------

console.log("estimateCostRange");

{
  const lines = [
    { costMinRm: 100, costMaxRm: 120 },
    { costMinRm: 44.48, costMaxRm: 50.55 },
  ];
  const r = estimateCostRange(lines);
  check("sums of line minima and maxima", approx(r.totalMinRm, 144.48) && approx(r.totalMaxRm, 170.55));
  check("no averaging: min < max stays a range", r.totalMinRm < r.totalMaxRm);
  check("empty plan → 0 / 0", (() => {
    const e = estimateCostRange([]);
    return e.totalMinRm === 0 && e.totalMaxRm === 0;
  })());
}

if (failures > 0) {
  console.error(`\n${failures} of ${checks} checks failed.`);
  process.exit(1);
}
console.log(`\nAll ${checks} checks passed.`);
