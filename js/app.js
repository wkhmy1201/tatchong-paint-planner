import { fetchJson, $ } from "./ui.js";

async function init() {
  try {
    const config = await fetchJson("data/config.json");
    $("#shop-name").textContent = config.shop_name || "Tatchong Hardware";
    document.title = `${config.shop_name || "Tatchong Hardware"} — Paint Planner`;
  } catch (error) {
    console.warn("Config not loaded, using defaults:", error);
  }
}

init();
