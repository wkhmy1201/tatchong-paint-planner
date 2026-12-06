// Smoke test for the data files: parse + schema sanity.
// Run with: node tests/data.test.js
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

let failures = 0;

function check(label, condition) {
  if (condition) {
    console.log(`  ok  ${label}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${label}`);
  }
}

async function loadJson(name) {
  return JSON.parse(await readFile(path.join(root, "data", name), "utf8"));
}

const products = await loadJson("products.json");
const colours = await loadJson("colours.json");
const config = await loadJson("config.json");

console.log("products.json");
check("is a non-empty array", Array.isArray(products) && products.length > 0);
check("every product has an id, name, brand, finish, coverage, tins", products.every((p) =>
  typeof p.id === "string" &&
  typeof p.name === "string" &&
  typeof p.brand === "string" &&
  typeof p.finish === "string" &&
  typeof p.coverage_m2_per_litre_per_coat === "number" &&
  Array.isArray(p.tins) &&
  p.tins.length > 0,
));
check("product ids are unique", new Set(products.map((p) => p.id)).size === products.length);
check("every tin has litres and a non-negative price", products.every((p) =>
  p.tins.every((t) => typeof t.litres === "number" && t.litres > 0 && t.price_rm >= 0),
));
check("covers required finishes (matt, sheen, gloss, exterior, primer)", (() => {
  const finishes = new Set(products.map((p) => p.finish));
  return ["matt", "sheen", "gloss", "exterior", "primer"].every((f) => finishes.has(f));
})());

const COLOUR_FAMILIES = new Set(["red", "orange", "yellow", "green", "blue", "violet", "neutral", "other"]);

console.log("colours.json");
check("is a non-empty array", Array.isArray(colours) && colours.length > 0);
check("every colour has brand, code, name, family and a valid hex", colours.every((c) =>
  typeof c.brand === "string" && c.brand.trim() !== "" &&
  typeof c.code === "string" &&
  typeof c.name === "string" &&
  COLOUR_FAMILIES.has(c.family) &&
  /^#[0-9a-fA-F]{6}$/.test(c.hex),
));
check("brand + code pairs are unique", (() => {
  const keys = colours.map((c) => `${c.brand}|${c.code}`);
  return new Set(keys).size === keys.length;
})());
check("products array, when present, is a non-empty array", colours.every((c) =>
  c.products === undefined || (Array.isArray(c.products) && c.products.length > 0),
));
const productIds = new Set(products.map((p) => p.id));
check("colour product references all exist", colours.every((c) =>
  (c.products || []).every((id) => productIds.has(id)),
));

console.log("config.json");
check("has shop_name and whatsapp_number strings", typeof config.shop_name === "string" && typeof config.whatsapp_number === "string");
check("has numeric wastage_percent and default_coats", typeof config.wastage_percent === "number" && typeof config.default_coats === "number");
check("has door_area_m2 and window_area_m2", typeof config.door_area_m2 === "number" && typeof config.window_area_m2 === "number");
check("prices_are_sample is a boolean", typeof config.prices_are_sample === "boolean");

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log("\nAll checks passed.");
