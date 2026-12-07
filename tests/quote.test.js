// Tests for js/quote.js: quote text and WhatsApp URL. Run with: node tests/quote.test.js
import { buildQuoteText, buildWhatsAppUrl } from "../js/quote.js";
import { planProject } from "../js/calc.js";
import { STRINGS } from "../js/strings.js";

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

// ---------- fixtures (real catalogue schema) ----------

const products = [
  {
    id: "interior-matt-a",
    name: "Interior Matt (TEST)",
    brand: "Jotun",
    category: "Interior Wall",
    price_status: "range",
    sizes: [
      { size_l: 1, price_min: 44.48, price_max: 50.55, samples: 4 },
      { size_l: 5, price_min: 158.28, price_max: 189.43, samples: 4 },
    ],
  },
  {
    id: "primer-a",
    name: "Primer (TEST)",
    brand: "Nippon Paint",
    category: "Primer & Sealer",
    price_status: "range",
    sizes: [
      { size_l: 1, price_min: 38, price_max: 42, samples: 2 },
      { size_l: 5, price_min: 150, price_max: 160, samples: 2 },
    ],
  },
];

const colours = [
  { brand: "Jotun", code: "1024", name: "Timeless", family: "neutral", hex: "#F0EDE4" },
  { brand: "Jotun", code: "4964", name: "Brisk Blue", family: "blue", hex: "#90BEE2" },
];

const baseConfig = {
  shop_name: "Tatchong Hardware",
  whatsapp_number: "012-345 6789",
  wastage_percent: 10,
  default_coats: 2,
  default_coverage_m2_per_l: 10,
  prices_are_sample: false,
};

function baseRoom(overrides) {
  return {
    name: "",
    length: 4,
    width: 3,
    height: 2.7,
    doors: 1,
    windows: 2,
    includeCeiling: false,
    condition: "painted",
    coats: 2,
    productId: "interior-matt-a",
    colourCode: "",
    ...overrides,
  };
}

// ---------- buildQuoteText ----------

console.log("buildQuoteText");

const rooms = [
  baseRoom({ name: "Living room", colourCode: "Jotun|1024" }),
  baseRoom({ name: "Bedroom", length: 3.5, width: 3, coats: 2, condition: "new" }),
];
const plan = planProject(rooms, products, baseConfig);
const quote = buildQuoteText({ plan, rooms, products, colours, config: baseConfig });

{
  const lines = quote.split("\n");
  check("starts with the shop greeting", lines[0] === "Hi Tatchong Hardware, I'd like a quote for:");
  check(
    "Rooms section lists both rooms (with the first room's colour)",
    lines.includes("Rooms:") &&
      lines.includes("- Living room: 4 × 3 × 2.7 m, 2 coats, Jotun (1024) Timeless") &&
      lines.includes("- Bedroom: 3.5 × 3 × 2.7 m, 2 coats"),
  );
  const withCeiling = baseRoom({ includeCeiling: true, colourCode: "Jotun|1024" });
  const ceilingPlan = planProject([withCeiling], products, baseConfig);
  const ceilingQuote = buildQuoteText({ plan: ceilingPlan, rooms: [withCeiling], products, colours, config: baseConfig });
  check("ceiling rooms say \", + ceiling\"", ceilingQuote.includes("- Room 1: 4 × 3 × 2.7 m, 2 coats, + ceiling"));
  check("ceiling joins the wall line (no separate ceiling line)", ceilingPlan.lines.length === 1, `${ceilingPlan.lines.length} lines`);
}

{
  // Every line's tins and price RANGE appear in the text, and the total.
  for (const line of plan.lines) {
    const tinsText = line.tins.map((t) => `${t.count} × ${t.litres} L`).join(" + ");
    check(`line "${line.productName}" tins present`, quote.includes(tinsText), tinsText);
    check(
      `line "${line.productName}" price range present`,
      quote.includes(`RM ${line.costMinRm.toFixed(2)} – RM ${line.costMaxRm.toFixed(2)}`),
      `RM ${line.costMinRm.toFixed(2)} – RM ${line.costMaxRm.toFixed(2)}`,
    );
  }
  check(
    "total range present, marked estimated",
    quote.includes(`Total: RM ${plan.totalMinRm.toFixed(2)} – RM ${plan.totalMaxRm.toFixed(2)} (estimated)`),
  );
  check("colour disclaimer present", quote.includes(STRINGS.price.disclaimer));
  check("no single-point total (never 'Total: RM' followed by one number)",
    !/Total: RM \d+\.\d\d\n/.test(quote));
}

{
  // Sample note only when prices_are_sample is true.
  const sampleConfig = { ...baseConfig, prices_are_sample: true };
  const sampleQuote = buildQuoteText({ plan, rooms, products, colours, config: sampleConfig });
  check("sample note present when prices_are_sample", sampleQuote.includes("(Sample prices – please confirm the real price.)"));
  check("sample note absent when prices are real", !quote.includes("Sample prices"));
}

{
  // Colours: a line with a colour shows brand (code) name; a line without
  // says "colour not chosen yet" (never on a primer line).
  const withColour = plan.lines.find((l) => l.colourCode);
  check("colour lines show brand (code) name", withColour && quote.includes("— Jotun (1024) Timeless"));
  const noColourRooms = [baseRoom({ name: "Plain" })];
  const noColourPlan = planProject(noColourRooms, products, baseConfig);
  const noColourQuote = buildQuoteText({ plan: noColourPlan, rooms: noColourRooms, products, colours, config: baseConfig });
  check("no-colour paint line says colour not chosen yet", noColourQuote.includes("Interior Matt (TEST) — colour not chosen yet:"));
  check("no-colour line still shows the product", noColourQuote.includes("- Jotun Interior Matt (TEST)"));
}

{
  // Primer lines never say "colour not chosen yet".
  const primerRooms = [baseRoom({ name: "New wall", condition: "new" })];
  const primerPlan = planProject(primerRooms, products, baseConfig);
  const primerQuote = buildQuoteText({ plan: primerPlan, rooms: primerRooms, products, colours, config: baseConfig });
  check("primer line has no colour note", !primerQuote.includes("Primer (TEST) (Primer) — colour not chosen yet"));
  check("primer line is still marked (Primer)", primerQuote.includes("Primer (TEST) (Primer):"));
}

{
  // Room labels match the room cards.
  const titledRooms = [
    baseRoom({ name: "", title: "Room 2", colourCode: "Jotun|1024" }),
    baseRoom({ name: "Kids' room & study", title: "Room 5", includeCeiling: true, condition: "new" }),
  ];
  const titledPlan = planProject(titledRooms, products, baseConfig);
  const titledQuote = buildQuoteText({ plan: titledPlan, rooms: titledRooms, products, colours, config: baseConfig });
  check("unnamed room uses its card title (Room 2)", titledQuote.includes("- Room 2: 4 × 3 × 2.7 m, 2 coats"));
  check("no fallback to list position (not Room 1)", !titledQuote.includes("- Room 1:"));
  check("named room still uses its name", titledQuote.includes("- Kids' room & study: 4 × 3 × 2.7 m, 2 coats"));
}

{
  // Each room's colour appears in the Rooms list.
  const colourRooms = [
    baseRoom({ name: "Living room", colourCode: "Jotun|1024" }),
    baseRoom({ name: "Bedroom", length: 3.5, width: 3, condition: "new" }),
  ];
  const colourPlan = planProject(colourRooms, products, baseConfig);
  const colourQuote = buildQuoteText({ plan: colourPlan, rooms: colourRooms, products, colours, config: baseConfig });
  check("room colour appears in the Rooms list", colourQuote.includes("- Living room: 4 × 3 × 2.7 m, 2 coats, Jotun (1024) Timeless"));
  check("room without colour has no colour part", colourQuote.includes("- Bedroom: 3.5 × 3 × 2.7 m, 2 coats\n"));
}

{
  // Robustness: never undefined/null/NaN anywhere.
  const brokenPlan = {
    lines: [
      {
        productId: "missing-product",
        productName: "Interior Matt (TEST)",
        category: "Interior Wall",
        colourCode: "Jotun|4964",
        coats: 2,
        area_m2: 32.9,
        litres: 7.238,
        tins: [{ litres: 5, count: 1 }, { litres: 1, count: 3 }],
        costMinRm: 315,
        costMaxRm: 341.9,
        leftoverLitres: 1.762,
      },
    ],
    totalMinRm: 315,
    totalMaxRm: 341.9,
  };
  const brokenQuote = buildQuoteText({ plan: brokenPlan, rooms: [baseRoom({})], products, colours, config: baseConfig });
  check(
    "output never contains undefined/null/NaN",
    !/\b(?:undefined|null|NaN)\b/.test(brokenQuote),
    brokenQuote.split("\n").filter((l) => /undefined|null|NaN/.test(l)).join(" | ") || "(clean)",
  );
}

{
  // Footer.
  check("ends with the planner footer", quote.endsWith("Sent from Tatchong Paint Planner"));
}

// ---------- buildWhatsAppUrl ----------

console.log("buildWhatsAppUrl");

{
  const url = buildWhatsAppUrl("hello", "");
  check("empty number → no number in URL", url === `https://wa.me/?text=${encodeURIComponent("hello")}`, url);
}

{
  // The shop's documented placeholder must behave like "no number yet".
  const url = buildWhatsAppUrl("hello", "+60XXXXXXXXX");
  check("placeholder +60XXXXXXXXX → no number in URL", url === `https://wa.me/?text=${encodeURIComponent("hello")}`, url);
}

{
  const url = buildWhatsAppUrl("hello", "+60 12-345 6789");
  check("+60 12-345 6789 → 60123456789", url === "https://wa.me/60123456789?text=hello", url);
  const url2 = buildWhatsAppUrl("hello", "012-345 6789");
  check("012-345 6789 → 60123456789", url2 === "https://wa.me/60123456789?text=hello", url2);
}

{
  const multi = buildWhatsAppUrl("line1\nline2 & more", "");
  check("newline encodes as %0A", multi.includes("line1%0Aline2"), multi);
  check("& encodes as %26", multi.includes("%26%20more") || multi.includes("%26more"), multi);
}

{
  // Primer on enquiry: when no priced "Primer & Sealer" product exists,
  // each primer-needing room's line is followed by the enquiry sentence.
  const enquirePrimers = products.map((p) =>
    p.category === "Primer & Sealer" ? { ...p, price_status: "enquire", sizes: [] } : p,
  );
  const primerRooms = [
    baseRoom({ name: "Living room", condition: "new" }),
    baseRoom({ name: "", title: "Room 3", condition: "stains", length: 3.5, width: 3 }),
    baseRoom({ name: "Bedroom", condition: "painted" }),
  ];
  const enquiryPlan = planProject(primerRooms, enquirePrimers, baseConfig);
  const enquiryQuote = buildQuoteText({ plan: enquiryPlan, rooms: primerRooms, products: enquirePrimers, colours, config: baseConfig });
  check(
    "primer-needing rooms get the enquiry sentence",
    enquiryQuote.includes("  Living room: Primer / sealer: 1 coat needed, price on enquiry, ask the shop") &&
      enquiryQuote.includes("  Room 3: Primer / sealer: 1 coat needed, price on enquiry, ask the shop"),
    enquiryQuote.split("\n").slice(1, 8).join(" | "),
  );
  check("rooms without a primer condition get no enquiry sentence", !enquiryQuote.includes("  Bedroom: Primer"));
  // With a priced primer stocked, no enquiry sentence appears anywhere.
  check("priced primer → no enquiry sentence", !quote.includes("Primer / sealer: 1 coat needed"));
}

if (failures > 0) {
  console.error(`\n${failures} of ${checks} checks failed.`);
  process.exit(1);
}
console.log(`\nAll ${checks} checks passed.`);
