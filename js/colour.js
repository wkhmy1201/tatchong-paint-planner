// Colour maths: RGB ↔ CIELAB, CIEDE2000, and lookup tables for speed.
// Used by the wall preview (F5) recolour and tolerance logic.

// 256-entry lookup table: sRGB 0–255 → linear RGB 0–1.
const SRGB_TO_LINEAR = new Float64Array(256);
for (let i = 0; i < 256; i++) {
  const s = i / 255;
  SRGB_TO_LINEAR[i] = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** sRGB 0–255 → linear RGB 0–1 (table-backed). */
export function srgbToLinear(c) {
  return SRGB_TO_LINEAR[c];
}

/** Linear RGB 0–1 → sRGB 0–255. */
export function linearToSrgb(c) {
  const v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.min(255, Math.max(0, Math.round(v * 255)));
}

/** RGB (0–255) → CIELAB (D65). */
export function rgbToLab(r, g, b) {
  const rl = SRGB_TO_LINEAR[r];
  const gl = SRGB_TO_LINEAR[g];
  const bl = SRGB_TO_LINEAR[b];

  // Linear sRGB → XYZ (D65)
  const x = (rl * 0.4124 + gl * 0.3576 + bl * 0.1805) / 0.95047;
  const y = rl * 0.2126 + gl * 0.7152 + bl * 0.0722;
  const z = (rl * 0.0193 + gl * 0.1192 + bl * 0.9505) / 1.08883;

  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  };
}

/** CIELAB (D65) → RGB (0–255), the inverse of rgbToLab; channels clamped. */
export function labToRgb(L, a, b) {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;

  const finv = (t) => (t * t * t > 0.008856 ? t * t * t : (t - 16 / 116) / 7.787);
  const x = finv(fx) * 0.95047;
  const y = finv(fy);
  const z = finv(fz) * 1.08883;

  const rl = x * 3.2406 - y * 1.5372 - z * 0.4986;
  const gl = -x * 0.9689 + y * 1.8758 + z * 0.0415;
  const bl = x * 0.0557 - y * 0.2040 + z * 1.0570;

  return { r: linearToSrgb(rl), g: linearToSrgb(gl), b: linearToSrgb(bl) };
}

/** "#RRGGBB" → CIELAB. */
export function hexToLab(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return rgbToLab(r, g, b);
}

/**
 * Lookup table of L (0–100 in 0.25 steps) → packed RGB for one fixed
 * (a, b). Recolouring a whole photo then costs one table lookup per pixel
 * instead of a full labToRgb conversion.
 * @returns {Uint8Array} length 3 × 401, rgb triples indexed by round(L × 4)
 */
export function buildLToRgbTable(a, b) {
  const table = new Uint8Array(3 * 401);
  for (let i = 0; i <= 400; i++) {
    const { r, g, b: bb } = labToRgb(i / 4, a, b);
    table[3 * i] = r;
    table[3 * i + 1] = g;
    table[3 * i + 2] = bb;
  }
  return table;
}

/** "#RRGGBB" → {r, g, b} (0–255). */
export function hexToRgb(hex) {
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

/**
 * Relative luminance Y (0–1) from CIELAB L — the inverse of the f() branch
 * used in rgbToLab's XYZ → Lab step.
 */
export function labLToY(L) {
  return L > 8 ? Math.pow((L + 16) / 116, 3) : L / 903.3;
}

/**
 * Shading table for realistic recolouring: real paint keeps its hue and
 * saturation in light and shade, only the amount of light changes. So each
 * target channel is scaled by the pixel's luminance relative to the
 * reference (median) luminance — multiplicative shading in linear light,
 * capped at 3× so highlights roll off instead of clipping to pure colour.
 *
 * A pixel at the reference brightness shows exactly the chosen swatch.
 *
 * @param {{r:number,g:number,b:number}} targetRgb the swatch's sRGB colour
 * @param {number} Lref reference Lab L (the masked median)
 * @returns {Uint8Array} 401 sRGB triples, indexed by round(L × 4)
 */
export function buildShadingTable(targetRgb, Lref) {
  const Yref = Math.max(labLToY(Lref), 0.01);
  const tr = srgbToLinear(targetRgb.r);
  const tg = srgbToLinear(targetRgb.g);
  const tb = srgbToLinear(targetRgb.b);
  const table = new Uint8Array(3 * 401);
  for (let i = 0; i <= 400; i++) {
    const scale = Math.min(labLToY(i / 4) / Yref, 3);
    table[3 * i] = linearToSrgb(tr * scale);
    table[3 * i + 1] = linearToSrgb(tg * scale);
    table[3 * i + 2] = linearToSrgb(tb * scale);
  }
  return table;
}

/** CIEDE2000 colour difference between two CIELAB colours. */
export function deltaE2000(lab1, lab2) {
  const { L: L1, a: a1, b: b1 } = lab1;
  const { L: L2, a: a2, b: b2 } = lab2;

  const kL = 1;
  const kC = 1;
  const kH = 1;

  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;

  const Cbar7 = Math.pow(Cbar, 7);
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));

  const a1p = a1 * (1 + G);
  const a2p = a2 * (1 + G);
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);

  const h1p = b1 === 0 && a1p === 0 ? 0 : hueAngle(a1p, b1);
  const h2p = b2 === 0 && a2p === 0 ? 0 : hueAngle(a2p, b2);

  const dLp = L2 - L1;
  const dCp = C2p - C1p;

  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp * Math.PI) / 360);

  const Lbarp = (L1 + L2) / 2;
  const Cbarp = (C1p + C2p) / 2;

  let hbarp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) > 180) {
      if (h1p + h2p < 360) hbarp = (h1p + h2p + 360) / 2;
      else hbarp = (h1p + h2p - 360) / 2;
    } else {
      hbarp = (h1p + h2p) / 2;
    }
  }

  const T =
    1 -
    0.17 * Math.cos((hbarp - 30) * Math.PI / 180) +
    0.24 * Math.cos(2 * hbarp * Math.PI / 180) +
    0.32 * Math.cos((3 * hbarp + 6) * Math.PI / 180) -
    0.20 * Math.cos((4 * hbarp - 63) * Math.PI / 180);

  const dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
  const Cbarp7 = Math.pow(Cbarp, 7);
  const RC = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + Math.pow(25, 7)));
  const SL = 1 + (0.015 * Math.pow(Lbarp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbarp - 50, 2));
  const SC = 1 + 0.045 * Cbarp;
  const SH = 1 + 0.015 * Cbarp * T;
  const RT = -Math.sin(2 * dTheta * Math.PI / 180) * RC;

  return Math.sqrt(
    Math.pow(dLp / (kL * SL), 2) +
      Math.pow(dCp / (kC * SC), 2) +
      Math.pow(dHp / (kH * SH), 2) +
      RT * (dCp / (kC * SC)) * (dHp / (kH * SH)),
  );
}

function hueAngle(a, b) {
  let h = (Math.atan2(b, a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return h;
}
