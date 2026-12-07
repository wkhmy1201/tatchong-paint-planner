import { fetchJson, $ } from "./ui.js";
import { setFieldError, formatRm, formatLitres, formatM2, formatTins } from "./ui.js";
import { createColourPicker, colourKey } from "./colour-picker.js";
import { buildQuoteText, buildWhatsAppUrl } from "./quote.js";
import { initWallPreview } from "./preview-ui.js";
import {
  wallArea,
  ceilingArea,
  openingsExceedWallArea,
  planProject,
} from "./calc.js";

const ROOM_TYPES = [
  { value: "living", label: "Living room" },
  { value: "bedroom", label: "Bedroom" },
  { value: "kitchen", label: "Kitchen" },
  { value: "bathroom", label: "Bathroom" },
  { value: "exterior", label: "Exterior" },
];

const WALL_CONDITIONS = [
  { value: "new", label: "New plaster (primer needed)" },
  { value: "painted", label: "Previously painted (no primer)" },
  { value: "stains", label: "Has stains or cracks (primer recommended)" },
];

const state = {
  config: null,
  products: [],
  colours: [],
  rooms: [], // {el, name, type, length, width, height, doors, windows, includeCeiling, condition, coats, productId, colourCode}
  quoteText: "",
  quoteStatusTimer: null,
};

let roomSeq = 0;

// ---------- validation ----------

const LIMITS = {
  length: [0.5, 50],
  width: [0.5, 50],
  height: [1, 10],
};

function validateNumberField(input, { min, max, integer }) {
  const raw = input.value.trim();
  if (raw === "") {
    return { value: NaN, message: "Please fill this in." };
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    return { value: NaN, message: "Please enter a number." };
  }
  if (integer && !Number.isInteger(value)) {
    return { value: NaN, message: "Please enter a whole number." };
  }
  if (value < min || value > max) {
    const unit = integer ? "" : " m";
    return { value: NaN, message: `Please enter a value between ${min} and ${max}${unit}.` };
  }
  return { value, message: "" };
}

/**
 * Validate a room. Errors are only shown on fields the user has blurred or
 * edited; untouched empty fields simply keep the room out of the result.
 */
function validateRoom(room) {
  let valid = true;
  const values = {};

  for (const input of room.el.querySelectorAll("[data-validate]")) {
    const kind = input.dataset.validate;
    let result;
    if (kind === "doors" || kind === "windows") {
      result = validateNumberField(input, { min: 0, max: 20, integer: true });
    } else if (LIMITS[kind]) {
      result = validateNumberField(input, { min: LIMITS[kind][0], max: LIMITS[kind][1] });
    } else {
      continue;
    }
    if (result.message) {
      valid = false;
      if (room.touched.has(input)) setFieldError(input, result.message);
    } else {
      setFieldError(input, "");
    }
    values[kind] = result.value;
  }

  room.valid = valid;
  if (!valid) return null;

  return {
    title: room.title,
    name: room.name,
    type: room.type,
    length: values.length,
    width: values.width,
    height: values.height,
    doors: values.doors,
    windows: values.windows,
    includeCeiling: room.includeCeiling,
    condition: room.condition,
    coats: room.coats,
    productId: room.productId,
    colourCode: room.colourCode,
  };
}

// ---------- room form ----------

function recommendedProductId(type) {
  const finish =
    type === "kitchen" || type === "bathroom" ? "sheen" :
    type === "exterior" ? "exterior" :
    "matt";
  // Prefer an interior wall product (not the ceiling-specific one).
  const match =
    state.products.find(
      (p) => p.finish === finish && (p.use || []).includes(type) && !(p.use || []).includes("ceiling"),
    ) ||
    state.products.find(
      (p) => p.finish === finish && !(p.use || []).includes("ceiling"),
    );
  return match ? match.id : (state.products[0] || {}).id;
}

function productById(productId) {
  return state.products.find((p) => p.id === productId) || null;
}

function findColour(key) {
  return state.colours.find((c) => colourKey(c) === key) || null;
}

/** Unique id for one of a room's fields, used for label[for] wiring. */
function fieldId(room, key) {
  return `room-${room.seq}-${key}`;
}

function renderRoom(room) {
  const el = room.el;
  const id = (key) => fieldId(room, key);
  const typeOptions = ROOM_TYPES.map(
    (t) => `<option value="${t.value}" ${t.value === room.type ? "selected" : ""}>${t.label}</option>`,
  ).join("");
  const conditionOptions = WALL_CONDITIONS.map(
    (c) => `<option value="${c.value}" ${c.value === room.condition ? "selected" : ""}>${c.label}</option>`,
  ).join("");
  const productOptions = state.products.map(
    (p) => `<option value="${p.id}" ${p.id === room.productId ? "selected" : ""}>${p.name}</option>`,
  ).join("");

  el.className = "room-card";
  el.innerHTML = `
    <div class="room-head">
      <h3 class="room-title" id="${id("title")}">${room.title}</h3>
      <button type="button" class="btn btn-small" data-action="remove" aria-label="Remove ${room.title}">Remove</button>
    </div>

    <div class="field">
      <label for="${id("name")}">Room name (optional)</label>
      <input type="text" id="${id("name")}" data-field="name" placeholder="e.g. Master bedroom" />
    </div>

    <div class="field">
      <label for="${id("type")}">Room type</label>
      <select id="${id("type")}" data-field="type">${typeOptions}</select>
    </div>

    <div class="grid-3">
      <div class="field">
        <label for="${id("length")}">Length (m)</label>
        <input type="text" inputmode="decimal" id="${id("length")}" data-field="length" data-validate="length" value="${room.length}" aria-describedby="${id("length")}-error" />
        <p class="field-error" id="${id("length")}-error" aria-live="polite"></p>
      </div>
      <div class="field">
        <label for="${id("width")}">Width (m)</label>
        <input type="text" inputmode="decimal" id="${id("width")}" data-field="width" data-validate="width" value="${room.width}" aria-describedby="${id("width")}-error" />
        <p class="field-error" id="${id("width")}-error" aria-live="polite"></p>
      </div>
      <div class="field">
        <label for="${id("height")}">Height (m)</label>
        <input type="text" inputmode="decimal" id="${id("height")}" data-field="height" data-validate="height" value="${room.height}" aria-describedby="${id("height")}-error" />
        <p class="field-error" id="${id("height")}-error" aria-live="polite"></p>
      </div>
    </div>

    <div class="grid-2">
      <div class="field">
        <label for="${id("doors")}">Doors</label>
        <input type="text" inputmode="numeric" id="${id("doors")}" data-field="doors" data-validate="doors" value="${room.doors}" aria-describedby="${id("doors")}-error" />
        <p class="field-error" id="${id("doors")}-error" aria-live="polite"></p>
      </div>
      <div class="field">
        <label for="${id("windows")}">Windows</label>
        <input type="text" inputmode="numeric" id="${id("windows")}" data-field="windows" data-validate="windows" value="${room.windows}" aria-describedby="${id("windows")}-error" />
        <p class="field-error" id="${id("windows")}-error" aria-live="polite"></p>
      </div>
    </div>

    <div class="field field-inline">
      <label class="check-label" for="${id("includeCeiling")}">
        <input type="checkbox" id="${id("includeCeiling")}" data-field="includeCeiling" ${room.includeCeiling ? "checked" : ""} />
        <span>Include ceiling</span>
      </label>
      <p class="exterior-hint" data-role="exterior-hint" hidden>No ceiling for exterior walls</p>
    </div>

    <div class="field">
      <label for="${id("condition")}">Wall condition</label>
      <select id="${id("condition")}" data-field="condition">${conditionOptions}</select>
    </div>

    <div class="field">
      <label for="${id("coats")}">Coats</label>
      <select id="${id("coats")}" data-field="coats">
        ${[1, 2, 3].map((n) => `<option value="${n}" ${n === room.coats ? "selected" : ""}>${n} coat${n > 1 ? "s" : ""}</option>`).join("")}
      </select>
    </div>

    <div class="field">
      <label for="${id("product")}">Product</label>
      <select id="${id("product")}" data-field="product">${productOptions}</select>
    </div>

    <div class="field">
      <span class="field-label-text" id="${id("colour")}-label">Colour (optional)</span>
      <div data-role="colour-picker" aria-labelledby="${id("colour")}-label"></div>
    </div>

    <p class="room-area" data-role="area"></p>
    <p class="room-warning" data-role="warning" hidden></p>
  `;
  wireRoomEvents(room);
  room.picker = createColourPicker(el.querySelector('[data-role="colour-picker"]'), {
    allColours: state.colours,
    product: productById(room.productId),
    selected: room.colourCode,
    onSelect: (colour) => {
      room.colourCode = colour ? colourKey(colour) : "";
      room.picker.update({ selected: room.colourCode });
      recalculate();
    },
  });
  applyCeilingAvailability(room);
  updateRoomDerived(room);
}

function wireRoomEvents(room) {
  const el = room.el;

  el.querySelector('[data-action="remove"]').addEventListener("click", () => {
    el.remove();
    state.rooms = state.rooms.filter((r) => r !== room);
    recalculate();
    updateRoomsEmptyNote();
  });

  el.querySelector('[data-field="name"]').addEventListener("input", (e) => {
    room.name = e.target.value;
  });

  el.querySelector('[data-field="type"]').addEventListener("change", (e) => {
    room.type = e.target.value;
    const recommended = recommendedProductId(room.type);
    if (recommended && recommended !== room.productId) {
      room.productId = recommended;
      room.colourCode = "";
      const productSelect = el.querySelector('[data-field="product"]');
      productSelect.value = recommended;
      room.picker.update({ product: productById(room.productId), selected: "" });
    }
    applyCeilingAvailability(room);
    updateRoomDerived(room);
    recalculate();
  });

  for (const input of el.querySelectorAll("[data-validate]")) {
    const markTouched = () => room.touched.add(input);
    input.addEventListener("blur", markTouched);
    input.addEventListener("input", () => {
      markTouched();
      updateRoomDerived(room);
      recalculate();
    });
  }

  el.querySelector('[data-field="includeCeiling"]').addEventListener("change", (e) => {
    room.includeCeiling = e.target.checked;
    updateRoomDerived(room);
    recalculate();
  });

  el.querySelector('[data-field="condition"]').addEventListener("change", (e) => {
    room.condition = e.target.value;
    recalculate();
  });

  el.querySelector('[data-field="coats"]').addEventListener("change", (e) => {
    room.coats = Number(e.target.value);
    recalculate();
  });

  el.querySelector('[data-field="product"]').addEventListener("change", (e) => {
    room.productId = e.target.value;
    room.colourCode = "";
    room.picker.update({ product: productById(room.productId), selected: "" });
    updateRoomDerived(room);
    recalculate();
  });
}

/** Exterior walls have no ceiling to paint: force the toggle off. */
function applyCeilingAvailability(room) {
  const checkbox = room.el.querySelector('[data-field="includeCeiling"]');
  const hint = room.el.querySelector('[data-role="exterior-hint"]');
  if (room.type === "exterior") {
    room.includeCeiling = false;
    checkbox.checked = false;
    checkbox.disabled = true;
    hint.hidden = false;
  } else {
    checkbox.disabled = false;
    hint.hidden = true;
  }
}

function updateRoomDerived(room) {
  const el = room.el;
  const validated = validateRoom(room);
  const areaEl = el.querySelector('[data-role="area"]');
  const warningEl = el.querySelector('[data-role="warning"]');

  if (!validated) {
    areaEl.textContent = "";
    warningEl.hidden = true;
    return;
  }

  const wall = wallArea(validated, state.config);
  const ceiling = validated.includeCeiling ? ceilingArea(validated) : 0;
  areaEl.textContent = `Wall area: ${formatM2(wall)}` + (validated.includeCeiling ? ` · Ceiling: ${formatM2(ceiling)}` : "");
  const exceeds = openingsExceedWallArea(validated, state.config);
  warningEl.hidden = !exceeds;
  warningEl.textContent = exceeds
    ? "The doors and windows take up more area than the walls — please check your measurements."
    : "";
}

function addRoom() {
  roomSeq += 1;
  const el = document.createElement("article");
  $("#room-list").appendChild(el);
  const type = "living";
  const room = {
    el,
    seq: roomSeq,
    title: `Room ${roomSeq}`,
    name: "",
    type,
    length: "",
    width: "",
    height: "",
    doors: 0,
    windows: 0,
    includeCeiling: false,
    condition: "painted",
    coats: state.config.default_coats || 2,
    productId: recommendedProductId(type),
    colourCode: "",
    touched: new Set(),
    valid: false,
  };
  state.rooms.push(room);
  renderRoom(room);
  updateRoomsEmptyNote();
}

function updateRoomsEmptyNote() {
  $("#rooms-empty").hidden = state.rooms.length > 0;
}

// ---------- results ----------

function recalculate() {
  const resultSection = $("#result");
  const resultBody = $("#result-body");
  const quoteActions = $("#quote-actions");

  // Incomplete rooms are left out of the plan (with a note) instead of
  // blanking the result while the user is still typing.
  const validRooms = state.rooms
    .map((room) => validateRoom(room))
    .filter(Boolean);

  if (validRooms.length === 0) {
    resultSection.hidden = true;
    resultBody.innerHTML = "";
    quoteActions.hidden = true;
    return;
  }

  const plan = planProject(validRooms, state.products, state.config);

  const incompleteRooms = state.rooms.filter((room) => !room.valid);
  const incompleteNote = incompleteRooms.length
    ? `<p class="incomplete-note">${
        incompleteRooms.map((room) => room.title).join(" and ")
      } ${incompleteRooms.length === 1 ? "is" : "are"} incomplete and not included.</p>`
    : "";

  resultSection.hidden = false;
  resultBody.innerHTML = renderPlan(plan) + incompleteNote;
  updateQuoteActions(plan, validRooms);
}

// ---------- quote (F7) ----------

function updateQuoteActions(plan, validRooms) {
  const quoteActions = $("#quote-actions");
  const whatsappLink = document.querySelector("[data-role='whatsapp-quote']");

  if (plan.lines.length === 0) {
    quoteActions.hidden = true;
    return;
  }

  state.quoteText = buildQuoteText({
    plan,
    rooms: validRooms,
    products: state.products,
    colours: state.colours,
    config: state.config,
  });
  const hasNumber = String(state.config.whatsapp_number || "").trim() !== "";
  whatsappLink.href = buildWhatsAppUrl(state.quoteText, state.config.whatsapp_number);
  whatsappLink.textContent = hasNumber ? "Send quote on WhatsApp" : "Share quote on WhatsApp";
  quoteActions.hidden = false;
}

async function copyQuote() {
  if (!state.quoteText) return;
  const status = document.querySelector("[data-role='quote-status']");
  let copied = false;
  try {
    await navigator.clipboard.writeText(state.quoteText);
    copied = true;
  } catch {
    // Clipboard API unavailable (older iOS Safari): textarea fallback.
    const textarea = document.createElement("textarea");
    textarea.value = state.quoteText;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    textarea.remove();
  }
  if (copied && status) {
    status.hidden = false;
    if (state.quoteStatusTimer) clearTimeout(state.quoteStatusTimer);
    state.quoteStatusTimer = setTimeout(() => {
      status.hidden = true;
    }, 2000);
  }
}

function renderPlan(plan) {
  const rows = plan.lines
    .map((line) => {
      const primerTag = line.finish === "primer" ? `<span class="primer-tag">Primer</span>` : "";
      const colourEntry = findColour(line.colourCode);
      const colour = colourEntry
        ? ` · <span class="colour-chip"><span class="swatch swatch-small" style="background-color:${colourEntry.hex}" aria-hidden="true"></span>` +
          `<span class="mono">${colourEntry.brand} (${colourEntry.code})</span> ${colourEntry.name}</span>`
        : "";
      const coatsLabel = line.coats === "mixed" ? "mixed coats" : `${line.coats} coat${line.coats > 1 ? "s" : ""}`;
      const saving =
        line.savingRm > 0
          ? `<p class="saving">You save ${formatRm(line.savingRm)} vs buying one tin size only</p>`
          : "";
      return `
      <div class="result-row">
        <div class="result-row-head">
          <span class="result-product">${line.productName}</span>${primerTag}
          <span class="result-sub">${formatM2(line.area_m2)} · ${coatsLabel} · needs ${formatLitres(line.litres)}${colour}</span>
        </div>
        <div class="result-row-body">
          <span>Buy: <strong>${formatTins(line.tins)}</strong></span>
          <span>Leftover: ${formatLitres(line.leftoverLitres)}</span>
          <span class="result-price">${formatRm(line.totalPriceRm)}</span>
        </div>
        ${saving}
      </div>`;
    })
    .join("");

  // Driven only by the config flag — never by product-name text checks.
  const sampleNotice =
    state.config && state.config.prices_are_sample === true
      ? `<div class="sample-price-notice" role="note">Sample prices – not real Tatchong Hardware prices yet.</div>`
      : "";

  return `
    ${sampleNotice}
    ${rows}
    <div class="result-total">
      <span>Total</span>
      <span>${formatRm(plan.totalRm)}</span>
    </div>`;
}

// ---------- init ----------

async function init() {
  try {
    [state.config, state.products, state.colours] = await Promise.all([
      fetchJson("data/config.json"),
      fetchJson("data/products.json"),
      fetchJson("data/colours.json"),
    ]);
    $("#shop-name").textContent = state.config.shop_name || "Tatchong Hardware";
    document.title = `${state.config.shop_name || "Tatchong Hardware"} — Paint Planner`;
    $("#sample-note").hidden = state.config.prices_are_sample !== true;
  } catch (error) {
    console.error("Could not load shop data:", error);
    const main = document.querySelector("main");
    main.innerHTML = `<p class="load-error" role="alert">Could not load shop data. Please refresh.</p>`;
    return;
  }

  $("#add-room").addEventListener("click", addRoom);
  document.querySelector("[data-role='copy-quote']").addEventListener("click", copyQuote);
  addRoom();

  // The preview must never break the calculator: if it fails to start,
  // hide only the preview section.
  try {
    initWallPreview({ colours: state.colours, shopName: state.config.shop_name });
  } catch (error) {
    console.error("Wall preview failed to start:", error);
    const previewSection = document.getElementById("wall-preview");
    if (previewSection) previewSection.hidden = true;
  }
}

init();
