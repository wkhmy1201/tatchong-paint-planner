// F7 — quote text and WhatsApp URL. Pure functions, no DOM, Node-testable.
//
// The quote never contains customer personal data: no name, no phone, and it
// is never logged anywhere — it only becomes a link the customer taps.

import { colourKey } from "./colour-picker.js";
import { formatRm, formatTins, formatM2 } from "./ui.js";
import { STRINGS } from "./strings.js";

// Mirrors STRINGS.price.primerEnquiry so the quote text matches the result
// card exactly (strings.js has no plain-sentence export for it).
const PRIMER_ENQUIRY_SENTENCE = "Primer / sealer: 1 coat needed, price on enquiry, ask the shop";

/**
 * Build the plain-text quote for a paint plan.
 *
 * @param {object} args
 *   plan     result of planProject(rooms, products, config)
 *   rooms    the validated rooms the plan was built from
 *   products data/products.json array
 *   colours  data/colours.json array
 *   config   data/config.json object
 * @returns {string} plain text for WhatsApp / the clipboard
 */
export function buildQuoteText({ plan, rooms, products, colours, config }) {
  const parts = [];

  const shopName = config.shop_name || "the shop";
  parts.push(`Hi ${shopName}, I'd like a quote for:`);

  parts.push("Rooms:");
  const colourByKey = new Map(colours.map((c) => [colourKey(c), c]));
  // Rooms needing primer with only "price on enquiry" primers stocked get
  // the same sentence as the planner's enquiry row.
  const hasPricedPrimer = products.some(
    (p) => p.category === "Primer & Sealer" && p.price_status === "range",
  );
  for (const [index, room] of rooms.entries()) {
    // Labels match the room cards: name, else the card's title, else position.
    const label = room.name?.trim() || room.title || `Room ${index + 1}`;
    const size = `${room.length} × ${room.width} × ${room.height} m`;
    const coats = `${room.coats} coat${room.coats > 1 ? "s" : ""}`;
    const ceiling = room.includeCeiling ? ", + ceiling" : "";
    const roomColour = room.colourCode ? colourByKey.get(room.colourCode) : null;
    const colourPart = roomColour ? `, ${roomColour.brand} (${roomColour.code}) ${roomColour.name}` : "";
    parts.push(`- ${label}: ${size}, ${coats}${ceiling}${colourPart}`);
    if (!hasPricedPrimer && (room.condition === "new" || room.condition === "stains")) {
      parts.push(`  ${label}: ${PRIMER_ENQUIRY_SENTENCE}`);
    }
  }

  const productById = new Map(products.map((p) => [p.id, p]));

  parts.push("Paint to buy:");
  for (const line of plan.lines) {
    // Enquiry lines (e.g. exterior walls with no priced exterior paint)
    // carry no product and no cost — state them as an enquiry, nothing more.
    if (line.enquiry) {
      parts.push(`- Exterior paint (${formatM2(line.area_m2)}): price on enquiry, please advise`);
      continue;
    }
    const product = productById.get(line.productId);
    const brand = product?.brand ? `${product.brand} ` : "";
    const name = line.productName || product?.name || "Paint";
    const isPrimer = product?.category === "Primer & Sealer";
    const primerTag = isPrimer ? " (Primer)" : "";
    const colour = line.colourCode ? colourByKey.get(line.colourCode) : null;
    const colourPart = colour
      ? ` — ${colour.brand} (${colour.code}) ${colour.name}`
      : isPrimer ? "" : " — colour not chosen yet";
    const tins = line.tins?.length ? formatTins(line.tins) : "";
    const price =
      Number.isFinite(line.costMinRm) && Number.isFinite(line.costMaxRm)
        ? `${formatRm(line.costMinRm)} – ${formatRm(line.costMaxRm)}`
        : "";
    const body = [tins, price].filter(Boolean).join(" — ");
    parts.push(`- ${brand}${name}${primerTag}${colourPart}${body ? `: ${body}` : ""}`);
  }

  // Only a real cost range gets a total; an enquiry-only plan never says
  // "Total: RM 0.00 – RM 0.00" (that would look like a fake price).
  const hasPricedLines = plan.lines.some((l) => !l.enquiry && Number.isFinite(l.costMinRm));
  if (hasPricedLines && Number.isFinite(plan.totalMinRm) && Number.isFinite(plan.totalMaxRm)) {
    parts.push(`Total: ${formatRm(plan.totalMinRm)} – ${formatRm(plan.totalMaxRm)} (estimated)`);
  }

  parts.push(STRINGS.price.disclaimer);

  if (config.prices_are_sample === true) {
    parts.push("(Sample prices – please confirm the real price.)");
  }

  parts.push("Sent from Tatchong Paint Planner");

  // Never ship "undefined"/"null"/"NaN" to a customer: drop any line that
  // degenerated into containing one (defensive; the lookups above already
  // skip missing parts).
  return parts.filter((line) => !/\b(?:undefined|null|NaN)\b/.test(line)).join("\n");
}

/**
 * WhatsApp click-to-chat URL for a quote.
 *
 * The number is stripped to digits; a leading 0 becomes 60 (Malaysian
 * mobile numbers like 012-345 6789 → 60123456789). An empty number — or
 * the shop's placeholder "+60XXXXXXXXX" — returns a URL without one, so
 * WhatsApp lets the customer pick the chat.
 */
export function buildWhatsAppUrl(text, rawNumber) {
  const raw = String(rawNumber || "");
  const isPlaceholder = /X/i.test(raw);
  const digits = raw.replace(/\D+/g, "");
  let number = digits;
  if (number.startsWith("0")) {
    number = `60${number.slice(1)}`;
  }
  const encoded = encodeURIComponent(text);
  if (!number || isPlaceholder) {
    return `https://wa.me/?text=${encoded}`;
  }
  return `https://wa.me/${number}?text=${encoded}`;
}
