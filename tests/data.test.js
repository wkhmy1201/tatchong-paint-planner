// Smoke test for the data files: parse + schema sanity.
// Run with: node tests/data.test.js
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

let failures = 0;

function check(label, condition, detail = "") {
  if (condition) {
    console.log(`  ok  ${label}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

async function loadJson(name) {
  return JSON.parse(await readFile(path.join(root, "data", name), "utf8"));
}

const products = await loadJson("products.json");
const colours = await loadJson("colours.json");
const config = await loadJson("config.json");

// ---------- products.json (catalogue spec section 5/7/8) ----------

console.log("products.json");

const CATEGORIES = [
  "Interior Wall", "Exterior Wall", "Wood & Metal", "Wood", "Floor",
  "Roof", "Special Effect", "Primer & Sealer", "Other",
];
const BRANDS = ["Jotun", "Nippon Paint", "Dulux"];
const CATEGORY_COUNTS = {
  "Interior Wall": 21,
  "Exterior Wall": 7,
  "Wood & Metal": 13,
  "Wood": 6,
  "Floor": 3,
  "Roof": 2,
  "Special Effect": 4,
  "Primer & Sealer": 2,
  "Other": 1,
};

check("59 products total", products.length === 59, `${products.length}`);
const brandCounts = {};
for (const p of products) brandCounts[p.brand] = (brandCounts[p.brand] || 0) + 1;
check("12 Jotun / 47 Nippon Paint", brandCounts.Jotun === 12 && brandCounts["Nippon Paint"] === 47, JSON.stringify(brandCounts));
const statusCounts = {};
for (const p of products) statusCounts[p.price_status] = (statusCounts[p.price_status] || 0) + 1;
check("35 with price ranges / 24 on enquiry", statusCounts.range === 35 && statusCounts.enquire === 24, JSON.stringify(statusCounts));
const catCounts = {};
for (const p of products) catCounts[p.category] = (catCounts[p.category] || 0) + 1;
check("category counts match section 7", (() => {
  for (const [cat, count] of Object.entries(CATEGORY_COUNTS)) {
    if (catCounts[cat] !== count) return false;
  }
  const keys = new Set([...Object.keys(catCounts), ...Object.keys(CATEGORY_COUNTS)]);
  for (const cat of keys) {
    if ((catCounts[cat] || 0) !== (CATEGORY_COUNTS[cat] || 0)) return false;
  }
  return true;
})(), JSON.stringify(catCounts));
check("product ids are unique", new Set(products.map((p) => p.id)).size === products.length);
check("every product has id, brand, name, software_name, category, price_status, sizes, note", products.every((p) =>
  typeof p.id === "string" && p.id !== "" &&
  BRANDS.includes(p.brand) &&
  typeof p.name === "string" && p.name !== "" &&
  typeof p.software_name === "string" &&
  CATEGORIES.includes(p.category) &&
  ["software", "inferred"].includes(p.category_source) &&
  ["range", "enquire"].includes(p.price_status) &&
  Array.isArray(p.sizes) &&
  typeof p.note === "string",
));
check("every priced size has size_l, min ≤ max, samples ≥ 1", products.every((p) =>
  p.sizes.every((s) =>
    typeof s.size_l === "number" && s.size_l > 0 &&
    Number.isFinite(s.price_min) && Number.isFinite(s.price_max) &&
    s.price_min <= s.price_max &&
    typeof s.samples === "number" && s.samples >= 1,
  ),
));
check("enquiry products have empty sizes", products.every((p) =>
  p.price_status !== "enquire" || p.sizes.length === 0,
));
check("priced products have at least one size", products.every((p) =>
  p.price_status !== "range" || p.sizes.length > 0,
));
check("no invented descriptions", products.every((p) => !p.description));
check("no invented images", products.every((p) => !p.image));

// ---------- colours.json (imported v4 dataset with matches) ----------

console.log("colours.json");

const COLOUR_FAMILIES = new Set(["red", "orange", "yellow", "green", "blue", "violet", "neutral", "other"]);

check("is a non-empty array", Array.isArray(colours) && colours.length > 0);
check("5,666 colours total", colours.length === 5666, `${colours.length}`);
const colourBrandCounts = {};
for (const c of colours) colourBrandCounts[c.brand] = (colourBrandCounts[c.brand] || 0) + 1;
check("Dulux 384 / Jotun 1,121 / Nippon 4,161",
  colourBrandCounts.Dulux === 384 && colourBrandCounts.Jotun === 1121 && colourBrandCounts.Nippon === 4161,
  JSON.stringify(colourBrandCounts));
check("every colour has brand, code, name, family, id and a valid hex", colours.every((c) =>
  typeof c.brand === "string" && c.brand.trim() !== "" &&
  typeof c.code === "string" &&
  typeof c.name === "string" &&
  typeof c.id === "string" &&
  COLOUR_FAMILIES.has(c.family) &&
  /^#[0-9A-F]{6}$/.test(c.hex),
));
check("brand + code pairs are unique", (() => {
  const keys = colours.map((c) => `${c.brand}|${c.code}`);
  return new Set(keys).size === keys.length;
})());
const byColourId = new Map(colours.map((c) => [c.id, c]));
// ΔE is stored rounded to 0.1, so values at the 3 / 6 boundaries can sit a
// rounding step on the "wrong" side of the stored number (2.95 → 3.0 stored
// as "highly similar", 5.96 → 6.0 stored as "similar"). Allow ±0.05.
check("matches are well-formed, cross-brand, same-family, ΔE-consistent", colours.every((c) =>
  (c.matches || []).every((m) =>
    typeof m.brand === "string" &&
    typeof m.id === "string" &&
    byColourId.has(m.id) &&
    typeof m.deltaE === "number" && m.deltaE >= 0 && m.deltaE <= 6.05 &&
    ((m.deltaE < 3.05 && m.level === "highly similar") ||
      (m.deltaE >= 2.95 && m.level === "similar")) &&
    byColourId.get(m.id).brand !== c.brand &&
    byColourId.get(m.id).family === c.family,
  ),
));
check("matches are sorted by ΔE and capped at 5", colours.every((c) => {
  const d = (c.matches || []).map((m) => m.deltaE);
  const sorted = [...d].sort((a, b) => a - b);
  return JSON.stringify(d) === JSON.stringify(sorted) && d.length <= 5;
}));
const jotunDove = colours.find((c) => c.brand === "Jotun" && c.code === "0117");
check("Jotun 0117 DOVE GREY is #B2B1AE neutral (source of truth)",
  jotunDove && jotunDove.hex === "#B2B1AE" && jotunDove.family === "neutral");

// ---------- config.json ----------

console.log("config.json");

check("has shop_name and whatsapp_number strings", typeof config.shop_name === "string" && typeof config.whatsapp_number === "string");
check("has numeric wastage_percent, default_coats and default_coverage_m2_per_l",
  typeof config.wastage_percent === "number" &&
  typeof config.default_coats === "number" &&
  typeof config.default_coverage_m2_per_l === "number");
check("has door_area_m2 and window_area_m2", typeof config.door_area_m2 === "number" && typeof config.window_area_m2 === "number");
check("prices_are_sample is a boolean", typeof config.prices_are_sample === "boolean");
check("whatsapp_number is a real Malaysian number or the documented placeholder",
  config.whatsapp_number === "" ||
  /^\+?60[\d\s-]{8,}$/.test(config.whatsapp_number) ||
  /X/i.test(config.whatsapp_number));

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log("\nAll checks passed.");
