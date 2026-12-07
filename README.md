# Tatchong Paint Planner

A web tool that helps a hardware-shop customer **buy exactly the paint they need (no over-buying)** and **see a colour on their own wall before buying**.

## Real user

Tatchong Hardware — a family hardware shop. Staff use the tool at the counter to answer "how much do I need?"; customers use it at home to plan a repaint and get a quote sent to the shop via WhatsApp.

## How to run

No build step, no dependencies. Serve the folder statically (ES modules need an HTTP server, not file://):

```sh
npx serve .
# or
python3 -m http.server 8000
```

Then open http://localhost:8000 (or the live deployment URL).

## Privacy

Wall photos are processed **only in the browser** (canvas). Photos are never uploaded, stored, or logged. No customer personal data is stored anywhere.

## Data

All product names, prices, and colour availability in `/data/*.json` are **SAMPLE placeholders** — the shop owner replaces them with real label data. The WhatsApp number comes from `data/config.json` and is never hard-coded in the JS.

### Data sources

Colour names, codes and approximate hex values in `data/colours.json` come from the public **Dulux Malaysia** and **Jotun Malaysia** colour pages. On-screen colours are approximate — screens and phone cameras render colour differently. Customers should confirm their final choice with a physical colour card in store.

To refresh the colour list from the reference dataset:

```sh
node scripts/import-colours.js <path-to-malaysia-colors.public.json>
```

The source file stays outside this repo.

## Tests

```sh
npm test
```

## Status (build week)

- [x] Project skeleton, sample data, homepage
- [x] F1 room input · F3 paint quantity · F4 cheapest tin combination — the tin optimiser picks the **lowest price → least leftover → fewest tins**
- [x] F5 basic wall colour preview (tap-to-fill, recolour, before/after)
- [x] F7 quote summary + WhatsApp send
