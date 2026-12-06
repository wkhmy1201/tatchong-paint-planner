// F5 — wall colour preview: photo loading, tap-to-fill mask, recolour.
// Canvas-only; the photo never leaves the device.

/** Downscale an image file to at most maxEdge px on its longest side. */
export async function loadImageDownscaled(file, maxEdge = 1600) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return canvas;
}

/**
 * Flood fill a mask (Uint8Array, 1 = selected) from (x, y) using CIELAB
 * distance against the seed pixel's colour, within `tolerance`.
 * Implemented in Step 3.
 */
export function floodFillMask(imageData, mask, x, y, tolerance) {
  void imageData;
  void mask;
  void x;
  void y;
  void tolerance;
}

/**
 * Recolour masked pixels: keep each pixel's original lightness relative to
 * the wall's average lightness, replace a/b with the chosen colour.
 * Implemented in Step 3.
 */
export function recolourMasked(imageData, mask, targetLab) {
  void imageData;
  void mask;
  void targetLab;
}
