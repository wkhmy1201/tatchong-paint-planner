// DOM helpers shared by the app pages.

/** Fetch and parse a JSON file, throwing a readable error on failure. */
export async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not load ${url} (${response.status})`);
  }
  return response.json();
}

/** Shortcut: document.querySelector with a missing-element check. */
export function $(selector) {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`Missing element: ${selector}`);
  return el;
}

/** Show or clear the inline error message for one field wrapper. */
export function setFieldError(input, message) {
  const wrapper = input.closest(".field");
  if (!wrapper) return;
  const errorEl = wrapper.querySelector(".field-error");
  if (errorEl) errorEl.textContent = message || "";
  wrapper.classList.toggle("field-invalid", Boolean(message));
  input.setAttribute("aria-invalid", message ? "true" : "false");
}

// ---------- formatting ----------

export function formatRm(value) {
  return `RM ${value.toFixed(2)}`;
}

export function formatLitres(value) {
  return `${value.toFixed(1)} L`;
}

export function formatM2(value) {
  return `${value.toFixed(1)} m²`;
}

export function formatTins(tins) {
  return tins.map((t) => `${t.count} × ${t.litres} L`).join(" + ") || "—";
}
