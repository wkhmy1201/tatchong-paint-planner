// F1–F4 pure calculation functions (room areas, litres, tin combinations).
// Kept free of DOM access so they can be unit-tested in Node.

// ---------- F1: room areas ----------

/** Total area taken up by doors and windows, in m². */
export function openingArea(room, config) {
  const doorArea = config.door_area_m2 ?? 1.9;
  const windowArea = config.window_area_m2 ?? 1.5;
  return room.doors * doorArea + room.windows * windowArea;
}

/**
 * Wall area of a room in m².
 * area = 2 × (L + W) × H − doors × doorArea − windows × windowArea
 * Clamped to a minimum of 0.
 */
export function wallArea(room, config) {
  const gross = 2 * (room.length + room.width) * room.height;
  return Math.max(0, gross - openingArea(room, config));
}

/** True when the doors and windows take up more area than the four walls. */
export function openingsExceedWallArea(room, config) {
  const gross = 2 * (room.length + room.width) * room.height;
  return openingArea(room, config) > gross + 1e-9;
}

/** Ceiling area of a room in m² (L × W). */
export function ceilingArea(room) {
  return room.length * room.width;
}

// ---------- F3: paint litres ----------

/**
 * Paint litres needed for an area.
 * litres = area × coats ÷ coverage × (1 + wastage%)
 */
export function litresNeeded(area, coats, coverage, wastagePercent) {
  return (area * coats / coverage) * (1 + wastagePercent / 100);
}

// ---------- F4: cheapest tin combination ----------

function gcd(a, b) {
  while (b) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
}

/**
 * Cheapest combination of tin sizes whose total litres ≥ requiredLitres.
 * Tie-break: fewest tins, then MORE total litres (the customer gets extra
 * paint for the same price).
 *
 * `naivePriceRm` is the cheapest way to buy using ONE tin size only: for each
 * tin size, ceil(need / size) tins at that size's price, then the minimum
 * across sizes. `savingRm` = naivePriceRm − totalPriceRm, clamped at 0 (never
 * negative, since the optimal combination is at least as cheap as any
 * single-size purchase).
 *
 * All arithmetic is done in integers (millilitres and sen, prices rounded to
 * sen with Math.round(x * 100)) and converted back only in the return value.
 * Returns null when the product has no usable tins.
 *
 * @returns {{tins: {litres: number, count: number}[], totalLitres: number,
 *   totalPriceRm: number, leftoverLitres: number, naivePriceRm: number,
 *   savingRm: number}}
 */
export function bestTinCombination(product, requiredLitres) {
  if (!(requiredLitres > 0)) {
    return { tins: [], totalLitres: 0, totalPriceRm: 0, leftoverLitres: 0, naivePriceRm: 0, savingRm: 0 };
  }

  const tinSpecs = (product.tins || [])
    .map((t) => ({ ml: Math.round(t.litres * 1000), sen: Math.round(t.price_rm * 100) }))
    .filter((t) => t.ml > 0 && t.sen >= 0);
  if (tinSpecs.length === 0) return null;

  // Work in units of the gcd of the tin sizes so the DP state count stays
  // small (e.g. 1 L units when tins are 1/5/18 L, even for a 2000 L need).
  let unit = tinSpecs[0].ml;
  for (const t of tinSpecs) unit = gcd(unit, t.ml);
  const sizes = tinSpecs.map((t) => t.ml / unit);

  const needMl = Math.ceil(requiredLitres * 1000 - 1e-6);
  const n = Math.ceil(needMl / unit); // multiples of `unit` cover ≥ needMl

  // dp over "remaining need" in units. Each state keeps the lexicographic
  // best (price in sen, tin count, −leftover in units): price first, then
  // fewest tins, then most leftover (= most total paint at the same price).
  // All three components are additive under extending a combination with a
  // common tin, so the lexicographic order is preserved and DP minimisation
  // is exact for the full tie-break chain.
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
    for (let i = 0; i < sizes.length; i++) {
      const s = sizes[i];
      const pr = s <= r ? r - s : 0;
      if (price[pr] === Infinity) continue;
      const p = price[pr] + tinSpecs[i].sen;
      const c = count[pr] + 1;
      const l = left[pr] + (s > r ? s - r : 0);
      if (
        bestI === -1 ||
        p < bestP ||
        (p === bestP && (c < bestC || (c === bestC && l > bestL)))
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

  const counts = new Array(tinSpecs.length).fill(0);
  for (let r = n; r > 0; r = prev[r]) {
    counts[choice[r]] += 1;
  }

  let totalMl = 0;
  let totalSen = 0;
  for (let i = 0; i < tinSpecs.length; i++) {
    totalMl += tinSpecs[i].ml * counts[i];
    totalSen += tinSpecs[i].sen * counts[i];
  }

  let naiveSen = Infinity;
  for (const t of tinSpecs) {
    naiveSen = Math.min(naiveSen, Math.ceil(needMl / t.ml) * t.sen);
  }

  const savingSen = Math.max(0, naiveSen - totalSen);
  return {
    tins: counts
      .map((c, i) => ({ litres: tinSpecs[i].ml / 1000, count: c }))
      .filter((t) => t.count > 0),
    totalLitres: totalMl / 1000,
    totalPriceRm: totalSen / 100,
    leftoverLitres: (totalMl - needMl) / 1000,
    naivePriceRm: naiveSen / 100,
    savingRm: savingSen / 100,
  };
}

// ---------- project plan (F1 + F3 + F4 together) ----------

/**
 * Build the full shopping plan for a set of validated rooms.
 *
 * Line items are grouped by (productId + colourCode):
 * - Walls use the room's selected product and coats.
 * - If includeCeiling, the ceiling area becomes a separate line on the first
 *   product whose "use" includes "ceiling" and whose finish is "matt",
 *   with the same coats as the walls. If no such product exists, the ceiling
 *   falls back to the room's own wall product instead of being dropped.
 * - Wall condition "new" or "stains" adds a primer line (finish "primer")
 *   for the wall area plus the ceiling area if included, at 1 coat.
 *
 * Rooms merged into one line may use different coats, so the bucket
 * accumulates coat-area (area × coats) and litres = coatArea ÷ coverage ×
 * (1 + wastage). The line's `coats` is the shared coat count, or the string
 * "mixed" when the rooms differ.
 *
 * @param rooms validated room values (numbers, not input strings)
 * @returns {{lines: object[], totalRm: number, totalSavingRm: number}}
 */
export function planProject(rooms, products, config) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const primerProduct = products.find((p) => p.finish === "primer") || null;
  const ceilingProduct =
    products.find((p) => p.finish === "matt" && (p.use || []).includes("ceiling")) || null;
  const wastage = config.wastage_percent ?? 10;

  const buckets = new Map();
  const addCoatArea = (product, colourCode, area, coats) => {
    if (!(area > 0)) return;
    const key = `${product.id}|${colourCode ?? ""}`;
    const bucket = buckets.get(key) || { product, colourCode, area: 0, coatArea: 0, coatsSet: new Set() };
    bucket.area += area;
    bucket.coatArea += area * coats;
    bucket.coatsSet.add(coats);
    buckets.set(key, bucket);
  };

  for (const room of rooms) {
    const product = byId.get(room.productId);
    if (!product) throw new Error(`Unknown product: ${room.productId}`);
    const wall = wallArea(room, config);
    const ceiling = room.includeCeiling ? ceilingArea(room) : 0;

    addCoatArea(product, room.colourCode ?? null, wall, room.coats);

    if (room.includeCeiling) {
      const ceilingPaint = ceilingProduct || product;
      // The room's colour only carries over when the ceiling uses the very
      // same product; otherwise we cannot assume it is stocked in that colour.
      const colour = ceilingPaint.id === product.id ? (room.colourCode ?? null) : null;
      addCoatArea(ceilingPaint, colour, ceiling, room.coats);
    }

    if ((room.condition === "new" || room.condition === "stains") && primerProduct) {
      addCoatArea(primerProduct, null, wall + ceiling, 1);
    }
  }

  const empty = { tins: [], totalLitres: 0, totalPriceRm: 0, leftoverLitres: 0, naivePriceRm: 0, savingRm: 0 };
  const lines = [];
  let totalRm = 0;
  let totalSavingRm = 0;
  for (const b of buckets.values()) {
    const litres = (b.coatArea / b.product.coverage_m2_per_litre_per_coat) * (1 + wastage / 100);
    const combo = bestTinCombination(b.product, litres) || empty;
    lines.push({
      productId: b.product.id,
      productName: b.product.name,
      finish: b.product.finish,
      colourCode: b.colourCode,
      coats: b.coatsSet.size === 1 ? [...b.coatsSet][0] : "mixed",
      area_m2: b.area,
      litres,
      tins: combo.tins,
      totalPriceRm: combo.totalPriceRm,
      leftoverLitres: combo.leftoverLitres,
      savingRm: combo.savingRm,
    });
    totalRm += combo.totalPriceRm;
    totalSavingRm += combo.savingRm;
  }

  return { lines, totalRm, totalSavingRm };
}
