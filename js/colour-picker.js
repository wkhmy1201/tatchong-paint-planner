// Searchable colour picker, reusable across the room form and the F5 wall
// preview. Renders into a container, exposes open()/close(), and reports
// selections through an onSelect callback.
//
// scope: "product" (default) — colours filtered by the product's brand,
//        with the colour's "products" array as an extra restriction.
// scope: "all" — every colour, with brand filter chips instead.

const PAGE_SIZE = 60;
const FAMILIES = ["red", "orange", "yellow", "green", "blue", "violet", "neutral", "other"];
const EMPTY_BRAND_MESSAGE =
  "No colour list for this brand yet — ask our staff for the colour card.";

export function colourKey(colour) {
  return `${colour.brand}|${colour.code}`;
}

/**
 * The colour dataset labels Nippon colours "Nippon" while the product
 * catalogue uses "Nippon Paint" — one and the same brand. Comparisons go
 * through this canonical key so no data file needs editing.
 */
const BRAND_ALIASES = new Map([["Nippon", "Nippon Paint"]]);

/** Canonical brand key for cross-dataset comparison. */
export function brandKey(brand) {
  return BRAND_ALIASES.get(brand) || brand;
}

/**
 * A colour is available for a product when the brands match (by canonical
 * key); a colour's "products" array (when present) further restricts
 * availability.
 * Returns [] when product is null (no product chosen → no colours offered).
 */
export function coloursForProduct(allColours, product) {
  if (!product) return [];
  const productBrand = brandKey(product.brand);
  return allColours.filter((c) => {
    if (brandKey(c.brand) !== productBrand) return false;
    if (Array.isArray(c.products) && c.products.length > 0 && !c.products.includes(product.id)) {
      return false;
    }
    return true;
  });
}

/**
 * @param {HTMLElement} container element the picker renders into
 * @param {object} options
 *   allColours  full colours array
 *   product     the product the colour must suit (product scope only)
 *   scope       "product" (default) or "all"
 *   selected    colour key of the current selection ("" = none)
 *   onSelect    callback(colour | null) fired on choose / clear
 */
export function createColourPicker(container, { allColours, product = null, scope = "product", selected = "", onSelect = () => {} }) {
  const state = {
    allColours,
    product,
    scope,
    selected,
    query: "",
    family: "",
    brand: "",
    shown: PAGE_SIZE,
    open: false,
  };

  container.classList.add("colour-picker");
  container.innerHTML = `
    <button type="button" class="btn colour-picker-trigger" data-role="trigger" aria-haspopup="dialog" aria-expanded="false">
      <span class="swatch swatch-small" data-role="trigger-swatch" aria-hidden="true"></span>
      <span data-role="trigger-label">Choose colour</span>
    </button>
    <div class="colour-picker-panel" data-role="panel" role="dialog" aria-label="Choose a colour" hidden>
      <div class="colour-picker-search">
        <input type="search" data-role="search" placeholder="Search name or code" aria-label="Search colours by name or code" />
      </div>
      <div class="family-chips" data-role="brands" role="group" aria-label="Filter by brand" hidden></div>
      <div class="family-chips" data-role="families" role="group" aria-label="Filter by colour family"></div>
      <div class="colour-picker-grid" data-role="grid"></div>
      <p class="colour-picker-empty" data-role="empty" hidden></p>
      <div class="match-suggestions" data-role="match-suggestions" hidden>
        <p class="match-suggestions-label">Similar colours in other brands — similar series (inferred)</p>
        <div class="match-suggestions-row" data-role="match-row" role="group" aria-label="Similar colours in other brands"></div>
      </div>
      <div class="colour-picker-footer">
        <button type="button" class="btn btn-small" data-role="clear">Clear colour</button>
        <button type="button" class="btn btn-small" data-role="show-more" hidden>Show more</button>
        <button type="button" class="btn btn-small" data-role="close">Close</button>
      </div>
    </div>
  `;

  const els = {
    trigger: container.querySelector('[data-role="trigger"]'),
    triggerLabel: container.querySelector('[data-role="trigger-label"]'),
    triggerSwatch: container.querySelector('[data-role="trigger-swatch"]'),
    panel: container.querySelector('[data-role="panel"]'),
    search: container.querySelector('[data-role="search"]'),
    brands: container.querySelector('[data-role="brands"]'),
    families: container.querySelector('[data-role="families"]'),
    grid: container.querySelector('[data-role="grid"]'),
    empty: container.querySelector('[data-role="empty"]'),
    matchSuggestions: container.querySelector('[data-role="match-suggestions"]'),
    matchRow: container.querySelector('[data-role="match-row"]'),
    clear: container.querySelector('[data-role="clear"]'),
    showMore: container.querySelector('[data-role="show-more"]'),
    close: container.querySelector('[data-role="close"]'),
  };

  function availableColours() {
    return state.scope === "all"
      ? state.allColours
      : coloursForProduct(state.allColours, state.product);
  }

  function filteredColours() {
    const needle = state.query.trim().toLowerCase();
    return availableColours().filter((c) => {
      if (state.brand && c.brand !== state.brand) return false;
      if (state.family && c.family !== state.family) return false;
      if (!needle) return true;
      return (
        c.name.toLowerCase().includes(needle) ||
        c.code.toLowerCase().includes(needle)
      );
    });
  }

  function renderBrandChips() {
    if (state.scope !== "all") {
      els.brands.hidden = true;
      return;
    }
    const present = new Set(state.allColours.map((c) => c.brand));
    if (present.size < 2) {
      els.brands.hidden = true;
      return;
    }
    els.brands.hidden = false;
    els.brands.innerHTML = [...present].sort().map((brand) => {
      const pressed = state.brand === brand ? "true" : "false";
      return `<button type="button" class="family-chip" data-brand="${brand}" aria-pressed="${pressed}">${brand}</button>`;
    }).join("");
    for (const chip of els.brands.querySelectorAll(".family-chip")) {
      chip.addEventListener("click", () => {
        state.brand = state.brand === chip.dataset.brand ? "" : chip.dataset.brand;
        state.shown = PAGE_SIZE;
        render();
      });
    }
  }

  function renderFamilies() {
    const present = new Set(availableColours().map((c) => c.family));
    const chips = FAMILIES.filter((f) => present.has(f)).map((f) => {
      const pressed = state.family === f ? "true" : "false";
      return `<button type="button" class="family-chip" data-family="${f}" aria-pressed="${pressed}">${f}</button>`;
    });
    els.families.innerHTML = chips.join("");
    for (const chip of els.families.querySelectorAll(".family-chip")) {
      chip.addEventListener("click", () => {
        state.family = state.family === chip.dataset.family ? "" : chip.dataset.family;
        state.shown = PAGE_SIZE;
        render();
      });
    }
  }

  function renderGrid() {
    const available = availableColours();
    if (available.length === 0) {
      els.grid.innerHTML = "";
      els.showMore.hidden = true;
      els.empty.hidden = false;
      els.empty.textContent = EMPTY_BRAND_MESSAGE;
      els.families.innerHTML = "";
      return;
    }
    els.empty.hidden = true;
    const results = filteredColours();
    const slice = results.slice(0, state.shown);
    els.grid.innerHTML = slice
      .map((c) => {
        const key = colourKey(c);
        const pressed = key === state.selected ? "true" : "false";
        return (
          `<button type="button" class="colour-swatch-btn" data-key="${key}"` +
          ` style="background-color:${c.hex}" aria-pressed="${pressed}"` +
          ` title="${c.brand} ${c.code} ${c.name}" aria-label="${c.brand} ${c.code} ${c.name}"></button>`
        );
      })
      .join("");
    els.showMore.hidden = results.length <= state.shown;
    for (const btn of els.grid.querySelectorAll(".colour-swatch-btn")) {
      btn.addEventListener("click", () => {
        const colour = state.allColours.find((c) => colourKey(c) === btn.dataset.key);
        if (colour) {
          // The picker owns its selection display so every caller gets it.
          state.selected = colourKey(colour);
          updateTrigger();
          onSelect(colour);
          close();
        }
      });
    }
  }

  function render() {
    renderBrandChips();
    renderFamilies();
    renderGrid();
    renderMatchSuggestions();
  }

  /**
   * Stored cross-brand matches for the currently selected colour, offered
   * as tappable swatches. Labeled "inferred" — never an official series.
   */
  function renderMatchSuggestions() {
    const colour = state.selected
      ? state.allColours.find((c) => colourKey(c) === state.selected)
      : null;
    const matches = (colour && Array.isArray(colour.matches) ? colour.matches : [])
      .map((m) => {
        const target = state.allColours.find((c) => c.id === m.id && c.brand === m.brand);
        return target ? { ...m, target } : null;
      })
      .filter(Boolean);

    if (matches.length === 0) {
      els.matchSuggestions.hidden = true;
      els.matchRow.innerHTML = "";
      return;
    }
    els.matchSuggestions.hidden = false;
    els.matchRow.innerHTML = matches
      .map((m) => {
        const key = colourKey(m.target);
        const label = `${m.target.brand} ${m.target.code} ${m.target.name} (${m.level}, ΔE ${m.deltaE})`;
        return `<button type="button" class="colour-swatch-btn" data-match-key="${key}"` +
          ` style="background-color:${m.target.hex}" title="${label}" aria-label="${label}"></button>`;
      })
      .join("");
    for (const btn of els.matchRow.querySelectorAll("[data-match-key]")) {
      btn.addEventListener("click", () => {
        const target = state.allColours.find((c) => colourKey(c) === btn.dataset.matchKey);
        if (target) {
          // The picker owns its selection display so every caller gets it.
          state.selected = colourKey(target);
          updateTrigger();
          renderMatchSuggestions();
          onSelect(target);
        }
      });
    }
  }

  function updateTrigger() {
    const colour = state.selected
      ? state.allColours.find((c) => colourKey(c) === state.selected)
      : null;
    if (colour) {
      els.triggerLabel.textContent = `${colour.brand} ${colour.code} ${colour.name}`;
      els.triggerSwatch.style.backgroundColor = colour.hex;
      els.triggerSwatch.style.borderColor = "var(--line)";
    } else {
      els.triggerLabel.textContent = "Choose colour";
      els.triggerSwatch.style.backgroundColor = "transparent";
    }
    renderMatchSuggestions();
  }

  function open() {
    state.open = true;
    els.panel.hidden = false;
    els.trigger.setAttribute("aria-expanded", "true");
    render();
    renderMatchSuggestions();
    els.search.focus();
  }

  function close() {
    state.open = false;
    els.panel.hidden = true;
    els.trigger.setAttribute("aria-expanded", "false");
    els.trigger.focus();
  }

  els.trigger.addEventListener("click", () => {
    if (state.open) close();
    else open();
  });

  els.search.addEventListener("input", () => {
    state.query = els.search.value;
    state.shown = PAGE_SIZE;
    renderGrid();
  });

  els.showMore.addEventListener("click", () => {
    state.shown += PAGE_SIZE;
    renderGrid();
  });

  els.clear.addEventListener("click", () => {
    state.selected = "";
    updateTrigger();
    renderGrid(); // no swatch stays pressed
    renderMatchSuggestions();
    onSelect(null);
    close();
  });

  els.close.addEventListener("click", close);

  els.panel.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  });

  updateTrigger();
  render();

  return {
    open,
    close,
    /** Update the product scope and/or current selection from outside. */
    update({ product, selected }) {
      if (product !== undefined) {
        state.product = product;
        state.family = "";
        state.shown = PAGE_SIZE;
      }
      if (selected !== undefined) {
        state.selected = selected;
      }
      updateTrigger();
      if (state.open) render();
    },
  };
}
