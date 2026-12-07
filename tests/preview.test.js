// Tests for js/colour.js additions, js/preview.js pipeline, and the
// colour-picker scoping logic. Run with: node tests/preview.test.js
import { rgbToLab, labToRgb, hexToLab, buildLToRgbTable } from "../js/colour.js";
import { coloursForProduct } from "../js/colour-picker.js";
import {
  buildLabBuffer,
  buildEdgeMap,
  floodFillMask,
  cleanMask,
  recolourMasked,
  paintBrush,
  rebuildMask,
} from "../js/preview.js";

let failures = 0;
let checks = 0;

function check(label, condition, detail = "") {
  checks += 1;
  if (condition) {
    console.log(`  ok  ${label}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

function approx(a, b, eps = 1e-6) {
  return Math.abs(a - b) <= eps;
}

/** Build an ImageData-shaped object without a DOM. */
function makeImage(width, height, fill) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = fill(x, y);
      const i = 4 * (y * width + x);
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

// ---------- labToRgb round-trip ----------

console.log("labToRgb / hexToLab");

{
  const colours = [
    [255, 255, 255],
    [0, 0, 0],
    [200, 30, 40],
    [30, 160, 90],
    [10, 40, 200],
    [240, 230, 200],
    [128, 128, 128],
    [255, 200, 0],
  ];
  let allOk = true;
  let worst = 0;
  for (const [r, g, b] of colours) {
    const lab = rgbToLab(r, g, b);
    const back = labToRgb(lab.L, lab.a, lab.b);
    const err = Math.max(Math.abs(back.r - r), Math.abs(back.g - g), Math.abs(back.b - b));
    worst = Math.max(worst, err);
    if (err > 1) allOk = false;
  }
  check("labToRgb ∘ rgbToLab round-trips within 1 per channel", allOk, `worst error ${worst}`);
}

{
  const lab = hexToLab("#90BEE2");
  const rgb = labToRgb(lab.L, lab.a, lab.b);
  check("hexToLab + labToRgb round-trip (#90BEE2)", Math.abs(rgb.r - 0x90) <= 1 && Math.abs(rgb.g - 0xbe) <= 1 && Math.abs(rgb.b - 0xe2) <= 1, `${rgb.r},${rgb.g},${rgb.b}`);
}

{
  const table = buildLToRgbTable(0, 0);
  const { r, g, b } = { r: table[3 * 400], g: table[3 * 400 + 1], b: table[3 * 400 + 2] };
  check("L→RGB table at L=100 is near-neutral bright", r > 99 && Math.abs(r - g) <= 2 && Math.abs(g - b) <= 2, `${r},${g},${b}`);
}

// ---------- flood fill ----------

console.log("floodFillMask");

{
  // Two flat halves: left grey, right tan.
  const img = makeImage(40, 40, (x) => (x < 20 ? [180, 180, 180] : [200, 170, 120]));
  const lab = buildLabBuffer(img);
  const edges = buildEdgeMap(img);
  const mask = new Uint8Array(40 * 40);
  const result = floodFillMask(lab, edges, 40, 40, 5, 20, 12, mask);
  check("fill on tapped half succeeds", result === true);
  let left = 0;
  let right = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) (i % 40 < 20 ? left++ : right++);
  }
  check("fills only the tapped half", left > 700 && right === 0, `left ${left}, right ${right}`);
}

{
  // Fill stops at an edge line even when colours on both sides are similar.
  // A dark 3px vertical line at x=20; flat colour everywhere else.
  const img = makeImage(40, 40, (x) => (x >= 20 && x < 23 ? [40, 40, 40] : [185, 185, 185]));
  const lab = buildLabBuffer(img);
  const edges = buildEdgeMap(img);
  const mask = new Uint8Array(40 * 40);
  floodFillMask(lab, edges, 40, 40, 5, 20, 12, mask);
  let left = 0;
  let right = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) (i % 40 < 20 ? left++ : right++);
  }
  check("fill stops at the edge line", left > 700 && right === 0, `left ${left}, right ${right}`);
}

{
  // Shading-tolerant distance: horizontal lightness gradient (L 60→85),
  // same a/b, fills completely at default tolerance.
  const img = makeImage(60, 40, (x) => {
    const L = 60 + (x / 59) * 25; // 60..85
    const c = Math.round((L / 100) * 255);
    return [c, c, c];
  });
  const lab = buildLabBuffer(img);
  const edges = buildEdgeMap(img);
  const mask = new Uint8Array(60 * 40);
  const result = floodFillMask(lab, edges, 60, 40, 2, 20, 12, mask);
  let filled = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) filled++;
  check("lightness gradient fills completely at tolerance 12", result === true && filled > 0.95 * 60 * 40, `filled ${filled}/${60 * 40}`);
}

{
  // Seed on an edge pixel moves to the nearest non-edge pixel; an
  // all-edge image returns null.
  const img = makeImage(10, 10, () => [128, 128, 128]);
  const lab = buildLabBuffer(img);
  const edges = new Uint8Array(10 * 10).fill(1); // everything is an edge
  const mask = new Uint8Array(10 * 10);
  const result = floodFillMask(lab, edges, 10, 10, 5, 5, 12, mask);
  check("all-edge image → null (tap a bit further from the edge)", result === null);
}

{
  // Fill must not leak into furniture: grey wall with gentle shading and
  // noise, plus a dark textured sofa rectangle touching it. One tap on the
  // wall at tolerance 12 must paint nothing > 6 px inside the sofa — the
  // hole-search in cleanMask must not mistake part of the sofa for a small
  // enclosed hole (regression for the early-stop leak).
  let seed = 42;
  const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const W = 1280;
  const H = 960;
  const img = makeImage(W, H, (x, y) => {
    const sofa = x >= 500 && x < 1000 && y >= 500 && y < 960;
    if (sofa) {
      const n = (rand() - 0.5) * 60;
      return [60 + n, 70 + n, 110 + n];
    }
    const shade = 1 - (x / W) * 0.15;
    const n = (rand() - 0.5) * 8;
    return [200 * shade + n, 200 * shade + n, 195 * shade + n];
  });
  const lab = buildLabBuffer(img);
  const edges = buildEdgeMap(img);
  const mask = new Uint8Array(W * H);

  const start = performance.now();
  floodFillMask(lab, edges, W, H, 200, 300, 12, mask);
  const indices = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) indices.push(i);
  cleanMask(mask, edges, W, H, indices);
  const tapMs = performance.now() - start;

  let leaks = 0;
  for (let y = 506; y < H - 6; y++) {
    for (let x = 506; x < 1000 - 6; x++) {
      if (mask[y * W + x]) leaks++;
    }
  }
  check("fill + clean do not leak into the sofa (> 6 px inside)", leaks === 0, `${leaks} leaked pixels`);
  let filled = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) filled++;
  check("the wall itself is substantially filled", filled > 0.5 * W * H, `${filled} px`);
  check("tap budget stays under 150 ms with the sofa scene", tapMs < 150, `${tapMs.toFixed(1)} ms`);
}

// ---------- accumulation / brush / replay ----------

console.log("accumulation, brush, replay");

{
  const img = makeImage(40, 40, (x) => (x < 20 ? [180, 180, 180] : [200, 170, 120]));
  const lab = buildLabBuffer(img);
  const edges = buildEdgeMap(img);
  const mask = new Uint8Array(40 * 40);
  floodFillMask(lab, edges, 40, 40, 5, 20, 12, mask);
  floodFillMask(lab, edges, 40, 40, 30, 20, 12, mask);
  let left = 0;
  let right = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) (i % 40 < 20 ? left++ : right++);
  }
  check("two taps accumulate (both halves filled)", left > 700 && right > 700, `left ${left}, right ${right}`);
}

{
  // Brush erase removes pixels; replay keeps the eraser stroke.
  const img = makeImage(40, 40, () => [180, 180, 180]);
  const lab = buildLabBuffer(img);
  const edges = buildEdgeMap(img);
  const mask = new Uint8Array(40 * 40);
  floodFillMask(lab, edges, 40, 40, 20, 20, 12, mask);
  paintBrush(mask, 40, 40, 20, 20, 5, 0);
  const centre = mask[20 * 40 + 20];
  check("paintBrush erase removes the centre pixel", centre === 0, `mask=${centre}`);

  // Replay: tap then eraser stroke — the erased hole must NOT be re-filled.
  const edits = [
    { type: "tap", x: 20, y: 20 },
    { type: "stroke", points: [{ x: 20, y: 20 }], radius: 5, value: 0 },
  ];
  const { mask: replayed } = rebuildMask(img, lab, edges, edits, 12);
  check("replay does not re-fill after an eraser stroke", replayed[20 * 40 + 20] === 0, `mask=${replayed[20 * 40 + 20]}`);
}

{
  // Undo semantics: rebuild without the last edit equals popping it.
  const img = makeImage(40, 40, (x) => (x < 20 ? [180, 180, 180] : [200, 170, 120]));
  const lab = buildLabBuffer(img);
  const edges = buildEdgeMap(img);
  const edits = [
    { type: "tap", x: 5, y: 20 },
    { type: "stroke", points: [{ x: 30, y: 20 }], radius: 4, value: 1 },
    { type: "tap", x: 30, y: 20 },
  ];
  const full = rebuildMask(img, lab, edges, edits, 12);
  const withoutLast = rebuildMask(img, lab, edges, edits.slice(0, 2), 12);
  let matches = true;
  for (let i = 0; i < full.mask.length; i++) {
    if (full.mask[i] !== withoutLast.mask[i]) { matches = false; break; }
  }
  check("dropping the last edit from replay = undo", !matches, "unexpectedly identical");
}

// ---------- cleanMask: holes ----------

console.log("cleanMask");

{
  // A flat wall with a few isolated noise pixels: the fill leaves holes at
  // the noise (their colour differs), cleanMask must close them.
  const img = makeImage(50, 50, (x, y) => {
    const noisy = (x === 10 && y === 10) || (x === 30 && y === 30) || (x === 40 && y === 5);
    return noisy ? [255, 0, 0] : [180, 180, 180];
  });
  const lab = buildLabBuffer(img);
  const edges = buildEdgeMap(img);
  const mask = new Uint8Array(50 * 50);
  floodFillMask(lab, edges, 50, 50, 25, 25, 12, mask);
  const holesBefore = [10 * 50 + 10, 30 * 50 + 30, 40 * 50 + 5].filter((i) => !mask[i]).length;
  // The fill added most of the image; noise pixels stayed out.
  const indices = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) indices.push(i);
  cleanMask(mask, edges, 50, 50, indices);
  const holesAfter = [10 * 50 + 10, 30 * 50 + 30, 40 * 50 + 5].filter((i) => !mask[i]).length;
  check("noise holes exist before cleaning", holesBefore > 0, `holes ${holesBefore}`);
  check("isolated noise holes are filled after cleaning", holesAfter === 0, `holes ${holesAfter}`);
}

// ---------- recolour ----------

console.log("recolourMasked");

{
  // Two masked pixels, one darker than the other: after recolouring, the
  // darker stays darker with roughly 0.9× the original Lab separation;
  // unmasked pixels are unchanged.
  const img = makeImage(4, 1, (x) => (x === 0 ? [100, 100, 100] : [200, 200, 200]));
  const lab = buildLabBuffer(img);
  const mask = new Uint8Array(4); // pixels 0 and 1 masked
  mask[0] = 1;
  mask[1] = 1;
  const target = { L: 70, a: 5, b: -8 };
  const out = new Uint8ClampedArray(img.data);
  recolourMasked(img, lab, mask, target, out);
  const l0 = lab[0];
  const l1 = lab[3];
  const outLab0 = rgbToLab(out[0], out[1], out[2]);
  const outLab1 = rgbToLab(out[4], out[5], out[6]);
  check("darker pixel stays darker after recolour", outLab0.L < outLab1.L, `${outLab0.L} vs ${outLab1.L}`);
  const expectedDiff = 0.9 * (l1 - l0);
  check(
    "relative lightness scaled by 0.9 (in Lab)",
    Math.abs((outLab1.L - outLab0.L) - expectedDiff) < 1,
    `${outLab1.L - outLab0.L} vs ${expectedDiff.toFixed(2)}`,
  );
  check("unmasked pixels unchanged", out[4 * 2] === 200 && out[4 * 3] === 200, `${out[4 * 2]},${out[4 * 3]}`);
}

{
  // Empty mask is a no-op.
  const img = makeImage(2, 1, () => [50, 100, 150]);
  const lab = buildLabBuffer(img);
  const mask = new Uint8Array(2);
  const out = new Uint8ClampedArray(img.data);
  recolourMasked(img, lab, mask, { L: 50, a: 0, b: 0 }, out);
  check("empty mask leaves the image unchanged", out[0] === 50 && out[1] === 100 && out[2] === 150);
}

// ---------- colour-picker scopes ----------

console.log("colour-picker scopes");

{
  const colours = [
    { brand: "Dulux", code: "1", name: "A", family: "neutral", hex: "#FFFFFF" },
    { brand: "Dulux", code: "2", name: "B", family: "blue", hex: "#0000FF" },
    { brand: "Jotun", code: "3", name: "C", family: "neutral", hex: "#FF0000" },
  ];
  const product = { id: "p1", brand: "Jotun" };
  const scoped = coloursForProduct(colours, product);
  check("product scope returns only that brand", scoped.length === 1 && scoped[0].brand === "Jotun");
  check("product scope with null product returns []", coloursForProduct(colours, null).length === 0);
  const restricted = [{ ...colours[2], products: ["other-product"] }];
  check("products array restricts availability", coloursForProduct(restricted, product).length === 0);
}

// ---------- performance (3 runs, assert fastest) ----------

console.log("performance @ 1280×960");

{
  // Synthetic photo: soft gradient wall + different ceiling band.
  const W = 1280;
  const H = 960;
  const img = makeImage(W, H, (x, y) => {
    const wall = y > 200;
    const shade = 1 - (y / H) * 0.2;
    const base = wall ? 200 : 235;
    const c = Math.round(base * shade);
    return [c, Math.round(c * 0.97), Math.round(c * 0.93)];
  });

  const timeBest = (fn) => {
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const start = performance.now();
      fn();
      best = Math.min(best, performance.now() - start);
    }
    return best;
  };

  let lab;
  let edges;
  const prepMs = timeBest(() => {
    lab = buildLabBuffer(img);
    edges = buildEdgeMap(img);
  });
  check(`photo prep (lab buffer + edge map) < 300 ms`, prepMs < 300, `${prepMs.toFixed(1)} ms`);

  let mask = new Uint8Array(W * H);
  const tapMs = timeBest(() => {
    mask = new Uint8Array(W * H);
    floodFillMask(lab, edges, W, H, 640, 700, 12, mask);
    const indices = [];
    for (let i = 0; i < mask.length; i++) if (mask[i]) indices.push(i);
    cleanMask(mask, edges, W, H, indices);
    const out = new Uint8ClampedArray(img.data);
    recolourMasked(img, lab, mask, { L: 70, a: 5, b: -8 }, out);
  });
  check(`one tap (fill + clean + recolour) < 150 ms`, tapMs < 150, `${tapMs.toFixed(1)} ms`);

  const out = new Uint8ClampedArray(img.data);
  const recolourMs = timeBest(() => {
    recolourMasked(img, lab, mask, { L: 70, a: 5, b: -8 }, out);
  });
  check(`colour change (recolour only) < 100 ms`, recolourMs < 100, `${recolourMs.toFixed(1)} ms`);
}

if (failures > 0) {
  console.error(`\n${failures} of ${checks} checks failed.`);
  process.exit(1);
}
console.log(`\nAll ${checks} checks passed.`);
