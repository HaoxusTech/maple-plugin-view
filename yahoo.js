import { marketReport } from "./modules/maple-view/skills/maple-view/market.js";

// Trusted local host only. The approved skill has no network client.
export function yahoo(input) {
  return marketReport(input, async (symbol) => {
    const url =
      "https://query1.finance.yahoo.com/v8/finance/chart/" +
      encodeURIComponent(symbol) +
      "?interval=1d&range=1y";
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 Maple-View" },
      signal: AbortSignal.timeout(8000),
      redirect: "error",
    });
    if (!res.ok) throw Error("Yahoo Finance unavailable");
    return res.json();
  });
}
