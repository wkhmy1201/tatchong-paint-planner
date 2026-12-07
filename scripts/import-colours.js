#!/usr/bin/env node
// Import colours from the reference dataset into data/colours.json.
//
// Usage: node scripts/import-colours.js <path-to-malaysia-colors.public.json>
//
// The source file stays OUTSIDE this repo; only the distilled records are
// written. Existing colours are replaced entirely.
//
// Besides the source fields (id, brand, brandSlug, name, code, family, hex)
// each record gains "matches": up to MAX_MATCHES cross-brand candidates from
// the same colour family, ranked by CIE76 ΔE:
//   ΔE < 3          → "highly similar"
//   3 ≤ ΔE < 6      → "similar"
//   otherwise       → no match
// Matches never overwrite the original code, name or hex, and never merge
// records — each brand's records stay separate.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hexToLab } from "../js/colour.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_PATH = path.join(root, "data", "colours.json");

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const FAMILIES = new Set(["red", "orange", "yellow", "green", "blue", "violet", "neutral", "other"]);
const MAX_MATCHES = 5;

const LEVELS = [
  { max: 3, label: "highly similar" },
  { max: 6, label: "similar" },
];

function levelFor(deltaE) {
  for (const level of LEVELS) {
    if (deltaE < level.max) return level.label;
  }
  return null;
}

/** CIE76 colour difference: plain Lab Euclidean distance. */
function cie76(lab1, lab2) {
  return Math.hypot(lab1.L - lab2.L, lab1.a - lab2.a, lab1.b - lab2.b);
}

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
    typeof family !== "string" || !FAMILIES.has(family) ||
    typeof hex !== "string" || !HEX_RE.test(hex)
  ) {
    invalid += 1;
    continue;
  }
  const key = `${brand}|${code}`;
  if (!seen.has(key)) {
    seen.set(key, {
      id: typeof record.id === "string" ? record.id : "",
      brand,
      brandSlug: typeof record.brandSlug === "string" ? record.brandSlug : "",
      name,
      code,
      family,
      hex: hex.toUpperCase(),
    });
  }
}

if (seen.size === 0) {
  fail("no valid colour records found");
}
if (invalid > 0) {
  console.warn(`skipped ${invalid} invalid record(s)`);
}

// ---------- cross-brand matches (same family, CIE76 ΔE) ----------

const colours = [...seen.values()].sort((a, b) =>
  a.brand === b.brand ? a.code.localeCompare(b.code) : a.brand.localeCompare(b.brand),
);

// Group by family once; only colours in the same family are ever compared.
// Lab values stay on the group members for the whole loop; matches are
// collected in a side map so the working copies are never mutated mid-loop.
const byFamily = new Map();
for (const c of colours) {
  if (!byFamily.has(c.family)) byFamily.set(c.family, []);
  byFamily.get(c.family).push({ ...c, lab: hexToLab(c.hex) });
}

const matchesByColour = new Map(); // id → matches array
let highlySimilar = 0;
let similar = 0;
let coloursWithMatches = 0;
for (const group of byFamily.values()) {
  for (const colour of group) {
    const matches = [];
    for (const candidate of group) {
      if (candidate.brand === colour.brand) continue; // cross-brand only
      const deltaE = cie76(colour.lab, candidate.lab);
      const level = levelFor(deltaE);
      if (level) {
        matches.push({ brand: candidate.brand, id: candidate.id, deltaE: Math.round(deltaE * 10) / 10, level });
      }
    }
    matches.sort((a, b) => a.deltaE - b.deltaE);
    const top = matches.slice(0, MAX_MATCHES);
    if (top.length > 0) coloursWithMatches += 1;
    for (const m of top) {
      if (m.level === "highly similar") highlySimilar += 1;
      else similar += 1;
    }
    matchesByColour.set(colour.id, top);
  }
}

for (const c of colours) {
  c.matches = matchesByColour.get(c.id) || [];
}

const byBrand = new Map();
for (const c of colours) {
  byBrand.set(c.brand, (byBrand.get(c.brand) || 0) + 1);
}
for (const [brand, count] of [...byBrand.entries()].sort()) {
  console.log(`${brand}: ${count} colours`);
}
console.log(`total: ${colours.length} colours → ${path.relative(process.cwd(), OUT_PATH)}`);
console.log(`matches: ${coloursWithMatches} colours have matches (${highlySimilar} highly similar, ${similar} similar)`);

const json = `${JSON.stringify(colours, null, 2)}\n`;
await writeFile(OUT_PATH, json, "utf8");
