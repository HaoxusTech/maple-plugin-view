import { test } from "node:test";
import assert from "node:assert/strict";
import { metrics, resolveMarket, takeaway, validateFocus } from "./focus.js";
const report = {
  days: [
    "2025-12-30",
    "2025-12-31",
    "2026-01-02",
    "2026-01-05",
    "2026-01-06",
    "2026-01-07",
  ],
  stocks: [
    { symbol: "ABC", units: 2, prices: [90, 100, 70, 80, 80, 90] },
    { symbol: "DEF", units: 1, prices: [50, 50, 51, 52, 53, 55] },
  ],
  benchmark: [98, 100, 101, 102, 104, 110],
};
const lookup = async (input) => ({
  ...report,
  stocks: report.stocks.map((s, i) => ({
    ...s,
    units: input.positions[i].units,
  })),
});
test("month spans the prior close and uses the same date for both paths", () => {
  const r = { ...report, view: { kind: "compare", period: "month" } };
  const m = metrics(r);
  assert.equal(m.start, 1);
  assert.equal(m.delta, -15);
  assert.equal(m.series.length, 5);
  assert.equal(m.reference.length, 5);
  assert.match(takeaway(r), /SPY.*\$40.00/);
  assert.match(takeaway({ ...r, benchmark: null }), /unavailable/);
  assert.equal(
    metrics({ ...r, view: { kind: "drivers", period: "day" } }).delta,
    22,
  );
});
test("selecting a price series uses the requested symbol and all observations", () => {
  const r = {
    ...report,
    view: { kind: "history", period: "year", symbol: "DEF" },
  };
  const m = metrics(r);
  assert.deepEqual(m.prices, report.stocks[1].prices);
  assert.equal(m.rate.toFixed(2), "10.00");
});
test("a scenario uses locked actuals and cannot edit shares or inject prices", async () => {
  const view = { kind: "scenario", percent: -15, symbol: "ABC" };
  const result = await resolveMarket(
    { source: "current", view },
    report,
    lookup,
  );
  const m = metrics(result.market);
  assert.equal(m.effect, -27);
  assert.equal(m.projected, 208);
  assert.equal(m.total, 235);
  for (const bad of [
    { ...view, percent: -101 },
    { ...view, prices: [1] },
    { ...view, symbol: "XYZ" },
  ])
    assert.throws(() => validateFocus(report, bad));
  await assert.rejects(
    resolveMarket(
      { source: "current", edit: { symbol: "ABC", units: 3 }, view },
      report,
      lookup,
    ),
  );
  assert.equal(report.stocks[0].units, 2);
});
test("corrections preserve unrelated positions, including through follow-ups", async () => {
  const edit = { symbol: "ABC", units: 1.5 };
  const change = await resolveMarket(
    { source: "current", edit },
    report,
    lookup,
  );
  const next = await resolveMarket(
    { source: "current", view: { kind: "exposure" } },
    change.market,
    lookup,
  );
  const m = metrics(next.market);
  assert.equal(m.total, 190);
  assert.equal(m.rows[1].units, 1);
  assert.equal(m.rows[0].weight.toFixed(1), "71.1");
  assert.equal(report.stocks[0].units, 2);
  await assert.rejects(
    resolveMarket(
      { source: "current", edit: { ...edit, symbol: "XYZ" } },
      report,
      lookup,
    ),
  );
});

test("explain the latest rebound without repeating the period summary", async () => {
  const view = { kind: "drivers", period: "month" };
  const first = await resolveMarket(
    { source: "current", view },
    report,
    lookup,
  );
  const next = await resolveMarket(
    { source: "current", view },
    first.market,
    lookup,
  );
  assert.notEqual(first.reply, next.reply);
  assert.match(next.reply, /Wednesday.*\$22.00.*\$37.00/);
});
test("show price history and request missing quantities for a personal gain", () => {
  const r = {
    ...report,
    stocks: [{ ...report.stocks[0], units: undefined }],
    view: { kind: "history", symbol: "ABC", period: "5d", accountImpact: true },
  };
  assert.equal(metrics(r).prices.length, 6);
  assert.match(takeaway(r), /shares/);
});
