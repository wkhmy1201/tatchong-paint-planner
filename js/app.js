import { fetchJson, $ } from "./ui.js";
import { setFieldError, formatRm, formatLitres, formatM2, formatTins } from "./ui.js";
import { createColourPicker, colourKey } from "./colour-picker.js";
import { buildQuoteText, buildWhatsAppUrl } from "./quote.js";
import { initWallPreview } from "./preview-ui.js";
import { initCatalogue } from "./catalogue.js";
import { STRINGS } from "./strings.js";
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

// Room types map to catalogue categories; only priced products can be
// planned (enquiry products have nothing to estimate).
const CATEGORY_BY_ROOM_TYPE = {
  living: "Interior Wall",
  bedroom: "Interior Wall",
  kitchen: "Interior Wall",
  bathroom: "Interior Wall",
  exterior: "Exterior Wall",
};

const state = {
  config: null,
  products: [], // all catalogue products (used by the catalogue views)
  plannableProducts: [], // price_status === "range" only
  wallProducts: [], // priced Interior Wall paints for the room dropdown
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
  const category = CATEGORY_BY_ROOM_TYPE[type] || "Interior Wall";
  const match =
    state.wallProducts.find((p) => p.category === category) ||
    state.wallProducts[0];
  return match ? match.id : "";
}

function productById(productId) {
  return state.products.find((p) => p.id === productId) || null;
}

/** A product's 5L price_min, or null when it has no 5L size. */
function fiveLitreMin(product) {
  const fiveL = (product.sizes || []).find((s) => s.size_l === 5);
  return fiveL ? fiveL.price_min : null;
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
  // Room walls take wall paint: priced Interior Wall products only, ordered
  // by 5L price and labelled with that price as a quick cost cue.
  const productOptions = state.wallProducts
    .map((p) => {
      const fiveL = (p.sizes || []).find((s) => s.size_l === 5);
      const pricePart = fiveL ? ` — 5L from RM ${fiveL.price_min.toFixed(2)}` : "";
      return `<option value="${p.id}" ${p.id === room.productId ? "selected" : ""}>${p.name}${pricePart}</option>`;
    })
    .join("");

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

  const plan = planProject(validRooms, state.plannableProducts, state.config);

  const incompleteRooms = state.rooms.filter((room) => !room.valid);
  const incompleteNote = incompleteRooms.length
    ? `<p class="incomplete-note">${
        incompleteRooms.map((room) => room.title).join(" and ")
      } ${incompleteRooms.length === 1 ? "is" : "are"} incomplete and not included.</p>`
    : "";

  resultSection.hidden = false;
  resultBody.innerHTML = renderPlan(plan, validRooms) + incompleteNote;
  updateQuoteActions(plan, validRooms);
}

/**
 * Rooms whose wall condition needs primer while no priced "Primer & Sealer"
 * product exists — the primer is then "price on enquiry". calc.js cannot
 * emit a line for that, so this mirrors its room + price-status logic.
 */
function roomsNeedingPrimerEnquiry(validRooms) {
  const hasPricedPrimer = state.plannableProducts.some(
    (p) => p.category === "Primer & Sealer" && p.price_status === "range",
  );
  if (hasPricedPrimer) return [];
  return validRooms.filter((room) => room.condition === "new" || room.condition === "stains");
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
  const hasNumber = String(state.config.whatsapp_number || "").trim() !== "" && !/X/i.test(state.config.whatsapp_number);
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

function renderPlan(plan, validRooms) {
  const rows = plan.lines
    .map((line) => {
      // Enquiry line (e.g. exterior walls with no priced exterior paint):
      // no cost maths, just a WhatsApp link — never a fake price.
      if (line.enquiry) {
        const message = `Hi Tatchong, I need exterior paint for about ${formatM2(line.area_m2)} (${line.coats} coat${line.coats > 1 ? "s" : ""}). Please advise on paint and price.`;
        return `
      <div class="result-row result-row-enquiry">
        <div class="result-row-head">
          <span class="result-product">${escapeHtmlLocal(STRINGS.price.exteriorEnquiry)}</span>
          <span class="result-sub">${formatM2(line.area_m2)} · ${line.coats} coat${line.coats > 1 ? "s" : ""}</span>
        </div>
        <div class="result-row-body">
          <a class="btn btn-small" href="${buildWhatsAppUrl(message, state.config.whatsapp_number)}" target="_blank" rel="noopener">${escapeHtmlLocal(STRINGS.price.exteriorAsk)}</a>
        </div>
      </div>`;
      }
      const primerTag = line.category === "Primer & Sealer" ? `<span class="primer-tag">Primer</span>` : "";
      const colourEntry = findColour(line.colourCode);
      const colour = colourEntry
        ? ` · <span class="colour-chip"><span class="swatch swatch-small" style="background-color:${colourEntry.hex}" aria-hidden="true"></span>` +
          `<span class="mono">${colourEntry.brand} (${colourEntry.code})</span> ${colourEntry.name}</span>`
        : "";
      const coatsLabel = line.coats === "mixed" ? "mixed coats" : `${line.coats} coat${line.coats > 1 ? "s" : ""}`;
      return `
      <div class="result-row">
        <div class="result-row-head">
          <span class="result-product">${line.productName}</span>${primerTag}
          <span class="result-sub">${formatM2(line.area_m2)} · ${coatsLabel} · needs ${formatLitres(line.litres)}${colour}</span>
        </div>
        <div class="result-row-body">
          <span>Buy: <strong>${formatTins(line.tins)}</strong></span>
          <span>Leftover: ${formatLitres(line.leftoverLitres)}</span>
          <span class="result-price">${escapeHtmlLocal(STRINGS.price.range(formatRm(line.costMinRm).replace("RM ", ""), formatRm(line.costMaxRm).replace("RM ", "")))}</span>
        </div>
      </div>`;
    })
    .join("");

  // Primer needed but only "price on enquiry" primers stocked: one line per
  // room, styled like the exterior enquiry row with its own WhatsApp ask.
  const primerRows = roomsNeedingPrimerEnquiry(validRooms || [])
    .map((room) => {
      const message = `Hi Tatchong, I need primer / sealer for "${room.name?.trim() || room.title}" (about ${formatM2(wallArea(room, state.config))}, 1 coat). Please advise on primer and price.`;
      return `
      <div class="result-row result-row-enquiry">
        <div class="result-row-head">
          <span class="result-product">${escapeHtmlLocal(STRINGS.price.primerEnquiry)}</span>
          <span class="result-sub">${room.name?.trim() || room.title} · 1 coat</span>
        </div>
        <div class="result-row-body">
          <a class="btn btn-small" href="${buildWhatsAppUrl(message, state.config.whatsapp_number)}" target="_blank" rel="noopener">${escapeHtmlLocal(STRINGS.price.exteriorAsk)}</a>
        </div>
      </div>`;
    })
    .join("");

  // No priced lines → no total row (an enquiry-only plan has no cost to sum;
  // showing "RM 0.00 – RM 0.00" would look like a fake price).
  const hasPricedLines = plan.lines.some((l) => !l.enquiry && Number.isFinite(l.costMinRm));
  const totalHtml = hasPricedLines
    ? `<div class="result-total">
        <span>Total (estimated)</span>
        <span>${escapeHtmlLocal(STRINGS.price.range(formatRm(plan.totalMinRm).replace("RM ", ""), formatRm(plan.totalMaxRm).replace("RM ", "")))}</span>
      </div>`
    : "";

  return `
    ${rows}
    ${primerRows}
    ${totalHtml}
    <p class="price-disclaimer">${escapeHtmlLocal(STRINGS.price.disclaimer)}</p>`;
}

function escapeHtmlLocal(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// ---------- init ----------

async function init() {
  try {
    [state.config, state.products, state.colours] = await Promise.all([
      fetchJson("data/config.json"),
      fetchJson("data/products.json"),
      fetchJson("data/colours.json"),
    ]);
    state.plannableProducts = state.products.filter((p) => p.price_status === "range");
    // Room wall paints, cheapest 5L first (the dropdown's ordering).
    state.wallProducts = state.plannableProducts
      .filter((p) => p.category === "Interior Wall")
      .slice()
      .sort((a, b) => {
        const pa = fiveLitreMin(a);
        const pb = fiveLitreMin(b);
        if (pa === pb) return a.name.localeCompare(b.name);
        return (pa ?? Infinity) - (pb ?? Infinity);
      });
    $("#shop-name").textContent = state.config.shop_name || "Tatchong Hardware";
    document.title = `${state.config.shop_name || "Tatchong Hardware"} — Paint Planner`;
    $("#sample-note").hidden = state.config.prices_are_sample !== true;
  } catch (error) {
    console.error("Could not load shop data:", error);
    const main = document.querySelector("main");
    main.innerHTML = `<p class="load-error" role="alert">Could not load shop data. Please refresh.</p>`;
    return;
  }

  initCatalogue({ config: state.config, products: state.products });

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
