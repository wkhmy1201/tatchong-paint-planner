// Tests for js/calc.js: can mixes, room areas, litres, planProject.
// Run with: node tests/calc.test.js
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  wallArea,
  ceilingArea,
  openingsExceedWallArea,
  litresNeeded,
  bestCanCombination,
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

// Products in the real catalogue schema (sizes with price ranges).
const products = [
  {
    id: "interior-matt-a",
    name: "Interior Matt (TEST)",
    brand: "Jotun",
    category: "Interior Wall",
    price_status: "range",
    sizes: [
      { size_l: 1, price_min: 44.48, price_max: 50.55, samples: 4 },
      { size_l: 5, price_min: 158.28, price_max: 189.43, samples: 4 },
      { size_l: 20, price_min: 475.66, price_max: 574.85, samples: 4 },
    ],
  },
  {
    id: "primer-a",
    name: "Primer (TEST)",
    brand: "Nippon Paint",
    category: "Primer & Sealer",
    price_status: "range",
    sizes: [
      { size_l: 1, price_min: 38, price_max: 42, samples: 2 },
      { size_l: 5, price_min: 150, price_max: 160, samples: 2 },
    ],
  },
  {
    id: "enquiry-a",
    name: "Enquiry (TEST)",
    brand: "Nippon Paint",
    category: "Exterior Wall",
    price_status: "enquire",
    sizes: [],
  },
];

const config = {
  door_area_m2: 1.9,
  window_area_m2: 1.5,
  wastage_percent: 10,
  default_coats: 2,
  default_coverage_m2_per_l: 10,
};

// ---------- bestCanCombination (greedy, ranged) ----------

console.log("bestCanCombination");

{
  const r = bestCanCombination(products[0], 0);
  check("0 L → empty result", r.tins.length === 0 && r.totalMin === 0 && r.totalMax === 0);
}

{
  const r = bestCanCombination(products[0], 0.3);
  const bySize = Object.fromEntries(r.tins.map((t) => [t.size.size_l, t.count]));
  check("0.3 L → 1 × 1 L", bySize[1] === 1 && r.tins.length === 1);
  check("0.3 L → range 44.48 – 50.55", approx(r.totalMin, 44.48) && approx(r.totalMax, 50.55));
}

{
  const r = bestCanCombination(products[0], 12);
  const bySize = Object.fromEntries(r.tins.map((t) => [t.size.size_l, t.count]));
  // Greedy from the biggest can: 20 > 12, so 5+5+1+1.
  check("12 L → 2 × 5 L + 2 × 1 L (greedy, big cans first)", bySize[5] === 2 && bySize[1] === 2, JSON.stringify(r.tins));
  check("12 L → range from summed sizes", approx(r.totalMin, 2 * 158.28 + 2 * 44.48) && approx(r.totalMax, 2 * 189.43 + 2 * 50.55));
}

{
  const r = bestCanCombination(products[2], 10);
  check("enquiry product → null", r === null);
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

function baseRoom(overrides) {
  return {
    length: 4, width: 3, height: 2.7, doors: 1, windows: 2,
    includeCeiling: false, condition: "painted", coats: 2,
    productId: "interior-matt-a", colourCode: "Jotun|1024",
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
}

{
  // Mixed coats: litres come from summed coat-area (order independent).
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
}

{
  // Wall + ceiling share the room's product line.
  const plan = planProject([baseRoom({ includeCeiling: true })], products, config);
  check("ceiling joins the wall line (no separate ceiling product)", plan.lines.length === 1);
  check("line covers wall + ceiling area", approx(plan.lines[0].area_m2, 32.9 + 12), `got ${plan.lines[0].area_m2}`);
  check("ceiling litres from combined coat-area",
    approx(plan.lines[0].litres, ((32.9 + 12) * 2 / 10) * 1.1), `got ${plan.lines[0].litres}`);
}

{
  // Primer: "new" condition + a PRICED primer product → primer line at 1 coat.
  const newPlan = planProject([baseRoom({ condition: "new" })], products, config);
  const paintedPlan = planProject([baseRoom({ condition: "painted" })], products, config);
  const primerLine = newPlan.lines.find((l) => l.productId === "primer-a");
  check("condition new → primer line on the priced primer", Boolean(primerLine));
  check("condition painted → no primer line", !paintedPlan.lines.some((l) => l.productId === "primer-a"));
  check("primer uses 1 coat", primerLine.coats === 1);
  check("primer has no colour code", primerLine.colourCode === null);
}

{
  // Primer wanted but only enquiry primers exist → no primer line.
  const noPricedPrimer = products.filter((p) => p.id !== "primer-a");
  const plan = planProject([baseRoom({ condition: "new" })], noPricedPrimer, config);
  check("no priced primer → no primer line (nothing inventable)", plan.lines.length === 1, `${plan.lines.length} lines`);
}

{
  // Line item: litres formula, greedy cans, cost RANGE, leftover.
  const plan = planProject([baseRoom({})], products, config);
  const line = plan.lines[0];
  check("line litres = area × coats ÷ coverage × (1 + wastage)", approx(line.litres, 32.9 * 2 / 10 * 1.1), `got ${line.litres}`);
  check("line cost is a range", line.costMinRm < line.costMaxRm, `${line.costMinRm} vs ${line.costMaxRm}`);
  const combo = bestCanCombination(products[0], line.litres);
  check("line tins match the greedy combination", JSON.stringify(line.tins) === JSON.stringify(combo.tins.map((t) => ({ litres: t.size.size_l, count: t.count }))));
  check("leftover = cans volume − litres needed", approx(line.leftoverLitres, combo.totalLitres - line.litres));
  check("total range = sum of line ranges", approx(plan.totalMinRm, line.costMinRm) && approx(plan.totalMaxRm, line.costMaxRm));
}

{
  // Sweep: the plan never under-supplies any line.
  let neverShort = true;
  for (const width of [2, 3, 4, 6, 9, 12]) {
    const plan = planProject([baseRoom({ width })], products, config);
    for (const line of plan.lines) {
      if (line.enquiry) continue;
      const litres = line.tins.reduce((sum, t) => sum + t.litres * t.count, 0);
      if (litres < line.litres - 1e-9) neverShort = false;
    }
  }
  check("sweep: bought volume always covers litres needed", neverShort);
}

{
  // Exterior rooms must never get interior paint. With no priced Exterior
  // Wall product, the room becomes an enquiry line — no cost, no tins.
  const plan = planProject([baseRoom({ type: "exterior" })], products, config);
  const enquiry = plan.lines.find((l) => l.enquiry);
  check("exterior room with no priced exterior paint → enquiry line", Boolean(enquiry));
  check("enquiry line has no cost maths", Number.isNaN(enquiry.costMinRm) && Number.isNaN(enquiry.costMaxRm));
  check("enquiry line has no tins", enquiry.tins.length === 0);
  check("enquiry line is Exterior Wall", enquiry.category === "Exterior Wall");
  check("no interior product line was created for the exterior room", !plan.lines.some((l) => l.productId === "interior-matt-a"));
  check("plan flags hasEnquiry", plan.hasEnquiry === true);
  check("total stays a valid range (enquiry excluded)", Number.isFinite(plan.totalMinRm) && plan.totalMinRm === 0 && plan.totalMaxRm === 0);
}

{
  // When a priced Exterior Wall product exists, the exterior room uses it —
  // even if the room's own productId points at an interior paint.
  const withExterior = [...products, {
    id: "exterior-a",
    name: "Exterior (TEST)",
    brand: "Nippon Paint",
    category: "Exterior Wall",
    price_status: "range",
    sizes: [{ size_l: 5, price_min: 200, price_max: 220, samples: 2 }],
  }];
  const plan = planProject([baseRoom({ type: "exterior", productId: "interior-matt-a" })], withExterior, config);
  const line = plan.lines.find((l) => l.productId === "exterior-a");
  check("priced exterior product exists → exterior room uses it", Boolean(line));
  check("interior product never applied to exterior walls", !plan.lines.some((l) => l.productId === "interior-matt-a"));
  check("no enquiry line when a priced exterior product exists", !plan.lines.some((l) => l.enquiry));
}

if (failures > 0) {
  console.error(`\n${failures} of ${checks} checks failed.`);
  process.exit(1);
}
console.log(`\nAll ${checks} checks passed.`);
