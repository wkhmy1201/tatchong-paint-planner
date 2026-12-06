// Searchable colour picker, reusable across the room form and the F5 wall
// preview. Renders into a container, exposes open()/close(), and reports
// selections through an onSelect callback.
//
// Colours are matched to a product by brand; an optional colour.products
// array acts as an extra restriction.

const PAGE_SIZE = 60;
const FAMILIES = ["red", "orange", "yellow", "green", "blue", "violet", "neutral", "other"];

export function colourKey(colour) {
  return `${colour.brand}|${colour.code}`;
}

/**
 * A colour is available for a product when the brands match; a colour's
 * "products" array (when present) further restricts availability.
 */
export function coloursForProduct(allColours, product) {
  if (!product) return [];
  return allColours.filter((c) => {
    if (c.brand !== product.brand) return false;
    if (Array.isArray(c.products) && c.products.length > 0 && !c.products.includes(product.id)) {
      return false;
    }
    return true;
  });
}

/**
 * @param {HTMLElement} container element the picker renders into
 * @param {object} options
 *   colours   full colours array (already filtered to the product, or pass
 *             a filter each time via setProduct)
 *   product   the product the colour must suit (brand + optional restriction)
 *   selected  colour key of the current selection ("" = none)
 *   onSelect  callback(colour | null) fired on choose / clear
 */
export function createColourPicker(container, { allColours, product, selected = "", onSelect = () => {} }) {
  const state = {
    allColours,
    product,
    selected,
    query: "",
    family: "",
    shown: PAGE_SIZE,
    open: false,
  };

  container.classList.add("colour-picker");
  container.innerHTML = `
    <button type="button" class="btn colour-picker-trigger" data-role="trigger" aria-haspopup="dialog">
      <span class="swatch swatch-small" data-role="trigger-swatch" aria-hidden="true"></span>
      <span data-role="trigger-label">Choose colour</span>
    </button>
    <div class="colour-picker-panel" data-role="panel" role="dialog" aria-label="Choose a colour" hidden>
      <div class="colour-picker-search">
        <input type="search" data-role="search" placeholder="Search name or code" aria-label="Search colours by name or code" />
      </div>
      <div class="family-chips" data-role="families" role="group" aria-label="Filter by colour family"></div>
      <div class="colour-picker-grid" data-role="grid" role="listbox" aria-label="Colours"></div>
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
    families: container.querySelector('[data-role="families"]'),
    grid: container.querySelector('[data-role="grid"]'),
    clear: container.querySelector('[data-role="clear"]'),
    showMore: container.querySelector('[data-role="show-more"]'),
    close: container.querySelector('[data-role="close"]'),
  };

  function availableColours() {
    return coloursForProduct(state.allColours, state.product);
  }

  function filteredColours() {
    const needle = state.query.trim().toLowerCase();
    return availableColours().filter((c) => {
      if (state.family && c.family !== state.family) return false;
      if (!needle) return true;
      return (
        c.name.toLowerCase().includes(needle) ||
        c.code.toLowerCase().includes(needle)
      );
    });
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
    const results = filteredColours();
    const slice = results.slice(0, state.shown);
    els.grid.innerHTML = slice
      .map((c) => {
        const key = colourKey(c);
        const pressed = key === state.selected ? "true" : "false";
        return (
          `<button type="button" class="colour-swatch-btn" data-key="${key}"` +
          ` style="background-color:${c.hex}" role="option" aria-selected="${pressed}" aria-pressed="${pressed}"` +
          ` title="${c.brand} ${c.code} ${c.name}" aria-label="${c.brand} ${c.code} ${c.name}"></button>`
        );
      })
      .join("");
    els.showMore.hidden = results.length <= state.shown;
    for (const btn of els.grid.querySelectorAll(".colour-swatch-btn")) {
      btn.addEventListener("click", () => {
        const colour = state.allColours.find((c) => colourKey(c) === btn.dataset.key);
        if (colour) onSelect(colour);
      });
    }
  }

  function render() {
    renderFamilies();
    renderGrid();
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
  }

  function open() {
    state.open = true;
    els.panel.hidden = false;
    render();
    els.search.focus();
  }

  function close() {
    state.open = false;
    els.panel.hidden = true;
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
    onSelect(null);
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
