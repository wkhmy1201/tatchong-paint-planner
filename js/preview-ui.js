// F5 — wall colour preview UI. All work happens in the browser on canvas;
// the photo is never uploaded, fetched, or stored.
//
// Rendering model: two stacked canvases inside a wrapper. The bottom canvas
// shows the original photo; the top canvas shows the recoloured result and
// is revealed via CSS clip-path, so dragging the divider never recomputes
// pixels. Pointer listeners attach to the wrapper (clip-path also clips
// hit-testing on the canvases themselves).

import { createColourPicker, colourKey } from "./colour-picker.js";
import { hexToRgb } from "./colour.js";
import {
  loadImageDownscaled,
  buildLabBuffer,
  buildEdgeMap,
  buildAlpha,
  buildLighting,
  floodFillMask,
  cleanMask,
  recolourMasked,
  paintBrush,
  rebuildMask,
} from "./preview.js";

const DEFAULT_TOLERANCE = 12;
const TAP_SLOP_PX = 10; // pointer must move less than this to count as a tap

export function initWallPreview({ colours, shopName = "Tatchong Hardware" }) {
  const section = document.getElementById("wall-preview");
  if (!section) return;

  const els = {
    status: section.querySelector("[data-role='preview-status']"),
    message: section.querySelector("[data-role='preview-message']"),
    photoLoadStatus: section.querySelector("[data-role='photo-load-status']"),
    privacy: section.querySelector("[data-role='preview-privacy']"),
    wrapper: section.querySelector("[data-role='canvas-wrapper']"),
    canvasBase: section.querySelector("[data-role='canvas-base']"),
    canvasTop: section.querySelector("[data-role='canvas-top']"),
    divider: section.querySelector("[data-role='divider']"),
    dividerHandle: section.querySelector("[data-role='divider-handle']"),
    holdOriginal: section.querySelector("[data-role='hold-original']"),
    takePhoto: section.querySelector("[data-role='take-photo']"),
    pickPhoto: section.querySelector("[data-role='pick-photo']"),
    fileCamera: section.querySelector("[data-role='file-camera']"),
    fileGallery: section.querySelector("[data-role='file-gallery']"),
    pickerHost: section.querySelector("[data-role='preview-picker']"),
    modeTap: section.querySelector("[data-role='mode-tap']"),
    modeBrush: section.querySelector("[data-role='mode-brush']"),
    modeEraser: section.querySelector("[data-role='mode-eraser']"),
    brushSize: section.querySelector("[data-role='brush-size']"),
    brushRow: section.querySelector("[data-role='brush-row']"),
    tolerance: section.querySelector("[data-role='tolerance']"),
    toleranceValue: section.querySelector("[data-role='tolerance-value']"),
    undo: section.querySelector("[data-role='undo']"),
    clear: section.querySelector("[data-role='clear']"),
    save: section.querySelector("[data-role='save']"),
    currentColour: section.querySelector("[data-role='current-colour']"),
    currentColourSwatch: section.querySelector("[data-role='current-colour-swatch']"),
    currentColourLabel: section.querySelector("[data-role='current-colour-label']"),
  };

  const state = {
    photo: null, // { width, height, data }
    labBuffer: null,
    edgeMap: null,
    edits: [], // ordered: taps {type,x,y} and strokes {type,points,radius,value}
    mask: null,
    alpha: null, // soft-edge alpha, recomputed only when the mask changes
    lighting: null, // lighting analysis, likewise mask-change only
    target: null, // colour object
    targetRgb: null,
    tolerance: DEFAULT_TOLERANCE,
    mode: "tap",
    brushRadius: 24,
    resultData: null, // Uint8ClampedArray of the recoloured image
    dividerX: 0, // 0..1, 0 = full result
    holdTimer: null,
    messageTimer: null,
    toleranceTimer: null,
    rafPending: false,
  };

  let picker = null;

  // ---------- messages / status ----------

  function showMessage(text, durationMs = 0) {
    els.message.textContent = text;
    els.message.hidden = false;
    if (state.messageTimer) clearTimeout(state.messageTimer);
    if (durationMs > 0) {
      state.messageTimer = setTimeout(() => {
        els.message.hidden = true;
      }, durationMs);
    }
  }

  function hideMessage() {
    if (state.messageTimer) clearTimeout(state.messageTimer);
    els.message.hidden = true;
  }

  // ---------- photo loading ----------

  /** Load feedback lives outside the hidden stage so it is always visible. */
  function setLoadStatus(text, isError) {
    els.photoLoadStatus.hidden = !text;
    els.photoLoadStatus.textContent = text || "";
    els.photoLoadStatus.classList.toggle("is-error", Boolean(isError));
  }

  async function loadPhoto(file) {
    if (!file || !file.type.startsWith("image/")) {
      setLoadStatus("That file is not an image. Please choose a photo.", true);
      return;
    }
    setLoadStatus("Loading photo…", false);
    hideMessage();
    try {
      const photo = await loadImageDownscaled(file);
      state.photo = photo;
      state.labBuffer = buildLabBuffer(photo);
      state.edgeMap = buildEdgeMap(photo);
      state.edits = [];
      state.mask = new Uint8Array(photo.width * photo.height);
      state.alpha = new Uint8Array(photo.width * photo.height);
      state.lighting = null;
      state.resultData = new Uint8ClampedArray(photo.data);
      // Unhide before setupCanvases/resetDivider: the handle needs a
      // non-zero wrapper width to position itself.
      const stage = els.wrapper.closest("[data-role='preview-stage']");
      if (stage) stage.hidden = false;
      els.divider.hidden = false;
      els.dividerHandle.hidden = false;
      setupCanvases();
      resetDivider();
      drawResult();
      setLoadStatus("", false);
      showMessage("Choose a colour, then tap the wall you want to paint.", 4000);
    } catch (error) {
      setLoadStatus(
        "Could not open this photo. If it is an iPhone HEIC photo, open this page on the iPhone itself, or choose a JPG or PNG.",
        true,
      );
    }
  }

  function setupCanvases() {
    const { width, height } = state.photo;
    for (const canvas of [els.canvasBase, els.canvasTop]) {
      canvas.width = width;
      canvas.height = height;
    }
    const baseCtx = els.canvasBase.getContext("2d");
    baseCtx.putImageData(new ImageData(new Uint8ClampedArray(state.photo.data), width, height), 0, 0);
    // Box always matches the photo's aspect: when the 70vh height cap
    // binds, shrink the width instead of stretching the canvas.
    els.wrapper.style.aspectRatio = `${width} / ${height}`;
    els.wrapper.style.maxWidth = `calc(70vh * ${width} / ${height})`;
    els.wrapper.style.marginInline = "auto";
  }

  // ---------- mask pipeline ----------

  /** Recompute the soft-edge alpha — cheap (~8 ms), safe every frame. */
  function refreshAlpha() {
    if (!state.photo) return;
    state.alpha = buildAlpha(state.mask, state.photo.width, state.photo.height);
  }

  /**
   * Recompute the lighting analysis (~75 ms at 1280×960). Only on mask
   * changes that settle: taps, undo, clear, tolerance replays and stroke
   * end — never mid-stroke (Brush/Eraser would stutter) and never on a
   * colour-only change.
   */
  function refreshLighting() {
    if (!state.photo) return;
    state.lighting = buildLighting(state.labBuffer, state.mask, state.photo.width, state.photo.height);
  }

  function drawResult() {
    if (!state.photo) return;
    state.resultData = new Uint8ClampedArray(state.photo.data);
    if (state.target && state.targetRgb) {
      recolourMasked(state.photo, state.labBuffer, state.mask, state.targetRgb, state.resultData, state.alpha, state.lighting);
    }
    const ctx = els.canvasTop.getContext("2d");
    ctx.putImageData(new ImageData(state.resultData, state.photo.width, state.photo.height), 0, 0);
  }

  function replayEdits() {
    if (!state.photo) return;
    const { mask } = rebuildMask(state.photo, state.labBuffer, state.edgeMap, state.edits, state.tolerance);
    state.mask = mask;
    refreshAlpha();
    refreshLighting();
    drawResult();
  }

  // ---------- pointer handling (on the wrapper) ----------

  function pointerToCanvas(e) {
    const rect = els.wrapper.getBoundingClientRect();
    const scaleX = (els.canvasTop.width / rect.width) || 1;
    const scaleY = (els.canvasTop.height / rect.height) || 1;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  let drawing = false;
  let strokePoints = null;
  let strokeRadius = 0;
  let strokeValue = 1;
  let downPoint = null;
  let cancelled = false;

  els.wrapper.addEventListener("pointerdown", (e) => {
    if (!state.photo) return;
    if (e.target.closest('[data-role="divider"]')) return; // handle drag, never a tap
    const p = pointerToCanvas(e);
    downPoint = { ...p, clientX: e.clientX, clientY: e.clientY };
    cancelled = false;

    if (state.mode === "tap") {
      // Nothing yet — the tap registers on pointerup if it didn't move.
      return;
    }
    // Brush / eraser: capture radius and value for the whole stroke.
    e.preventDefault();
    els.wrapper.setPointerCapture(e.pointerId);
    drawing = true;
    strokePoints = [p];
    strokeRadius = state.brushRadius;
    strokeValue = state.mode === "brush" ? 1 : 0;
    paintBrush(state.mask, state.photo.width, state.photo.height, p.x, p.y, strokeRadius, strokeValue);
    scheduleDrawResult();
  });

  els.wrapper.addEventListener("pointermove", (e) => {
    if (!drawing || !state.photo) return;
    const p = pointerToCanvas(e);
    strokePoints.push(p);
    paintBrush(state.mask, state.photo.width, state.photo.height, p.x, p.y, strokeRadius, strokeValue);
    scheduleDrawResult();
  });

  function finishStroke() {
    if (!drawing) return;
    drawing = false;
    // Record the stroke so tolerance replays and Undo keep it.
    if (strokePoints && strokePoints.length > 0) {
      state.edits.push({ type: "stroke", points: strokePoints, radius: strokeRadius, value: strokeValue });
      if (!state.target) {
        showMessage("Now choose a colour to see it on your wall.", 3000);
      }
    }
    strokePoints = null;
    // The stroke changed the mask: rebuild the soft edges AND, once, the
    // lighting (mid-stroke frames only rebuilt the cheap alpha).
    refreshAlpha();
    refreshLighting();
    drawResult();
  }

  els.wrapper.addEventListener("pointerup", (e) => {
    const wasDrawing = drawing;
    const strokeEvent = e;
    finishStroke();
    if (wasDrawing) {
      try {
        els.wrapper.releasePointerCapture(strokeEvent.pointerId);
      } catch { /* already released */ }
    }
    if (!state.photo || cancelled) {
      downPoint = null;
      return;
    }

    if (state.mode === "tap" && downPoint) {
      const moved = Math.hypot(e.clientX - downPoint.clientX, e.clientY - downPoint.clientY);
      downPoint = null;
      if (moved >= TAP_SLOP_PX) return; // a drag, not a tap
      const p = pointerToCanvas(e);
      handleTap(p.x, p.y);
      return;
    }
    downPoint = null;
  });

  els.wrapper.addEventListener("pointercancel", (e) => {
    cancelled = true;
    finishStroke();
    try {
      els.wrapper.releasePointerCapture(e.pointerId);
    } catch { /* already released */ }
    downPoint = null;
  });

  function handleTap(x, y) {
    const before = Uint8Array.from(state.mask);
    const result = floodFillMask(state.labBuffer, state.edgeMap, state.photo.width, state.photo.height, x, y, state.tolerance, state.mask);
    if (result === null) {
      showMessage("Tap a bit further from the edge", 3000);
      return;
    }
    if (result !== true) {
      // false: the fill added nothing (already selected / out of range);
      // null: bad seed. Neither is worth an undo step.
      return;
    }
    const indices = [];
    for (let i = 0; i < state.mask.length; i++) {
      if (state.mask[i] && !before[i]) indices.push(i);
    }
    cleanMask(state.mask, state.edgeMap, state.photo.width, state.photo.height, indices);
    state.edits.push({ type: "tap", x, y });
    refreshAlpha();
    refreshLighting();
    if (!state.target) {
      showMessage("Now choose a colour to see it on your wall.", 3000);
    }
    drawResult();
  }

  // rAF-throttled redraw while brushing. The mask changes mid-stroke, so
  // each frame rebuilds only the cheap alpha (~8 ms); the lighting is
  // rebuilt once when the stroke finishes.
  function scheduleDrawResult() {
    if (state.rafPending) return;
    state.rafPending = true;
    requestAnimationFrame(() => {
      state.rafPending = false;
      if (drawing) refreshAlpha();
      drawResult();
    });
  }

  // ---------- divider (before/after) ----------

  /** Left-most divider fraction: keeps the 44px handle ≥ 24px off the edge. */
  function minFraction() {
    const width = els.wrapper.getBoundingClientRect().width;
    if (!width || Number.isNaN(width)) return 0;
    return Math.min(0.5, 46 / width);
  }

  function resetDivider() {
    setDivider(minFraction());
  }

  function setDivider(fraction) {
    // Clamp the fraction itself so the line and the round handle always sit
    // exactly together and the handle's touch area stays ≥ 24px from both
    // wrapper edges (also avoids the iOS edge-swipe back gesture).
    const width = els.wrapper.getBoundingClientRect().width;
    if (width > 0) {
      const lo = 46 / width;
      const hi = 1 - 46 / width;
      fraction = Math.min(hi, Math.max(lo, fraction));
    }
    state.dividerX = Math.min(1, Math.max(0, fraction));
    // Original LEFT of the divider, result RIGHT: clip the result canvas
    // from the left up to the boundary.
    els.canvasTop.style.clipPath = `inset(0 0 0 ${state.dividerX * 100}%)`;
    positionHandle();
  }

  function positionHandle() {
    // The white line and the handle share one position: dividerX × width.
    const rect = els.wrapper.getBoundingClientRect();
    if (rect.width === 0) return;
    els.divider.style.left = `${state.dividerX * rect.width}px`;
    els.divider.dataset.fraction = String(state.dividerX);
  }

  let draggingDivider = false;

  els.dividerHandle.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    draggingDivider = true;
    els.dividerHandle.setPointerCapture(e.pointerId);
  });

  els.dividerHandle.addEventListener("pointermove", (e) => {
    if (!draggingDivider) return;
    const rect = els.wrapper.getBoundingClientRect();
    const fraction = (e.clientX - rect.left) / rect.width;
    setDivider(fraction);
  });

  const endDividerDrag = (e) => {
    if (!draggingDivider) return;
    draggingDivider = false;
    try {
      els.dividerHandle.releasePointerCapture(e.pointerId);
    } catch { /* already released */ }
  };
  els.dividerHandle.addEventListener("pointerup", endDividerDrag);
  els.dividerHandle.addEventListener("pointercancel", endDividerDrag);

  // Hold to see original: hide the top canvas while held.
  const showOriginal = (show) => {
    els.canvasTop.style.visibility = show ? "hidden" : "visible";
  };
  els.holdOriginal.addEventListener("pointerdown", () => showOriginal(true));
  els.holdOriginal.addEventListener("pointerup", () => showOriginal(false));
  els.holdOriginal.addEventListener("pointercancel", () => showOriginal(false));
  els.holdOriginal.addEventListener("pointerleave", () => showOriginal(false));
  els.holdOriginal.addEventListener("keydown", (e) => {
    if (e.key === " " || e.key === "Enter") showOriginal(true);
  });
  els.holdOriginal.addEventListener("keyup", () => showOriginal(false));

  // ---------- photo inputs ----------

  els.fileCamera.addEventListener("change", (e) => {
    loadPhoto(e.target.files[0]);
    e.target.value = ""; // same photo can be picked again
  });
  els.fileGallery.addEventListener("change", (e) => {
    loadPhoto(e.target.files[0]);
    e.target.value = "";
  });
  els.takePhoto.addEventListener("click", () => els.fileCamera.click());
  els.pickPhoto.addEventListener("click", () => els.fileGallery.click());

  // ---------- colour picker (all colours) ----------

  picker = createColourPicker(els.pickerHost, {
    allColours: colours,
    scope: "all",
    selected: "",
    onSelect: (colour) => {
      state.target = colour;
      state.targetRgb = colour ? hexToRgb(colour.hex) : null;
      updateCurrentColourLine();
      // Colour change only: the mask and its soft-edge alpha are unchanged.
      drawResult();
    },
  });

  /** The chosen colour stays visible while the customer scrolls the photo. */
  function updateCurrentColourLine() {
    if (state.target) {
      els.currentColourSwatch.style.backgroundColor = state.target.hex;
      els.currentColourLabel.textContent = `${state.target.brand} ${state.target.code} ${state.target.name}`;
      els.currentColour.hidden = false;
    } else {
      els.currentColour.hidden = true;
    }
  }

  // ---------- modes ----------

  function setMode(mode) {
    state.mode = mode;
    els.modeTap.setAttribute("aria-pressed", mode === "tap" ? "true" : "false");
    els.modeBrush.setAttribute("aria-pressed", mode === "brush" ? "true" : "false");
    els.modeEraser.setAttribute("aria-pressed", mode === "eraser" ? "true" : "false");
    // Tap mode keeps vertical page scrolling; brush modes capture the touch.
    els.wrapper.style.touchAction = mode === "tap" ? "pan-y" : "none";
    els.brushRow.hidden = mode === "tap";
  }

  els.modeTap.addEventListener("click", () => setMode("tap"));
  els.modeBrush.addEventListener("click", () => setMode("brush"));
  els.modeEraser.addEventListener("click", () => setMode("eraser"));
  setMode("tap");

  els.brushSize.addEventListener("input", (e) => {
    state.brushRadius = Number(e.target.value);
    const label = els.brushSize.parentElement.querySelector("#brush-size-value");
    if (label) label.textContent = e.target.value;
  });

  // ---------- tolerance (debounced replay) ----------

  els.tolerance.addEventListener("input", (e) => {
    state.tolerance = Number(e.target.value);
    els.toleranceValue.textContent = String(state.tolerance);
    if (state.toleranceTimer) clearTimeout(state.toleranceTimer);
    state.toleranceTimer = setTimeout(() => {
      if (state.photo && state.edits.length > 0) replayEdits();
    }, 150);
  });
  els.tolerance.addEventListener("change", (e) => {
    if (state.toleranceTimer) clearTimeout(state.toleranceTimer);
    state.tolerance = Number(e.target.value);
    if (state.photo && state.edits.length > 0) replayEdits();
  });
  els.toleranceValue.textContent = String(DEFAULT_TOLERANCE);

  // ---------- undo / clear ----------

  els.undo.addEventListener("click", () => {
    if (state.edits.length === 0 || !state.photo) return;
    state.edits.pop();
    replayEdits();
  });

  els.clear.addEventListener("click", () => {
    if (!state.photo) return;
    state.edits = [];
    state.mask = new Uint8Array(state.photo.width * state.photo.height);
    refreshAlpha();
    refreshLighting();
    drawResult();
  });

  // ---------- save (full recoloured image + colour strip) ----------

  /**
   * Build the export canvas: the recoloured photo, and — when a colour is
   * chosen — a white bottom strip (~6% of the height, ≥ 48 px) with a
   * swatch square, "Brand Code Name" and the shop name.
   */
  function buildExportCanvas() {
    const { width, height } = state.photo;
    const stripHeight = state.target
      ? Math.max(48, Math.round(height * 0.06))
      : 0;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height + stripHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(els.canvasTop, 0, 0);

    if (state.target && stripHeight > 0) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, height, width, stripHeight);
      ctx.fillStyle = "#2b2b28";

      // Swatch square, then text, sized to the strip.
      const swatchSize = Math.round(stripHeight * 0.6);
      const padding = Math.round(stripHeight * 0.2);
      const swatchY = height + Math.round((stripHeight - swatchSize) / 2);
      ctx.fillStyle = state.target.hex;
      ctx.fillRect(padding, swatchY, swatchSize, swatchSize);
      ctx.strokeStyle = "#e4e0d6";
      ctx.strokeRect(padding, swatchY, swatchSize, swatchSize);

      const colourText = `${state.target.brand} ${state.target.code} ${state.target.name}`;
      const shopText = shopName;
      const textX = padding + swatchSize + padding;
      const baseFont = Math.round(stripHeight * 0.4);
      const baseline = height + stripHeight / 2;
      ctx.textBaseline = "middle";
      ctx.font = `600 ${baseFont}px system-ui, sans-serif`;
      const colourWidth = ctx.measureText(colourText).width;
      ctx.font = `${Math.round(baseFont * 0.85)}px system-ui, sans-serif`;
      const shopWidth = ctx.measureText(shopText).width;
      // Both texts + padding must fit alongside the swatch on one line;
      // long labels (38+ chars) otherwise collide with the shop name.
      const fitsOneLine = textX + colourWidth + padding + shopWidth + padding <= width;
      if (fitsOneLine) {
        ctx.font = `600 ${baseFont}px system-ui, sans-serif`;
        ctx.fillStyle = "#2b2b28";
        ctx.textAlign = "left";
        ctx.fillText(colourText, textX, baseline);
        ctx.font = `${Math.round(baseFont * 0.85)}px system-ui, sans-serif`;
        ctx.fillStyle = "#5c5a54";
        ctx.textAlign = "right";
        ctx.fillText(shopText, width - padding, baseline);
      } else {
        // Stacked two lines.
        ctx.textAlign = "left";
        ctx.fillStyle = "#2b2b28";
        ctx.font = `600 ${baseFont}px system-ui, sans-serif`;
        ctx.fillText(colourText, textX, baseline - baseFont * 0.6);
        ctx.fillStyle = "#5c5a54";
        ctx.font = `${Math.round(baseFont * 0.8)}px system-ui, sans-serif`;
        ctx.fillText(shopText, textX, baseline + baseFont * 0.6);
      }
    }
    return canvas;
  }

  els.save.addEventListener("click", () => {
    if (!state.photo) return;
    const exportCanvas = buildExportCanvas();
    // Synchronous data URL → Blob (no fetch on the data URL, per iOS).
    const dataUrl = exportCanvas.toDataURL("image/jpeg", 0.9);
    const comma = dataUrl.indexOf(",");
    const binary = atob(dataUrl.slice(comma + 1));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes], { type: "image/jpeg" });

    const isTouchDevice = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    const fileName = `tatchong-preview-${state.target ? state.target.code.replace(/[^a-z0-9-]/gi, "-") : "wall"}.jpg`;

    if (isTouchDevice && navigator.canShare && navigator.canShare({ files: [new File([blob], fileName, { type: "image/jpeg" })] })) {
      const file = new File([blob], fileName, { type: "image/jpeg" });
      navigator.share({ files: [file] }).catch(() => { /* user cancelled */ });
      return;
    }
    // Desktop / share unavailable: download link.
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });

  // Reposition the handle on resize/rotation (edits stay in canvas pixels).
  window.addEventListener("resize", positionHandle);

  // Initially there is no photo: hide the interaction area.
  els.wrapper.closest("[data-role='preview-stage']").hidden = true;

  // Exposed for tests.
  return {
    loadPhoto,
    state,
    setDivider,
    replayEdits,
    handleTap,
  };
}
