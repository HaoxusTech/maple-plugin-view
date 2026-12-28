import { z } from "zod";

const position = z.strictObject({
  symbol: z.string().regex(/^[A-Z][A-Z0-9.-]{0,9}$/),
  units: z.number().positive().max(1e9).optional(),
});
export const request = z
  .strictObject({
    source: z.literal("yahoo"),
    positions: z.array(position).min(1).max(12),
    sample: z.boolean().optional(),
  })
  .refine(
    ({ positions: p }) =>
      new Set(p.map((x) => x.symbol)).size === p.length &&
      p.every((x) => Boolean(x.units) === Boolean(p[0].units)),
  );

const date = (t) => new Date(t * 1000).toISOString().slice(0, 10);
export function history(symbol, payload) {
  const data = payload.chart.result[0],
    m = data.meta;
  const times = data.timestamp,
    closes = data.indicators.quote[0].close;
  if (
    m.symbol !== symbol ||
    m.currency !== "USD" ||
    m.exchangeTimezoneName !== "America/New_York" ||
    !Number.isSafeInteger(m.regularMarketTime) ||
    times.length < 6 ||
    times.length > 265 ||
    times.length !== closes.length ||
    times.some((t) => !Number.isSafeInteger(t)) ||
    date(times.at(-1)) !== date(m.regularMarketTime)
  )
    throw Error("Not a current US dollar series");
  const days = times.map(date);
  if (
    days.some((d, i) => i && d <= days[i - 1]) ||
    closes.some((n) => !Number.isFinite(n) || n < 0.01 || n > 1e8)
  )
    throw Error("Incomplete closing prices");
  return {
    symbol,
    days,
    prices: closes.map((n) => Math.round(n * 100) / 100),
    asOf: m.regularMarketTime,
  };
}

// The host supplies an authorized reader. Only public symbols leave the host.
export async function marketReport(input, read) {
  const { positions, sample } = request.parse(input);
  const stocks = await Promise.all(
    positions.map(async ({ symbol, units }) => {
      const { days, prices, asOf } = history(symbol, await read(symbol));
      return { symbol, units, days, prices, asOf };
    }),
  );
  const days = stocks[0].days;
  if (
    stocks.some(
      (s) =>
        s.units &&
        s.prices.some((n) => n * s.units < 0.01 || n * s.units > 1e12),
    )
  )
    throw Error("Unsupported position value");
  if (stocks.some((s) => s.days.join() !== days.join()))
    throw Error("Sessions do not match");
  let benchmark = stocks.find((s) => s.symbol === "SPY")?.prices ?? null;
  if (positions[0].units && !benchmark) {
    try {
      const spy = history("SPY", await read("SPY"));
      if (spy.days.join() === days.join()) benchmark = spy.prices;
    } catch {
      // A reference series must never prevent publishing verified positions.
    }
  }
  return {
    benchmark,
    type: "market",
    sample,
    days,
    asOf: Math.min(...stocks.map((s) => s.asOf)),
    stocks: stocks.map(({ symbol, units, prices }) => ({
      symbol,
      units,
      prices,
    })),
  };
}
export function describe(report) {
  const { stocks, days } = report;
  if (stocks[0].units) {
    const { start, delta, values, rows, spread } = performanceSummary(
      report,
      20,
    );
    const daily = values.at(-1) - values.at(-2);
    const move = (n) =>
      n === 0 ? "was flat" : (n > 0 ? "gained " : "lost ") + usd(Math.abs(n));
    const driver = rows.reduce((a, b) =>
      Math.abs(a.impact) >= Math.abs(b.impact) ? a : b,
    );
    const comparison =
      spread == null
        ? "SPY comparison unavailable."
        : Math.abs(spread) < 0.005
          ? "The price return matched SPY to two decimals."
          : "That was " +
            Math.abs(spread).toFixed(2) +
            " percentage points " +
            (spread < 0 ? "behind" : "ahead of") +
            " SPY.";
    return (
      (report.sample ? "Sample portfolio. " : "") +
      "With current quantities, the portfolio " +
      move(daily) +
      " on " +
      days.at(-1) +
      (daily * delta < 0 ? ", but " : ", and ") +
      move(delta) +
      " since " +
      days[start] +
      ". The largest contributor was " +
      driver.symbol +
      " (" +
      usd(driver.impact) +
      "). " +
      comparison
    );
  }
  const moves = stocks.map(({ symbol, prices }) => {
    const last = prices.at(-1);
    return {
      symbol,
      last,
      period: 100 * (last / prices[0] - 1),
      day: 100 * (last / prices.at(-2) - 1),
    };
  });
  const direction = (n) =>
    n === 0 ? "flat" : (n > 0 ? "up " : "down ") + Math.abs(n).toFixed(2) + "%";
  if (moves.length === 1) {
    const { last, period, day } = moves[0];
    return (
      "At $" +
      last.toFixed(2) +
      " on " +
      days.at(-1) +
      ", the stock was " +
      direction(day) +
      " from the previous close and " +
      direction(period) +
      " since " +
      days[0] +
      "."
    );
  }
  moves.sort((a, b) => b.period - a.period);
  return (
    "From " +
    days[0] +
    " to " +
    days.at(-1) +
    ", " +
    moves[0].symbol +
    " was " +
    direction(moves[0].period) +
    " and " +
    moves.at(-1).symbol +
    " was " +
    direction(moves.at(-1).period) +
    ". These were the highest and lowest price returns in this group."
  );
}

const usd = (n) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const returns = (values) => values.map((v) => 100 * (v / values[0] - 1));

export function performanceSummary({ stocks, days, benchmark }, sessions) {
  const start = Math.max(0, days.length - 1 - sessions);
  // Round the value of each position once per date before taking differences.
  const cents = (s, i) =>
    Math.round(Math.round(s.prices.at(i) * 100) * s.units);
  const values = days.map(
    (_, i) => stocks.reduce((v, s) => v + cents(s, i), 0) / 100,
  );
  const series = returns(values.slice(start));
  const reference = benchmark ? returns(benchmark.slice(start)) : null;
  const spread = reference ? series.at(-1) - reference.at(-1) : null;
  const rows = stocks.map((s) => ({
    ...s,
    impact: (cents(s, -1) - cents(s, start)) / 100,
  }));
  const delta = Math.round((values.at(-1) - values[start]) * 100) / 100;
  const gains = rows.filter((s) => s.impact > 0),
    losses = rows.filter((s) => s.impact < 0);
  const sum = (items) => items.reduce((n, s) => n + s.impact, 0);
  const largest = rows.reduce((best, s) =>
    Math.abs(s.impact) > Math.abs(best.impact) ? s : best,
  );
  let insight = "All positions ended unchanged.";
  if (gains.length && losses.length) {
    const count = (n) => (n === 1 ? "One holding" : n + " holdings");
    insight =
      count(gains.length) +
      " gained " +
      usd(sum(gains)) +
      " while " +
      (losses.length === 1 ? "one holding" : losses.length + " holdings") +
      " lost " +
      usd(-sum(losses)) +
      ".";
  } else if (delta !== 0) {
    insight =
      "The largest " +
      (delta > 0 ? "gain" : "loss") +
      " accounted for " +
      ((100 * largest.impact) / delta).toFixed(1) +
      "% of the move.";
  }
  return { values, start, delta, series, reference, spread, rows, insight };
}
