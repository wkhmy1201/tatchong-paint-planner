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
