import { test } from "node:test";
import assert from "node:assert/strict";
import {
  marketReport,
  describe,
} from "./modules/maple-view/skills/maple-view/market.js";

const input = { source: "yahoo", positions: [{ symbol: "IBM" }] };
function quote(symbol, offset = 0) {
  const timestamp = [1, 2, 3, 4, 5, 8].map(
    (d) => Date.UTC(2026, 5, d + offset, 14) / 1000,
  );
  return {
    chart: {
      result: [
        {
          meta: {
            symbol,
            currency: "USD",
            exchangeTimezoneName: "America/New_York",
            regularMarketTime: timestamp.at(-1) + 500,
          },
          timestamp,
          indicators: { quote: [{ close: [100, 101, 99, 102, 104, 103] }] },
        },
      ],
    },
  };
}
test("Yahoo skill asks only for symbols and uses dated prices for the answer", async () => {
  const report = await marketReport(input, (...args) => {
    assert.deepEqual(args, ["IBM"]);
    return quote(args[0]);
  });
  assert.equal(report.days.length, 6);
  assert.match(describe(report), /down 0.96% .*up 3.00%/);
});
test("Reject missing observations, unsupported currency, misaligned days and caller URLs", async () => {
  const partial = quote("IBM");
  partial.chart.result[0].indicators.quote[0].close[2] = null;
  await assert.rejects(marketReport(input, () => partial));
  const cad = quote("IBM");
  cad.chart.result[0].meta.currency = "CAD";
  await assert.rejects(marketReport(input, () => cad));
  await assert.rejects(
    marketReport(
      { ...input, positions: [{ symbol: "IBM" }, { symbol: "ADBE" }] },
      (s) => quote(s, s === "IBM" ? 0 : 1),
    ),
  );
  let called = false;
  await assert.rejects(
    marketReport({ ...input, url: "https://example.org" }, () => {
      called = true;
    }),
  );
  assert.equal(called, false);
});
import { performanceSummary } from "./modules/maple-view/skills/maple-view/market.js";

test("daily gains can coexist with a loss against SPY over the whole period", () => {
  const r = performanceSummary(
    {
      days: [1, 2, 3],
      benchmark: [100, 101, 102],
      stocks: [
        { prices: [1093.83, 1019.7, 1041.02], units: 3.5 },
        { prices: [223.88, 270.82, 276.58], units: 2 },
        { prices: [221.68, 202.45, 205.09], units: 4 },
      ],
    },
    20,
  );
  assert.equal(r.delta, -145.8);
  assert.deepEqual(
    r.rows.map((x) => x.impact),
    [-184.84, 105.4, -66.36],
  );
  assert.equal(r.values.at(-1), 5017.09);
  assert.equal(r.spread.toFixed(2), "-4.82");
  assert.match(r.insight, /251.20/);
});
test("unavailable or misaligned SPY never displaces supported positions", async () => {
  for (const offset of [1, null, 0]) {
    const data = await marketReport(
      { source: "yahoo", positions: [{ symbol: "IBM", units: 2 }] },
      (s) => {
        if (s === "SPY" && offset === null) throw Error("offline");
        return quote(s, s === "SPY" ? offset : 0);
      },
    );
    const r = performanceSummary(data, 5);
    assert.equal(r.spread, offset === 0 ? 0 : null);
    assert.equal(r.delta, 6);
  }
});
test("held SPY remains in portfolio and supplies the reference without a second fetch", async () => {
  const calls = [];
  const report = await marketReport(
    {
      source: "yahoo",
      positions: [
        { symbol: "SPY", units: 2 },
        { symbol: "IBM", units: 1 },
      ],
    },
    (symbol) => {
      calls.push(symbol);
      const payload = quote(symbol);
      if (symbol === "IBM")
        payload.chart.result[0].indicators.quote[0].close[5] = 97;
      return payload;
    },
  );
  assert.deepEqual(calls, ["SPY", "IBM"]);
  const r = performanceSummary(report, 5);
  assert.equal(r.values.at(-1), 303);
  assert.equal(r.spread.toFixed(2), "-2.00");
});
