// F5 — wall colour preview: pure image pipeline, no DOM.
//
// All functions work on plain { width, height, data: Uint8ClampedArray }
// objects (ImageData-shaped) so they can be unit-tested in Node. The photo
// itself is only ever handled by the browser (canvas + <img>), never sent
// anywhere.

import { rgbToLab, buildLToRgbTable } from "./colour.js";

const MAX_EDGE = 1280; // longest side of the working photo
const SOBEL_THRESHOLD = 14; // gradient magnitude on L (0–100 scale)
const HOLE_FRACTION = 0.0005; // fill enclosed holes smaller than 0.05% of pixels
const SEED_SEARCH_RADIUS = 6; // px around the tap to find a non-edge pixel

// ---------- photo loading (browser only) ----------

/**
 * Load an image file down to MAX_EDGE on its longest side.
 * Uses an <img> + object URL as the primary decoder — browsers apply EXIF
 * orientation to <img> automatically, so iPhone photos come out upright.
 * The URL is revoked after drawing. Returns an ImageData-shaped object.
 */
export async function loadImageDownscaled(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not read this image file."));
      img.src = url;
    });
    const scale = Math.min(1, MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- prep ----------

/** Lab triplets per pixel (Float32Array, 3 × pixelCount), computed once. */
export function buildLabBuffer(imageData) {
  const { width, height, data } = imageData;
  const n = width * height;
  const lab = new Float32Array(3 * n);
  for (let i = 0, j = 0; i < n; i++, j += 3) {
    const { L, a, b } = rgbToLab(data[4 * i], data[4 * i + 1], data[4 * i + 2]);
    lab[j] = L;
    lab[j + 1] = a;
    lab[j + 2] = b;
  }
  return lab;
}

/**
 * Sobel edges on lightness, after a light 3×3 blur so photo noise does not
 * create speckles. Returns a Uint8Array (1 = edge).
 */
export function buildEdgeMap(imageData) {
  const { width, height, data } = imageData;
  const n = width * height;

  // Lightness per pixel (0–255 scale, keeps the math integer-friendly).
  const lum = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    lum[i] = (data[4 * i] * 299 + data[4 * i + 1] * 587 + data[4 * i + 2] * 114) / 1000;
  }

  // 3×3 box blur.
  const blurred = new Uint8Array(n);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          sum += lum[yy * width + xx];
          count++;
        }
      }
      blurred[y * width + x] = sum / count;
    }
  }

  // Sobel on the blurred lightness.
  const edges = new Uint8Array(n);
  const at = (x, y) => blurred[y * width + x];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const gx =
        -at(x - 1, y - 1) + at(x + 1, y - 1) -
        2 * at(x - 1, y) + 2 * at(x + 1, y) -
        at(x - 1, y + 1) + at(x + 1, y + 1);
      const gy =
        -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) +
        at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
      const magnitude = Math.hypot(gx, gy);
      if (magnitude > SOBEL_THRESHOLD * 255 / 100) edges[y * width + x] = 1;
    }
  }
  return edges;
}

// ---------- flood fill ----------

/**
 * Tap a wall: fill from (x, y) into `mask` (Uint8Array, 1 = selected).
 *
 * A pixel joins the fill when its colour is within `tolerance` of the seed
 * colour — distance sqrt((0.5·ΔL)² + Δa² + Δb²), so lightness differences
 * (shading) count less than hue/chroma differences — and it is not an edge
 * pixel. The fill adds to the existing mask, so several taps accumulate.
 *
 * If the tapped pixel is an edge pixel, the nearest non-edge pixel within
 * SEED_SEARCH_RADIUS px is used; if none exists, returns null (caller shows
 * "tap a bit further from the edge").
 *
 * @returns {boolean} true when the fill added pixels, false when nothing changed
 *   (e.g. the region was already selected); null on unusable edge seeds.
 */
export function floodFillMask(labBuffer, edgeMap, width, height, x, y, tolerance, mask) {
  x = Math.round(x);
  y = Math.round(y);
  if (x < 0 || y < 0 || x >= width || y >= height) return null;

  // Move the seed off an edge pixel if needed.
  if (edgeMap[y * width + x]) {
    let found = false;
    outer: for (let r = 1; r <= SEED_SEARCH_RADIUS; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue; // ring only
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
          if (!edgeMap[yy * width + xx] && !mask[yy * width + xx]) {
            x = xx;
            y = yy;
            found = true;
            break outer;
          }
        }
      }
    }
    if (!found) return null;
  }

  // Seed colour: average Lab of the 5×5 non-edge neighbourhood.
  let sl = 0;
  let sa = 0;
  let sb = 0;
  let sc = 0;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
      const idx = yy * width + xx;
      if (edgeMap[idx]) continue;
      sl += labBuffer[3 * idx];
      sa += labBuffer[3 * idx + 1];
      sb += labBuffer[3 * idx + 2];
      sc++;
    }
  }
  if (sc === 0) return null;
  sl /= sc;
  sa /= sc;
  sb /= sc;

  const tolSq = tolerance * tolerance;
  const added = [];
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const visited = new Uint8Array(width * height); // this fill's visited set
  const start = y * width + x;
  queue[tail++] = start;
  visited[start] = 1;

  let anyAdded = false;
  while (head < tail) {
    const idx = queue[head++];
    const j = 3 * idx;
    const dl = labBuffer[j] - sl;
    const da = labBuffer[j + 1] - sa;
    const db = labBuffer[j + 2] - sb;
    const distSq = 0.25 * dl * dl + da * da + db * db;
    if (distSq > tolSq) continue;
    if (!mask[idx]) {
      mask[idx] = 1;
      added.push(idx);
      anyAdded = true;
    }

    const px = idx % width;
    const py = (idx - px) / width;
    const push = (xx, yy) => {
      if (xx < 0 || yy < 0 || xx >= width || yy >= height) return;
      const ni = yy * width + xx;
      if (visited[ni] || edgeMap[ni]) return;
      visited[ni] = 1;
      queue[tail++] = ni;
    };
    push(px + 1, py);
    push(px - 1, py);
    push(px, py + 1);
    push(px, py - 1);
  }
  return anyAdded || added.length > 0;
}

/**
 * Clean one fill's region: grow the filled pixels 1–2 px into adjacent edge
 * pixels (so wall/ceiling seams and furniture outlines are covered), then
 * fill small enclosed holes (< 0.05% of the image) inside the region.
 * Called per-tap only — never after later eraser strokes, so manual fixes
 * are never re-filled.
 *
 * @param {number[]} indices the pixels added by the tap (indices into the mask)
 */
export function cleanMask(mask, edgeMap, width, height, indices) {
  if (!indices || indices.length === 0) return;

  // Grow: 1–2 dilation passes over edge pixels adjacent to filled ones.
  const region = new Uint8Array(width * height);
  for (const idx of indices) region[idx] = 1;

  let frontier = indices;
  for (let pass = 0; pass < 2; pass++) {
    const next = [];
    for (const idx of frontier) {
      const px = idx % width;
      const py = (idx - px) / width;
      const tryGrow = (xx, yy) => {
        if (xx < 0 || yy < 0 || xx >= width || yy >= height) return;
        const ni = yy * width + xx;
        if (region[ni]) return;
        region[ni] = 1;
        mask[ni] = 1;
        next.push(ni);
      };
      tryGrow(px + 1, py);
      tryGrow(px - 1, py);
      tryGrow(px, py + 1);
      tryGrow(px, py - 1);
    }
    frontier = next;
    if (frontier.length === 0) break;
  }

  // Fill small enclosed holes inside the region: connected components of
  // unfilled pixels whose perimeter is fully surrounded by region pixels.
  // Scan from every filled pixel (including grown ones) so holes adjacent
  // to the dilated ring are found too.
  const maxHoleSize = Math.max(1, Math.floor(width * height * HOLE_FRACTION));
  const seen = new Uint8Array(width * height);
  for (let idx = 0; idx < region.length; idx++) {
    if (region[idx] !== 1) continue;
    // Scan for hole seeds among unfilled pixels adjacent to the region.
    const px = idx % width;
    const py = (idx - px) / width;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const hx = px + dx;
      const hy = py + dy;
      if (hx < 0 || hy < 0 || hx >= width || hy >= height) continue;
      const hIdx = hy * width + hx;
      if (mask[hIdx] === 1 || seen[hIdx]) continue;
      // BFS this unfilled component. Walk the WHOLE component even when it
      // grows past maxHoleSize: stopping early would leave part of it
      // unseen, and a later scan would mistake the leftover for a small
      // enclosed hole and fill it. Oversized components are marked seen
      // and left unfilled.
      const component = [];
      let enclosed = true;
      let tooBig = false;
      const holeQueue = [hIdx];
      seen[hIdx] = 1;
      while (holeQueue.length > 0) {
        const ci = holeQueue.pop();
        component.push(ci);
        if (component.length > maxHoleSize) {
          tooBig = true;
          // Keep walking: mark the rest seen so it is never re-examined.
        }
        const cx = ci % width;
        const cy = (ci - cx) / width;
        const check = (xx, yy) => {
          if (xx < 0 || yy < 0 || xx >= width || yy >= height) {
            enclosed = false;
            return;
          }
          const ni = yy * width + xx;
          if (mask[ni] === 1 || seen[ni]) return;
          seen[ni] = 1;
          holeQueue.push(ni);
        };
        check(cx + 1, cy);
        check(cx - 1, cy);
        check(cx, cy + 1);
        check(cx, cy - 1);
      }
      if (enclosed && !tooBig && component.length <= maxHoleSize) {
        for (const ci of component) mask[ci] = 1;
      }
    }
  }
}

/**
 * Grow-during-fill helper not needed separately; cleanMask covers growth.
 */

// ---------- recolour ----------

/**
 * Recolour masked pixels, keeping the original shading.
 * L_new = targetL + (L_pixel − meanL_of_masked) × 0.9, clamped to 0–100.
 * a/b come from the target colour. Unmasked pixels are copied from source.
 * Writes into `out` (a copy of source's raw data is expected).
 */
export function recolourMasked(source, labBuffer, mask, targetLab, out) {
  const n = mask.length;
  const src = source.data;

  let meanL = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (mask[i]) {
      meanL += labBuffer[3 * i];
      count++;
    }
  }
  if (count === 0) return;
  meanL /= count;

  const table = buildLToRgbTable(targetLab.a, targetLab.b);
  for (let i = 0; i < n; i++) {
    if (mask[i]) {
      const L = Math.min(100, Math.max(0, targetLab.L + (labBuffer[3 * i] - meanL) * 0.9));
      const ti = Math.min(400, Math.max(0, Math.round(L * 4))) * 3;
      out[4 * i] = table[ti];
      out[4 * i + 1] = table[ti + 1];
      out[4 * i + 2] = table[ti + 2];
    } else {
      const j = 4 * i;
      out[j] = src[j];
      out[j + 1] = src[j + 1];
      out[j + 2] = src[j + 2];
    }
  }
}

// ---------- brush ----------

/** Set a disc of mask pixels around (x, y) to `value` (1 = add, 0 = erase). */
export function paintBrush(mask, width, height, x, y, radius, value) {
  const r2 = radius * radius;
  const x0 = Math.max(0, Math.floor(x - radius));
  const x1 = Math.min(width - 1, Math.ceil(x + radius));
  const y0 = Math.max(0, Math.floor(y - radius));
  const y1 = Math.min(height - 1, Math.ceil(y + radius));
  for (let yy = y0; yy <= y1; yy++) {
    for (let xx = x0; xx <= x1; xx++) {
      const dx = xx - x;
      const dy = yy - y;
      if (dx * dx + dy * dy <= r2) {
        mask[yy * width + xx] = value;
      }
    }
  }
}

// ---------- edit history / replay ----------

/**
 * Rebuild the mask by replaying the ordered edit list.
 * Edits: { type: "tap", x, y } and { type: "stroke", points: [{x, y}], radius, value }.
 * Coordinates are canvas pixels. cleanMask runs right after each tap only,
 * so later eraser strokes are never re-filled.
 *
 * @returns {{ mask: Uint8Array, tapIndices: number[][] }} the mask and, per tap,
 *   the pixel indices that tap added (for tests/diagnostics)
 */
export function rebuildMask(imageData, labBuffer, edgeMap, edits, tolerance) {
  const { width, height } = imageData;
  const mask = new Uint8Array(width * height);
  const tapIndices = [];

  for (const edit of edits) {
    if (edit.type === "tap") {
      const indices = [];
      const before = Uint8Array.from(mask);
      const result = floodFillMask(labBuffer, edgeMap, width, height, edit.x, edit.y, tolerance, mask);
      if (result) {
        for (let i = 0; i < mask.length; i++) {
          if (mask[i] && !before[i]) indices.push(i);
        }
        cleanMask(mask, edgeMap, width, height, indices);
      }
      tapIndices.push(indices);
    } else if (edit.type === "stroke") {
      for (const p of edit.points) {
        paintBrush(mask, width, height, p.x, p.y, edit.radius, edit.value);
      }
    }
  }
  return { mask, tapIndices };
}
