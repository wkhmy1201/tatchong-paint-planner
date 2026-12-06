// F1–F4 pure calculation functions (room areas, litres, tin combinations).
// Kept free of DOM access so they can be unit-tested in Node.

/**
 * Wall area of a room in m².
 * area = 2 × (L + W) × H − doors × doorArea − windows × windowArea
 */
export function wallArea(room, config) {
  const doorArea = config.door_area_m2 ?? 1.9;
  const windowArea = config.window_area_m2 ?? 1.5;
  return (
    2 * (room.length + room.width) * room.height -
    room.doors * doorArea -
    room.windows * windowArea
  );
}

/** Ceiling area of a room in m² (L × W). */
export function ceilingArea(room) {
  return room.length * room.width;
}

/**
 * Paint litres needed for an area.
 * litres = area × coats ÷ coverage × (1 + wastage%)
 */
export function litresNeeded(area, coats, coverage, wastagePercent) {
  return (area * coats / coverage) * (1 + wastagePercent / 100);
}

/**
 * Cheapest combination of tin sizes whose total litres ≥ requiredLitres.
 * Tie-break: least leftover litres, then fewest tins.
 * Returns { tins: [{litres, count}], totalLitres, totalPriceRm, leftoverLitres }
 * or null if the requirement cannot be met.
 */
export function bestTinCombination(product, requiredLitres) {
  // Implemented in Step 2 with an exhaustive search.
  void product;
  void requiredLitres;
  return null;
}
