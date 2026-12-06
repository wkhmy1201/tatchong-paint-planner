// Tests for js/calc.js: tin optimiser, room areas, litres, planProject.
// Run with: node tests/calc.test.js
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  wallArea,
  ceilingArea,
  openingsExceedWallArea,
  litresNeeded,
  bestTinCombination,
  planProject,
} from "../js/calc.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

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

// A standard sample product: 1 L RM45.90, 5 L RM180, 18 L RM550.
const product = {
  id: "test",
  name: "Test Paint",
  finish: "matt",
  use: ["living"],
  coverage_m2_per_litre_per_coat: 10,
  tins: [
    { litres: 1, price_rm: 45.9 },
    { litres: 5, price_rm: 180 },
    { litres: 18, price_rm: 550 },
  ],
};

const config = { door_area_m2: 1.9, window_area_m2: 1.5, wastage_percent: 10, default_coats: 2 };

// ---------- bestTinCombination ----------

console.log("bestTinCombination");

{
  const r = bestTinCombination(product, 0);
  check("0 L → empty result", r.tins.length === 0 && r.totalPriceRm === 0 && r.savingRm === 0);
}

{
  const r = bestTinCombination(product, 0.3);
  check("0.3 L → 1 × 1 L", r.tins.length === 1 && r.tins[0].litres === 1 && r.tins[0].count === 1);
  check("0.3 L → price 45.90", approx(r.totalPriceRm, 45.9), `got ${r.totalPriceRm}`);
}

{
  const r = bestTinCombination(product, 5);
  check("exact fit 5 L → 1 × 5 L", r.tins.length === 1 && r.tins[0].litres === 5);
  check("exact fit 5 L → price 180.00", approx(r.totalPriceRm, 180), `got ${r.totalPriceRm}`);
  check("exact fit 5 L → no leftover", approx(r.leftoverLitres, 0), `got ${r.leftoverLitres}`);
}

{
  // 12 L: 5+5+1+1 = RM451.80 vs one 18 L tin RM550 → mixed is cheaper.
  const r = bestTinCombination(product, 12);
  const bySize = Object.fromEntries(r.tins.map((t) => [t.litres, t.count]));
  check("12 L → 2×5 L + 2×1 L", bySize[5] === 2 && bySize[1] === 2, JSON.stringify(r.tins));
  check("12 L → price 451.80", approx(r.totalPriceRm, 451.8), `got ${r.totalPriceRm}`);
}

{
  // Single tin size only: 1 L @ RM10. 3.4 L → 4 × 1 L.
  const one = { ...product, tins: [{ litres: 1, price_rm: 10 }] };
  const r = bestTinCombination(one, 3.4);
  check("single size → ceil count", r.tins.length === 1 && r.tins[0].count === 4);
  check("single size → naive = optimal, saving 0", approx(r.savingRm, 0));
}

{
  // Two sizes with the same price per tin: RM50 for 1 L or 5 L.
  // Need 5 L: both 1×5 L and 5×1 L cost RM250, tie-break prefers least
  // leftover (equal) then fewest tins → one 5 L tin.
  const two = { ...product, tins: [{ litres: 1, price_rm: 50 }, { litres: 5, price_rm: 50 }] };
  const r = bestTinCombination(two, 5);
  check("equal price tie-break → fewest tins (1 × 5 L)", r.tins.length === 1 && r.tins[0].litres === 5, JSON.stringify(r.tins));
}

{
  // Least-leftover tie-break: same price, need 6 L. 5+1 (2 tins, 0 leftover)
  // vs 18 (1 tin, 12 L leftover) → 5+1 wins on price anyway? No: 5+1 costs
  // 100, 18 costs 50 → 18 is cheapest. Use prices where both cost the same.
  // 1 L RM10, 5 L RM50, 18 L RM100; need 6 L:
  //   5+1 = 60; 18 = 100 → 5+1. To test leftover tie-break set all prices 10.
  const flat = { ...product, tins: [{ litres: 1, price_rm: 10 }, { litres: 5, price_rm: 10 }, { litres: 18, price_rm: 10 }] };
  // Need 6 L: cheapest is one 18 L tin (10 sen vs 5+1 = 20). Leftover never
  // outranks price. But at need 6 with 18 L available at price 10, buying 18
  // is both cheaper AND 1 tin — checks price beats leftover.
  const r = bestTinCombination(flat, 6);
  check("price outranks leftover (18 L tin wins)", r.tins.length === 1 && r.tins[0].litres === 18, JSON.stringify(r.tins));
  // Now remove the 18 L tin; need 6 L from {1,5} at RM10 each: 5+1 = 20,
  // 6×1 = 60 → 5+1. Need 6 from {1,5} where price ties at leftover 0 either
  // way: 5+1 only. For a leftover tie-break with equal price and equal
  // leftover, fewer tins must win: need 4 L from {1,4} at RM10 each → 1×4 L.
  const pair = { ...product, tins: [{ litres: 1, price_rm: 10 }, { litres: 4, price_rm: 10 }] };
  const r2 = bestTinCombination(pair, 4);
  check("fewest-tins tie-break (1 × 4 L beats 4 × 1 L)", r2.tins.length === 1 && r2.tins[0].litres === 4, JSON.stringify(r2.tins));
}

{
  // Non-integer prices must not drift: 3 × 45.90 = 137.70 exactly.
  const r = bestTinCombination(product, 2.5);
  // 2.5 L: 1×5? RM180 vs 5? no — options: 3×1 = 137.7; 5 = 180; 18 = 550.
  const bySize = Object.fromEntries(r.tins.map((t) => [t.litres, t.count]));
  check("2.5 L → 3 × 1 L", bySize[1] === 3, JSON.stringify(r.tins));
  check("no float drift on 3 × 45.90", r.totalPriceRm === 137.7, `got ${r.totalPriceRm}`);
}

{
  const start = performance.now();
  bestTinCombination(product, 2000);
  const ms = performance.now() - start;
  check("2000 L completes in < 50 ms", ms < 50, `took ${ms.toFixed(1)} ms`);
}

{
  // saving is never negative, across a sweep of requirements.
  let neverNegative = true;
  for (let need = 0.1; need <= 40; need += 0.7) {
    const r = bestTinCombination(product, need);
    if (r.savingRm < 0 || r.totalPriceRm > r.naivePriceRm + 1e-9) neverNegative = false;
  }
  check("saving never negative (sweep 0–40 L)", neverNegative);
}

// ---------- areas and litres ----------

console.log("wallArea / ceilingArea / litresNeeded");

{
  const room = { length: 4, width: 3, height: 2.7, doors: 1, windows: 2 };
  const w = wallArea(room, config);
  check("standard room wall area 32.9", approx(w, 32.9), `got ${w}`);
  check("openings do not exceed walls", !openingsExceedWallArea(room, config));
  check("ceiling area 12", approx(ceilingArea(room), 12));
}

{
  const room = { length: 1, width: 1, height: 1, doors: 20, windows: 20 };
  check("openings larger than wall → area clamped to 0", wallArea(room, config) === 0);
  check("openings larger than wall → warning flag", openingsExceedWallArea(room, config));
}

{
  const l = litresNeeded(37.8, 2, 10, 10);
  check("litres formula with wastage", approx(l, 8.316), `got ${l}`);
  check("zero wastage", approx(litresNeeded(100, 1, 10, 0), 10));
}

// ---------- planProject ----------

console.log("planProject");

const products = [
  {
    id: "interior-matt-a",
    name: "Interior Matt (SAMPLE)",
    finish: "matt",
    use: ["living", "bedroom"],
    coverage_m2_per_litre_per_coat: 10,
    tins: [{ litres: 1, price_rm: 45 }, { litres: 5, price_rm: 180 }, { litres: 18, price_rm: 550 }],
  },
  {
    id: "ceiling-matt-a",
    name: "Ceiling Matt (SAMPLE)",
    finish: "matt",
    use: ["ceiling"],
    coverage_m2_per_litre_per_coat: 12,
    tins: [{ litres: 1, price_rm: 42 }, { litres: 5, price_rm: 165 }, { litres: 18, price_rm: 500 }],
  },
  {
    id: "primer-a",
    name: "Primer (SAMPLE)",
    finish: "primer",
    use: ["primer"],
    coverage_m2_per_litre_per_coat: 12,
    tins: [{ litres: 1, price_rm: 38 }, { litres: 5, price_rm: 150 }, { litres: 18, price_rm: 460 }],
  },
];

function baseRoom(overrides) {
  return {
    length: 4, width: 3, height: 2.7, doors: 1, windows: 2,
    includeCeiling: false, condition: "painted", coats: 2,
    productId: "interior-matt-a", colourCode: "SAMPLE-001",
    ...overrides,
  };
}

{
  // Two rooms, same product + same colour → merged into one line.
  // Room 2: 2×(5+4)×2.7 − 1.9 − 3.0 = 43.7 m².
  const plan = planProject(
    [baseRoom({}), baseRoom({ length: 5, width: 4 })],
    products,
    config,
  );
  check("same product + colour merged into one line", plan.lines.length === 1, `${plan.lines.length} lines`);
  check("merged area is summed", approx(plan.lines[0].area_m2, 32.9 + 43.7), `got ${plan.lines[0].area_m2}`);
}

{
  // Same product, different colours → separate lines.
  const plan = planProject(
    [baseRoom({ colourCode: "A" }), baseRoom({ colourCode: "B" })],
    products,
    config,
  );
  check("same product different colours stay separate", plan.lines.length === 2, `${plan.lines.length} lines`);
  check("separate lines keep their colours", plan.lines.some((l) => l.colourCode === "A") && plan.lines.some((l) => l.colourCode === "B"));
}

{
  // Primer only for "new" and "stains" conditions.
  const newPlan = planProject([baseRoom({ condition: "new" })], products, config);
  const paintedPlan = planProject([baseRoom({ condition: "painted" })], products, config);
  const stainsPlan = planProject([baseRoom({ condition: "stains" })], products, config);
  check("condition new → primer line added", newPlan.lines.some((l) => l.finish === "primer"));
  check("condition painted → no primer line", !paintedPlan.lines.some((l) => l.finish === "primer"));
  check("condition stains → primer line added", stainsPlan.lines.some((l) => l.finish === "primer"));
  check("primer uses 1 coat", newPlan.lines.find((l) => l.finish === "primer").coats === 1);
  check("primer has no colour code", newPlan.lines.find((l) => l.finish === "primer").colourCode === null);
}

{
  // Ceiling: separate line on the ceiling-matt product, primer covers it too.
  const plan = planProject([baseRoom({ includeCeiling: true, condition: "new" })], products, config);
  const ceilingLine = plan.lines.find((l) => l.productId === "ceiling-matt-a");
  check("ceiling uses ceiling-matt product", Boolean(ceilingLine));
  check("ceiling area is L × W", approx(ceilingLine.area_m2, 12), `got ${ceilingLine.area_m2}`);
  const primerLine = plan.lines.find((l) => l.finish === "primer");
  check("primer includes ceiling area", approx(primerLine.area_m2, 32.9 + 12), `got ${primerLine.area_m2}`);
  check("ceiling uses same coats as walls", ceilingLine.coats === 2);
}

{
  // Litres formula flows through to the line item.
  const plan = planProject([baseRoom({})], products, config);
  check("line litres = area × coats ÷ coverage × (1 + wastage)", approx(plan.lines[0].litres, 32.9 * 2 / 10 * 1.1), `got ${plan.lines[0].litres}`);
  check("total = sum of line prices", approx(plan.totalRm, plan.lines.reduce((s, l) => s + l.totalPriceRm, 0)));
}

if (failures > 0) {
  console.error(`\n${failures} of ${checks} checks failed.`);
  process.exit(1);
}
console.log(`\nAll ${checks} checks passed.`);
