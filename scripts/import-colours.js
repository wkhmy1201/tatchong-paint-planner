#!/usr/bin/env node
// Import colours from the reference dataset into data/colours.json.
//
// Usage: node scripts/import-colours.js <path-to-malaysia-colors.public.json>
//
// The source file stays OUTSIDE this repo; only the distilled five-field
// records are written. Existing sample colours are replaced entirely.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_PATH = path.join(root, "data", "colours.json");

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

const sourcePath = process.argv[2];
if (!sourcePath) {
  fail("usage: node scripts/import-colours.js <path-to-malaysia-colors.public.json>");
}

let raw;
try {
  raw = await readFile(sourcePath, "utf8");
} catch (error) {
  fail(`could not read ${sourcePath}: ${error.message}`);
}

let records;
try {
  records = JSON.parse(raw);
} catch (error) {
  fail(`invalid JSON in ${sourcePath}: ${error.message}`);
}

if (!Array.isArray(records)) {
  fail("input must be a JSON array of colour records");
}

const seen = new Map(); // "brand|code" → record, first occurrence wins
let invalid = 0;
for (const record of records) {
  const { brand, name, code, family, hex } = record || {};
  if (
    typeof brand !== "string" || brand.trim() === "" ||
    typeof code !== "string" || code.trim() === "" ||
    typeof name !== "string" || name.trim() === "" ||
    typeof family !== "string" || family.trim() === "" ||
    typeof hex !== "string" || !HEX_RE.test(hex)
  ) {
    invalid += 1;
    continue;
  }
  const key = `${brand}|${code}`;
  if (!seen.has(key)) {
    seen.set(key, { brand, name, code, family, hex: hex.toUpperCase() });
  }
}

if (seen.size === 0) {
  fail("no valid colour records found");
}
if (invalid > 0) {
  console.warn(`skipped ${invalid} invalid record(s)`);
}

const colours = [...seen.values()].sort((a, b) =>
  a.brand === b.brand ? a.code.localeCompare(b.code) : a.brand.localeCompare(b.brand),
);

const byBrand = new Map();
for (const c of colours) {
  byBrand.set(c.brand, (byBrand.get(c.brand) || 0) + 1);
}
for (const [brand, count] of [...byBrand.entries()].sort()) {
  console.log(`${brand}: ${count} colours`);
}
console.log(`total: ${colours.length} colours → ${path.relative(process.cwd(), OUT_PATH)}`);

const json = `${JSON.stringify(colours, null, 2)}\n`;
await writeFile(OUT_PATH, json, "utf8");
