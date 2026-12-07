// F1–F4 pure calculation functions (room areas, litres, can combinations).
// Kept free of DOM access so they can be unit-tested in Node.

import { cheapestCans } from "./pricing.js";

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
 *
 * Coverage is a single placeholder constant from config
 * (default_coverage_m2_per_l) — real per-product coverage is not in the
 * shop's data yet and must never be shown as a product spec.
 */
export function litresNeeded(area, coats, coverage, wastagePercent) {
  return (area * coats / coverage) * (1 + wastagePercent / 100);
}

// ---------- F4: cheapest can combination ----------

/**
 * Cheapest combination of can sizes covering requiredLitres, priced as a
 * range (sum of price_min and price_max). Lowest minimum price wins; on a
 * tie, fewer tins, then less leftover. Never under-supplies.
 * Returns null when the product has no usable priced sizes.
 */
export function bestCanCombination(product, requiredLitres) {
  return cheapestCans(product, requiredLitres);
}

// ---------- project plan (F1 + F3 + F4 together) ----------

/**
 * Build the full shopping plan for a set of validated rooms.
 *
 * Line items are grouped by (productId + colourCode):
 * - Walls use the room's selected product and coats.
 * - If includeCeiling, the ceiling area joins the same product/colour line
 *   (no separate ceiling-specific product exists in the shop's data).
 * - Primer: only priced primer products produce a primer line; the shop's
 *   primers are all "price on enquiry" for now, so no primer line appears
 *   until one is priced.
 *
 * Rooms merged into one line may use different coats, so the bucket
 * accumulates coat-area (area × coats) and litres = coatArea ÷ coverage ×
 * (1 + wastage). The line's `coats` is the shared coat count, or the string
 * "mixed" when the rooms differ.
 *
 * Every money value is a RANGE (costMinRm / costMaxRm): tinted paint has
 * no exact price, so nothing here may emit a single-point total.
 *
 * @param rooms validated room values (numbers, not input strings)
 * @returns {{lines: object[], totalMinRm: number, totalMaxRm: number}}
 */
export function planProject(rooms, products, config) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const wastage = config.wastage_percent ?? 10;
  const coverage = config.default_coverage_m2_per_l ?? 10;

  const buckets = new Map();
  const enquiryLines = []; // rooms whose paint cannot be priced yet
  const addCoatArea = (product, colourCode, area, coats) => {
    if (!(area > 0)) return;
    const key = `${product.id}|${colourCode ?? ""}`;
    const bucket = buckets.get(key) || { product, colourCode, area: 0, coatArea: 0, coatsSet: new Set() };
    bucket.area += area;
    bucket.coatArea += area * coats;
    bucket.coatsSet.add(coats);
    buckets.set(key, bucket);
  };

  const pricedExteriorProduct = () =>
    products.find((p) => p.category === "Exterior Wall" && p.price_status === "range") || null;

  for (const room of rooms) {
    let product = byId.get(room.productId);
    if (!product) throw new Error(`Unknown product: ${room.productId}`);
    const wall = wallArea(room, config);
    const ceiling = room.includeCeiling ? ceilingArea(room) : 0;

    // Exterior walls must never get interior paint. When no priced Exterior
    // Wall product exists, the room becomes an enquiry line (no cost maths).
    if (room.type === "exterior") {
      const exterior = pricedExteriorProduct();
      if (!exterior) {
        enquiryLines.push({
          roomTitle: room.title,
          roomName: room.name,
          category: "Exterior Wall",
          area_m2: wall,
          coats: room.coats,
          colourCode: room.colourCode ?? null,
        });
        continue;
      }
      if (product.category !== "Exterior Wall") {
        product = exterior; // never fall back to interior paint
        room.productId = exterior.id;
      }
    }

    // Wall and ceiling share the room's product (and colour when chosen);
    // a room's ceiling paint is simply more of the same paint.
    addCoatArea(product, room.colourCode ?? null, wall + ceiling, room.coats);

    // A primer line only when the condition calls for it AND a priced
    // primer product exists — enquiry-only primers cannot be estimated.
    if (room.condition === "new" || room.condition === "stains") {
      const primerProduct = products.find(
        (p) => p.category === "Primer & Sealer" && p.price_status === "range",
      );
      if (primerProduct) {
        addCoatArea(primerProduct, null, wall + ceiling, 1);
      }
    }
  }

  const empty = { tins: [], totalLitres: 0, totalMin: 0, totalMax: 0 };
  const lines = [];
  let totalMin = 0;
  let totalMax = 0;
  for (const b of buckets.values()) {
    const litres = (b.coatArea / coverage) * (1 + wastage / 100);
    const combo = bestCanCombination(b.product, litres) || empty;
    lines.push({
      productId: b.product.id,
      productName: b.product.name,
      finish: b.product.finish,
      category: b.product.category,
      colourCode: b.colourCode,
      coats: b.coatsSet.size === 1 ? [...b.coatsSet][0] : "mixed",
      area_m2: b.area,
      litres,
      tins: combo.tins.map((t) => ({ litres: t.size.size_l, count: t.count })),
      costMinRm: combo.totalMin,
      costMaxRm: combo.totalMax,
      leftoverLitres: Math.max(0, combo.totalLitres - litres),
    });
    totalMin += combo.totalMin;
    totalMax += combo.totalMax;
  }

  // Enquiry lines: no cost maths, never a fake price.
  for (const e of enquiryLines) {
    lines.push({
      productId: null,
      productName: null,
      category: e.category,
      enquiry: true,
      roomTitle: e.roomTitle,
      roomName: e.roomName,
      colourCode: e.colourCode,
      coats: e.coats,
      area_m2: e.area_m2,
      litres: null,
      tins: [],
      costMinRm: NaN,
      costMaxRm: NaN,
      leftoverLitres: 0,
    });
  }

  return {
    lines,
    totalMinRm: Math.round(totalMin * 100) / 100,
    totalMaxRm: Math.round(totalMax * 100) / 100,
    hasEnquiry: enquiryLines.length > 0,
  };
}
