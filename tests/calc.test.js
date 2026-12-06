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
  // Tie-break: same price, fewest tins, then MORE total litres.
  // Sample matt product (1 L RM45, 5 L RM180, 18 L RM550), need 8.2 L:
  // 2 × 5 L = RM360 (10 L) vs 1 × 5 L + 4 × 1 L = RM360 (9 L) — same price,
  // 2 tins beats 5 tins.
  const matt = {
    ...product,
    tins: [{ litres: 1, price_rm: 45 }, { litres: 5, price_rm: 180 }, { litres: 18, price_rm: 550 }],
  };
  const r = bestTinCombination(matt, 8.2);
  const bySize = Object.fromEntries(r.tins.map((t) => [t.litres, t.count]));
  check("8.2 L → 2 × 5 L, not 5 L + 4 × 1 L", bySize[5] === 2 && bySize[1] === undefined, JSON.stringify(r.tins));
  check("8.2 L → price 360.00", approx(r.totalPriceRm, 360), `got ${r.totalPriceRm}`);
}

{
  // Same-price tie prefers more total litres when the tin count also ties.
  // 1 L RM10 and 2 L RM20 (same price-per-capacity, 1 tin each covers 3 L):
  // need 2.2 L → 3 × 1 L (RM30) vs 2 × 2 L (RM40)? No — cheapest is 3×1.
  // Use equal price per combination: 1 L RM20, 2 L RM10; need 2.2 L:
  //   2 × 2 L = RM20 (4 L), 1 × 1 L + ... combos at RM20: 2×2L only vs 1×2L+1×1L
  //   = RM30. So instead: 1 L RM10, 2 L RM20; need 2.2:
  //   3 × 1 L = RM30 (3 L), 1 × 2 L + 1 × 1 L = RM30 (3 L) → tie on price and
  //   litres → fewest tins? Both 3 tins? 1×2+1×1 = 2 tins, 3 L. 3×1 = 3 tins.
  // For a pure more-litres tie: 1 L RM10, 3 L RM20; need 2.2 L:
  //   3 × 1 L = RM30 (3 L, 3 tins), 1 × 3 L = RM20 → price decides. Use
  //   1 L RM10, 3 L RM30; need 2.2: 3×1 = RM30 vs 1×3 = RM30 → 2 combos,
  //   3 tins/3 L vs 1 tin/3 L → fewest tins wins (1 × 3 L).
  const pair = { ...product, tins: [{ litres: 1, price_rm: 10 }, { litres: 3, price_rm: 30 }] };
  const r = bestTinCombination(pair, 2.2);
  check("same price + same litres → fewest tins (1 × 3 L)", r.tins.length === 1 && r.tins[0].litres === 3, JSON.stringify(r.tins));
  // More litres at same price and same tin count: 1 L RM10, 3 L RM20;
  // need 2.2 L: 3 × 1 L = RM30 (3 L) vs ... only. Try 2 L RM30 vs 3 L RM30
  // with need 2.2: 1×3 (RM30, 1 tin, 3 L) vs 1×2+1×1 (RM40) → price. Use
  // sizes 2 L RM30 and 3 L RM30, need 2.2: both single-tin RM30; 3 L gives
  // more leftover → 3 L wins.
  const more = { ...product, tins: [{ litres: 2, price_rm: 30 }, { litres: 3, price_rm: 30 }] };
  const r2 = bestTinCombination(more, 2.2);
  check("same price + same tin count → more litres (3 L beats 2 L)", r2.tins.length === 1 && r2.tins[0].litres === 3, JSON.stringify(r2.tins));
}

{
  // Two sizes with the same price per tin: RM50 for 1 L or 5 L.
  // Need 5 L: 1×5 L (RM50) is cheaper than 5×1 L (RM250) — price decides,
  // which also means fewer tins.
  const two = { ...product, tins: [{ litres: 1, price_rm: 50 }, { litres: 5, price_rm: 50 }] };
  const r = bestTinCombination(two, 5);
  check("cheapest single purchase wins (1 × 5 L)", r.tins.length === 1 && r.tins[0].litres === 5, JSON.stringify(r.tins));
}

{
  // Least-leftover was the old rule; price now outranks every tie-break.
  // 1 L RM10, 5 L RM10, 18 L RM10; need 6 L: one 18 L tin (RM10) is
  // cheapest even though 5+1 wastes less — price must win.
  const flat = { ...product, tins: [{ litres: 1, price_rm: 10 }, { litres: 5, price_rm: 10 }, { litres: 18, price_rm: 10 }] };
  const r = bestTinCombination(flat, 6);
  check("price outranks leftover (18 L tin wins)", r.tins.length === 1 && r.tins[0].litres === 18, JSON.stringify(r.tins));
  // Fewest-tins tie-break with equal price and equal litres:
  // 1 L RM10, 4 L RM10; need 4 L → 1 × 4 L beats 4 × 1 L.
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
  // Mixed coats in one bucket: litres must come from the summed coat-area,
  // not the first room's coats, so room order cannot change the result.
  const roomA = baseRoom({ coats: 2 });
  const roomB = baseRoom({ coats: 3, length: 5, width: 4 }); // 43.7 m²
  const litresFor = (rooms) => planProject(rooms, products, config).lines[0].litres;
  const l1 = litresFor([roomA, roomB]);
  const l2 = litresFor([roomB, roomA]);
  check("mixed coats → same litres in either room order", approx(l1, l2), `${l1} vs ${l2}`);
  const expected = ((32.9 * 2 + 43.7 * 3) / 10) * 1.1;
  check("mixed coats → litres from summed coat-area", approx(l1, expected), `got ${l1}, expected ${expected}`);
  const line = planProject([roomA, roomB], products, config).lines[0];
  check("mixed coats shown as \"mixed\"", line.coats === "mixed", `got ${JSON.stringify(line.coats)}`);
  check("mixed coats → area still summed for display", approx(line.area_m2, 32.9 + 43.7), `got ${line.area_m2}`);
}

{
  // Ceiling fallback: with no ceiling-capable matt product, the ceiling
  // goes to the room's own wall product instead of being dropped.
  const noCeiling = products.filter((p) => p.id !== "ceiling-matt-a");
  const room = baseRoom({ includeCeiling: true, condition: "painted" });
  const plan = planProject([room], noCeiling, config);
  check("no ceiling product → ceiling on the wall product, one line", plan.lines.length === 1, `${plan.lines.length} lines`);
  check("no ceiling product → line covers wall + ceiling area", approx(plan.lines[0].area_m2, 32.9 + 12), `got ${plan.lines[0].area_m2}`);
  check(
    "no ceiling product → litres from wall + ceiling coat-area",
    approx(plan.lines[0].litres, ((32.9 + 12) * 2 / 10) * 1.1),
    `got ${plan.lines[0].litres}`,
  );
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
