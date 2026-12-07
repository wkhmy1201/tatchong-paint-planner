# Tatchong Paint Planner

A web tool that helps a hardware-shop customer **buy exactly the paint they need (no over-buying)** and **see a colour on their own wall before buying**.

## Problem

Customers over-buy paint — they guess the quantity and round up "to be safe" — and they cannot picture how a colour will look on their own wall, so they stick to white or pick the wrong colour.

## Real user

Staff and customers of **Tatchong Hardware**, a family-run paint and hardware shop in Kepong. Staff use it at the counter to answer "how much do I need?" and "what would this look like?"; customers use it at home to plan a repaint and send the quote to the shop on WhatsApp.

## How to use

1. **Plan** — add your rooms (size, doors, windows, coats). The planner computes the litres needed per product and finds the cheapest mix of tin sizes, with a price range.
2. **Preview** — take a photo of your wall, tap the wall, and see the chosen colour painted on it, keeping the real shadows and lighting. Compare before/after and save the image.
3. **Quote** — send the plan to the shop on WhatsApp, or copy it to the clipboard.
4. **Catalogue** — browse the Paints catalogue: 59 products and 5,666 colours with cross-brand similar-colour suggestions.

## Data

- **Prices** in `data/products.json` are the shop's real price ranges — price varies by colour, and the final price is confirmed in store.
- **Coverage** of 10 m²/L is a placeholder for the shop to confirm.
- **Colours**: 5,666 Dulux, Jotun and Nippon Paint colours, from the brands' public Malaysian colour pages. On-screen colours are approximate — confirm the final choice with a physical colour card in store.

## Privacy

Photos are processed **only in the browser** (canvas). Photos are never uploaded, stored, or logged. No customer personal data is collected anywhere.

## Tech

Static HTML + CSS + vanilla JavaScript (ES modules), deployed on **Cloudflare Pages**. No backend, no database, no API keys.

The biggest challenge was the realistic on-device wall recolour: keeping the wall's real shadows, blending soft paint edges, and stopping the fill at faint wall/ceiling corners — all in plain JS on a phone.

## How to run

No build step, no dependencies. Serve the folder statically (ES modules need an HTTP server, not `file://`):

```sh
npx serve .
# or
python3 -m http.server 8000
```

## Tests

```sh
npm test
```

## Live URL

https://tatchong-paint-planner.pages.dev

## Status

Done: F1 (room input), F2 (simple), F3 (paint quantity), F4 (cheapest tin combination), F5 (wall colour preview), F7 (quote + WhatsApp), paint catalogue, cross-brand similar colours.

Cut for time: F6 (colour match from photo), staff mode, multi-language.
