// Paint catalogue: hash router + list and detail views.
//
// Routes:  #/paints          → product list (filters, search, sort)
//          #/paints/:productId → product detail (size/price table + WhatsApp)
// Any other hash shows the planner (this module keeps its section hidden).
//
// The planner sections and the catalogue section are toggled via the
// load-bearing [hidden] CSS rule; the planner's own logic never runs while
// the catalogue view is active.

import { fetchJson, formatRm } from "./ui.js";
import { STRINGS } from "./strings.js";
import { formatPriceRange, formatSizeL, startingPrice } from "./pricing.js";
import { buildWhatsAppUrl } from "./quote.js";

const CATEGORIES = [
  "Interior Wall",
  "Exterior Wall",
  "Wood & Metal",
  "Wood",
  "Floor",
  "Roof",
  "Special Effect",
  "Primer & Sealer",
  "Other",
];

const BRANDS = ["Jotun", "Nippon Paint"];

/** Self-drawn neutral paint can — no brand logos, no internet images. */
const PAINT_CAN_SVG = `
<svg class="paint-can" viewBox="0 0 64 64" role="img" aria-label="Paint can placeholder">
  <rect x="12" y="20" width="40" height="34" rx="4" fill="currentColor" opacity="0.16"/>
  <rect x="12" y="20" width="40" height="34" rx="4" fill="none" stroke="currentColor" stroke-width="2"/>
  <line x1="14" y1="30" x2="50" y2="30" stroke="currentColor" stroke-width="2" opacity="0.5"/>
  <line x1="14" y1="44" x2="50" y2="44" stroke="currentColor" stroke-width="2" opacity="0.5"/>
  <path d="M12 20 Q32 10 52 20" fill="none" stroke="currentColor" stroke-width="2"/>
  <line x1="12" y1="20" x2="52" y2="20" stroke="currentColor" stroke-width="2"/>
  <rect x="26" y="12" width="12" height="6" rx="2" fill="none" stroke="currentColor" stroke-width="2"/>
</svg>`;

/** Product photos where we have them; everything else keeps the can SVG. */
const PRODUCT_IMAGES = {
  "JTN-ESSENCE-C-PLUS-MATT-MY": "images/products/jotun-essence-c-plus-matt.webp",
  "JTN-ESSENCE-C-PLUS-SHEEN-MY": "images/products/jotun-essence-c-plus-sheen.png",
};

/** The can visual for a product: photo when available, SVG otherwise. */
function productVisual(productId, productName) {
  const src = PRODUCT_IMAGES[productId];
  if (src) {
    return `<img class="paint-can" src="${src}" alt="${escapeHtml(productName)} can" loading="lazy" />`;
  }
  return PAINT_CAN_SVG;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** The WhatsApp number placeholder means "no real number yet". */
function hasRealNumber(rawNumber) {
  const digits = String(rawNumber || "").replace(/\D+/g, "");
  return digits !== "" && !/X/i.test(String(rawNumber || ""));
}

/** Internal shop-system notes ("Software lists it under …") never show. */
function isInternalNote(note) {
  return /software/i.test(String(note || ""));
}

/** A product's priced entry for one can size, or null. */
function sizeEntry(product, sizeL) {
  return (product.sizes || []).find((s) => s.size_l === sizeL) || null;
}

export function initCatalogue({ config, products }) {
  const section = document.getElementById("catalogue");
  if (!section) return { show: () => {} };

  const plannerSections = [
    document.querySelector(".hero"),
    document.getElementById("rooms"),
    document.getElementById("result"),
    document.getElementById("wall-preview"),
  ].filter(Boolean);

  const state = {
    brand: "",
    category: "",
    pricedOnly: false,
    query: "",
    sort: "name-az",
    sizeL: 0, // 0 = all sizes
  };

  const els = {
    body: document.getElementById("catalogue-body"),
    title: document.getElementById("catalogue-title"),
  };
  if (!els.body || !els.title) return { show: () => {} };

  function showPlannerView() {
    section.hidden = true;
    for (const el of plannerSections) el.hidden = false;
    document.title = `${config.shop_name || "Tatchong Hardware"} — Paint Planner`;
  }

  function showCatalogueView() {
    for (const el of plannerSections) el.hidden = true;
    section.hidden = false;
    document.title = `${config.shop_name || "Tatchong Hardware"} — Paint Catalogue`;
  }

  // ---------- list view ----------

  function filteredProducts() {
    const needle = state.query.trim().toLowerCase();
    const list = products.filter((p) => {
      if (state.brand && p.brand !== state.brand) return false;
      if (state.category && p.category !== state.category) return false;
      if (state.pricedOnly && p.price_status !== "range") return false;
      if (needle && !p.name.toLowerCase().includes(needle)) return false;
      // A picked size shows only products with that size priced; products
      // without it (and price-on-enquiry ones) are hidden entirely.
      if (state.sizeL > 0) {
        if (p.price_status !== "range") return false;
        if (!sizeEntry(p, state.sizeL)) return false;
      }
      return true;
    });

    // A picked size sorts by that size's price_min (tie: price_max, name);
    // enquiry items cannot exist in that mode.
    if (state.sizeL > 0) {
      return list.slice().sort((a, b) => {
        const sa = sizeEntry(a, state.sizeL);
        const sb = sizeEntry(b, state.sizeL);
        if (sa.price_min !== sb.price_min) return sa.price_min - sb.price_min;
        if (sa.price_max !== sb.price_max) return sa.price_max - sb.price_max;
        return a.name.localeCompare(b.name);
      });
    }

    // Enquiry items always sort last; within each group, the chosen sort.
    const priced = list.filter((p) => p.price_status === "range");
    const enquiry = list.filter((p) => p.price_status !== "range");
    const byName = (a, b) => a.name.localeCompare(b.name);
    if (state.sort === "price-low") {
      priced.sort((a, b) => {
        const pa = startingPrice(a);
        const pb = startingPrice(b);
        if (pa === pb) return byName(a, b);
        return (pa ?? Infinity) - (pb ?? Infinity);
      });
    } else {
      priced.sort(byName);
    }
    enquiry.sort(byName);
    return [...priced, ...enquiry];
  }

  function productCard(product) {
    const picked = state.sizeL > 0 ? sizeEntry(product, state.sizeL) : null;
    const priceHtml = picked
      ? `<strong class="product-price">${escapeHtml(STRINGS.price.range(
          formatRm(picked.price_min).replace("RM ", ""),
          formatRm(picked.price_max).replace("RM ", ""),
        ))}</strong>`
      : (() => {
          const start = startingPrice(product);
          return start !== null
            ? `<strong class="product-price">${escapeHtml(STRINGS.price.from(formatRm(start).replace("RM ", "")))}</strong>`
            : `<strong class="product-price product-price-enquiry">${escapeHtml(STRINGS.price.onEnquiry)}</strong>`;
        })();
    const sizes = (product.sizes || []).map((s) => formatSizeL(s.size_l)).join(" · ");
    const sizesHtml = sizes
      ? `<p class="product-sizes">${escapeHtml(STRINGS.catalogue.sizesLabel)}: ${escapeHtml(sizes)}</p>`
      : "";
    const noteHtml =
      product.note && !isInternalNote(product.note)
        ? `<p class="product-note">${escapeHtml(product.note)}</p>`
        : "";
    const sizeLabel = picked ? `${formatSizeL(state.sizeL)}: ` : "";
    return `
      <a class="product-card" href="#/paints/${encodeURIComponent(product.id)}">
        ${productVisual(product.id, product.name)}
        <div class="product-card-info">
          <p class="product-brand">${escapeHtml(product.brand)}</p>
          <h3 class="product-name">${escapeHtml(product.name)}</h3>
          <span class="category-chip">${escapeHtml(product.category)}</span>
          ${sizesHtml}
          ${noteHtml}
        </div>
        <span class="product-size-tag">${escapeHtml(sizeLabel)}</span>${priceHtml}
      </a>`;
  }

  /** Re-render only the count + grid area, leaving the controls (and the
   *  focused search input) untouched. */
  function renderResults() {
    const list = filteredProducts();
    const resultsEl = els.body.querySelector(".catalogue-results");
    if (!resultsEl) return;
    resultsEl.innerHTML = `
      <p class="catalogue-count" role="status">${escapeHtml(STRINGS.catalogue.resultCount(list.length))}</p>
      ${list.length === 0 ? `<p class="empty-note">${escapeHtml(STRINGS.catalogue.noResults)}</p>` : `<div class="product-grid">${list.map(productCard).join("")}</div>`}`;
  }

  function renderList() {
    const list = filteredProducts();
    els.title.textContent = STRINGS.catalogue.title;
    const brandChips = ["", ...BRANDS]
      .map((brand) => {
        const label = brand || STRINGS.catalogue.allBrands;
        const pressed = state.brand === brand ? "true" : "false";
        return `<button type="button" class="family-chip" data-brand="${escapeHtml(brand)}" aria-pressed="${pressed}">${escapeHtml(label)}</button>`;
      })
      .join("");
    const categoryOptions = ["", ...CATEGORIES]
      .map((cat) => `<option value="${escapeHtml(cat)}" ${cat === state.category ? "selected" : ""}>${escapeHtml(cat || STRINGS.catalogue.allCategories)}</option>`)
      .join("");
    const CAN_SIZES = [1, 5, 15, 18, 20]; // the only sizes in products.json
    const sizeChips = [0, ...CAN_SIZES]
      .map((sizeL) => {
        const label = sizeL === 0 ? "All sizes" : formatSizeL(sizeL);
        const pressed = state.sizeL === sizeL ? "true" : "false";
        return `<button type="button" class="family-chip" data-size="${sizeL}" aria-pressed="${pressed}">${escapeHtml(label)}</button>`;
      })
      .join("");

    els.body.innerHTML = `
      <p class="lead">${escapeHtml(STRINGS.catalogue.lead)}</p>

      <div class="catalogue-controls">
        <div class="field">
          <label for="catalogue-search">${escapeHtml(STRINGS.catalogue.searchLabel)}</label>
          <input type="search" id="catalogue-search" placeholder="${escapeHtml(STRINGS.catalogue.searchPlaceholder)}" value="${escapeHtml(state.query)}" />
        </div>
        <div class="catalogue-chip-row">
          <span class="field-label-text" id="catalogue-brands-label">${escapeHtml(STRINGS.catalogue.brandFilterLabel)}</span>
          <div class="family-chips" role="group" aria-labelledby="catalogue-brands-label">${brandChips}</div>
        </div>
        <div class="catalogue-chip-row">
          <span class="field-label-text" id="catalogue-sizes-label">Can size</span>
          <div class="family-chips" role="group" aria-labelledby="catalogue-sizes-label">${sizeChips}</div>
        </div>
        <div class="grid-2">
          <div class="field">
            <label for="catalogue-category">${escapeHtml(STRINGS.catalogue.categoryFilterLabel)}</label>
            <select id="catalogue-category">${categoryOptions}</select>
          </div>
          <div class="field">
            <label for="catalogue-sort">${escapeHtml(STRINGS.catalogue.sortLabel)}</label>
            <select id="catalogue-sort">
              <option value="name-az" ${state.sort === "name-az" ? "selected" : ""}>${escapeHtml(STRINGS.catalogue.sortNameAZ)}</option>
              <option value="price-low" ${state.sort === "price-low" ? "selected" : ""}>${escapeHtml(STRINGS.catalogue.sortPriceLow)}</option>
            </select>
          </div>
        </div>
        <label class="check-label catalogue-priced-toggle" for="catalogue-priced-only">
          <input type="checkbox" id="catalogue-priced-only" ${state.pricedOnly ? "checked" : ""} />
          <span>${escapeHtml(STRINGS.catalogue.pricedOnly)}</span>
        </label>
      </div>

      <div class="catalogue-results">
        <p class="catalogue-count" role="status">${escapeHtml(STRINGS.catalogue.resultCount(list.length))}</p>
        ${list.length === 0 ? `<p class="empty-note">${escapeHtml(STRINGS.catalogue.noResults)}</p>` : `<div class="product-grid">${list.map(productCard).join("")}</div>`}
      </div>

      <p class="price-disclaimer">${escapeHtml(STRINGS.price.disclaimer)}</p>`;

    const search = els.body.querySelector("#catalogue-search");
    const category = els.body.querySelector("#catalogue-category");
    const sort = els.body.querySelector("#catalogue-sort");
    const pricedOnly = els.body.querySelector("#catalogue-priced-only");

    search.addEventListener("input", (e) => {
      state.query = e.target.value;
      // Update only the result area: replacing the input mid-typing would
      // lose the caret and eat keystrokes.
      renderResults();
    });
    category.addEventListener("change", (e) => {
      state.category = e.target.value;
      renderList();
    });
    sort.addEventListener("change", (e) => {
      state.sort = e.target.value;
      renderList();
    });
    pricedOnly.addEventListener("change", (e) => {
      state.pricedOnly = e.target.checked;
      renderList();
    });
    for (const chip of els.body.querySelectorAll("[data-brand]")) {
      chip.addEventListener("click", () => {
        state.brand = state.brand === chip.dataset.brand ? "" : chip.dataset.brand;
        renderList();
      });
    }
    for (const chip of els.body.querySelectorAll("[data-size]")) {
      chip.addEventListener("click", () => {
        const sizeL = Number(chip.dataset.size);
        state.sizeL = state.sizeL === sizeL ? 0 : sizeL;
        renderList();
      });
    }
  }

  // ---------- detail view ----------

  function renderDetail(productId) {
    const product = products.find((p) => p.id === productId);
    els.title.textContent = product ? product.name : STRINGS.catalogue.notFoundTitle;

    if (!product) {
      els.body.innerHTML = `
        <p class="empty-note">${escapeHtml(STRINGS.catalogue.notFoundBody)}</p>
        <a class="btn" href="#/paints">${escapeHtml(STRINGS.catalogue.backHome)}</a>`;
      return;
    }

    const isPriced = product.price_status === "range" && product.sizes.length > 0;
    const rows = product.sizes
      .slice()
      .sort((a, b) => a.size_l - b.size_l)
      .map((size) => {
        const range = formatPriceRange(size);
        return `
          <div class="price-table-row">
            <span class="price-table-size">${escapeHtml(formatSizeL(size.size_l))}</span>
            <span class="price-table-price">${range ? escapeHtml(range) : escapeHtml(STRINGS.price.onEnquiry)}</span>
          </div>`;
      })
      .join("");

    const tableHtml = isPriced
      ? `<div class="price-table" role="table" aria-label="Price ranges by can size">
          <div class="price-table-head price-table-row" role="row">
            <span class="price-table-size" role="columnheader">${escapeHtml(STRINGS.product.sizeHeading)}</span>
            <span class="price-table-price" role="columnheader">${escapeHtml(STRINGS.product.priceHeading)}</span>
          </div>
          ${rows}
        </div>`
      : `<p class="product-price-enquiry">${escapeHtml(STRINGS.price.onEnquiry)}</p>`;

    const noteHtml =
      product.note && !isInternalNote(product.note)
        ? `<p class="product-note"><strong>${escapeHtml(STRINGS.product.notePrefix)}:</strong> ${escapeHtml(product.note)}</p>`
        : "";

    // WhatsApp message template from the shop's spec; sizes give the
    // customer a per-size enquiry button.
    const askButtons = (isPriced ? product.sizes.map((s) => s.size_l) : [null])
      .map((sizeL) => {
        const label = sizeL !== null
          ? `${escapeHtml(STRINGS.product.askButton)} · ${escapeHtml(formatSizeL(sizeL))}`
          : escapeHtml(STRINGS.product.askButton);
        const text = STRINGS.product.whatsappTemplate(product.name, sizeL !== null ? formatSizeL(sizeL) : "");
        const url = buildWhatsAppUrl(text, hasRealNumber(config.whatsapp_number) ? config.whatsapp_number : "");
        return `<a class="btn btn-primary catalogue-ask" href="${url}" target="_blank" rel="noopener">${label}</a>`;
      })
      .join("");

    const descriptionHtml = product.description
      ? `<p class="product-description">${escapeHtml(product.description)}</p>`
      : "";

    els.body.innerHTML = `
      <a class="btn btn-small catalogue-back" href="#/paints">${escapeHtml(STRINGS.catalogue.backToCatalogue)}</a>
      <div class="product-detail">
        ${productVisual(product.id, product.name)}
        <div class="product-detail-info">
          <p class="product-brand">${escapeHtml(product.brand)}</p>
          <h2 class="product-name">${escapeHtml(product.name)}</h2>
          <span class="category-chip">${escapeHtml(product.category)}</span>
          ${descriptionHtml}
        </div>
      </div>
      ${tableHtml}
      ${noteHtml}
      <div class="catalogue-ask-row">${askButtons}</div>
      <p class="price-disclaimer">${escapeHtml(STRINGS.price.disclaimer)}</p>`;
  }

  // ---------- router ----------

  function route() {
    const hash = window.location.hash || "";
    if (hash.startsWith("#/paints/")) {
      showCatalogueView();
      renderDetail(decodeURIComponent(hash.slice("#/paints/".length)));
    } else if (hash === "#/paints") {
      showCatalogueView();
      renderList();
    } else {
      showPlannerView();
    }
  }

  window.addEventListener("hashchange", route);
  route();

  return { show: route };
}

// Re-exported for app.js convenience (single data-loading path).
export { fetchJson };
