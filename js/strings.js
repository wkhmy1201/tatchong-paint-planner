// All user-visible strings for the paint catalogue and shared price
// display, in one file so Bahasa Melayu / 中文 translations can be added
// later without touching component code.

export const STRINGS = {
  // Shared price display (catalogue + planner)
  price: {
    disclaimer: "Price varies by colour. Final price is confirmed in store after colour matching.",
    onEnquiry: "Price on enquiry",
    from: (value) => `From RM ${value}`,
    range: (min, max) => `RM ${min} – RM ${max}`,
    estimatedCost: (min, max) => `Estimated cost: RM ${min} – RM ${max}`,
    exteriorEnquiry: "Exterior paint: price on enquiry, ask the shop",
    exteriorAsk: "Ask the shop on WhatsApp",
    primerEnquiry: "Primer / sealer: 1 coat needed, price on enquiry, ask the shop",
  },

  // Catalogue page (#/paints)
  catalogue: {
    title: "Paint catalogue",
    lead: "Browse our paints by brand and category. Every can is tinted to your colour in store.",
    searchLabel: "Search by product name",
    searchPlaceholder: "e.g. Easywash",
    brandFilterLabel: "Brand",
    allBrands: "All brands",
    categoryFilterLabel: "Category",
    allCategories: "All categories",
    pricedOnly: "Show items with price only",
    sortLabel: "Sort by",
    sortNameAZ: "Name A–Z",
    sortPriceLow: "Lowest starting price",
    resultCount: (count) => `${count} product${count === 1 ? "" : "s"}`,
    noResults: "No products match these filters. Try clearing one or more filters.",
    sizesLabel: "Available sizes",
    backToCatalogue: "All paints",
    notFoundTitle: "Product not found",
    notFoundBody: "This paint is not in the catalogue. It may have been removed.",
    backHome: "Back to the catalogue",
  },

  // Product detail page (#/paints/:id)
  product: {
    sizeHeading: "Can size",
    priceHeading: "Price range",
    askButton: "Ask about this paint",
    whatsappTemplate: (name, size) =>
      `Hi Tatchong, I'm interested in ${name}${size ? ` ${size}` : ""}. Colour: ___`,
    notePrefix: "Note",
  },
};
