import { z } from "zod";
import {
  request,
  performanceSummary,
} from "./modules/maple-view/skills/maple-view/market.js";

const ticker = z.string().regex(/^[A-Z][A-Z0-9.-]{0,9}$/);
const period = z.enum(["day", "month", "5d", "20d", "year"]);
const windowed = { period: period.default("20d") };
const focus = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("history"),
    symbol: ticker,
    accountImpact: z.boolean().optional(),
    ...windowed,
  }),
  z.strictObject({ kind: z.literal("compare"), ...windowed }),
  z.strictObject({ kind: z.literal("drivers"), ...windowed }),
  z.strictObject({
    kind: z.literal("scenario"),
    symbol: ticker,
    percent: z.number().min(-100).max(100),
  }),
  z.strictObject({ kind: z.literal("exposure") }),
  z.strictObject({ kind: z.literal("holdings") }),
]);
const edit = z.strictObject({
  symbol: ticker,
  units: z.number().positive().max(1e9),
});
const current = z.strictObject({
  source: z.literal("current"),
  edit: edit.optional(),
});
export const positionsOf = (report) =>
  request.parse({
    source: "yahoo",
    sample: report.sample,
    positions: report.stocks.map(({ symbol, units }) => ({ symbol, units })),
  });

export function validateFocus(report, input) {
  const view = focus.parse(input);
  if (view.symbol && !report.stocks.some((s) => s.symbol === view.symbol))
    throw Error("Choose a symbol in the current view.");
  if (!report.stocks[0].units && view.kind !== "history")
    throw Error("I need the share counts to show the portfolio.");
  if (view.period) intervals(report.days, view.period);
  return view;
}
export function intervals(days, period) {
  if (period === "month") {
    const month = days.at(-1).slice(0, 7);
    const i = days.findIndex((d) => d.startsWith(month));
    if (i <= 0) throw Error("The previous month’s close is unavailable.");
    return days.length - i;
  }
  return Math.min(
    days.length - 1,
    { day: 1, "5d": 5, "20d": 20, year: days.length - 1 }[period],
  );
}
export function metrics(report) {
  const { view, stocks, days } = report;
  const sessions = intervals(days, view.period ?? "day");
  const start = days.length - 1 - sessions;
  const selected = stocks.find((s) => s.symbol === view.symbol);
  const prices = selected?.prices.slice(start);
  if (view.kind === "history")
    return {
      start,
      selected,
      prices,
      rate: 100 * (prices.at(-1) / prices[0] - 1),
    };
  const summary = performanceSummary(report, sessions);
  const total = summary.values.at(-1);
  const rows = summary.rows
    .map((s) => {
      const value =
        Math.round(Math.round(s.prices.at(-1) * 100) * s.units) / 100;
      return { ...s, value, weight: (100 * value) / total };
    })
    .sort((a, b) => b.value - a.value);
  const result = { ...summary, total, rows };
  if (view.kind === "scenario") {
    const stock = rows.find((r) => r.symbol === view.symbol);
    const after = Math.round(
      (Math.round(stock.prices.at(-1) * 100) *
        stock.units *
        (100 + view.percent)) /
        100,
    );
    const effect = (after - Math.round(stock.value * 100)) / 100;
    return {
      ...result,
      effect,
      projected: Math.round((total + effect) * 100) / 100,
    };
  }
  return result;
}
const usd = (n) =>
  Math.abs(n).toLocaleString("en-US", { style: "currency", currency: "USD" });
export function takeaway(report, edited, previousView) {
  const { view } = report;
  const m = metrics(report);
  if (edited)
    return (
      "I updated " +
      edited.symbol +
      " in this workspace and recalculated the portfolio."
    );
  switch (view.kind) {
    case "drivers": {
      const ranked = m.rows.slice().sort((a, b) => b.impact - a.impact);
      const best = ranked[0],
        worst = ranked.at(-1);
      if (best.impact === 0 && worst.impact === 0)
        return "All positions ended unchanged.";
      if (
        previousView?.kind === "drivers" &&
        previousView.period === view.period &&
        m.delta < 0 &&
        m.values.at(-1) > m.values.at(-2)
      ) {
        const day = new Date(report.days.at(-1) + "T12:00Z").toLocaleDateString(
          "en-US",
          {
            weekday: "long",
            timeZone: "UTC",
          },
        );
        const gain = m.values.at(-1) - m.values.at(-2);
        return (
          day +
          "’s gain recovered " +
          usd(gain) +
          " of the " +
          usd(gain - m.delta) +
          " lost earlier in the period."
        );
      }
      if (best.impact > 0 && worst.impact < 0) {
        if (!m.delta) return "The gains exactly offset the losses.";
        return m.delta < 0
          ? worst.symbol +
              " was the biggest drag. Gains led by " +
              best.symbol +
              " only partly offset the losses."
          : best.symbol +
              " led the gains, outweighing losses led by " +
              worst.symbol +
              ".";
      }
      return m.delta > 0
        ? best.symbol + " contributed the most to the gain."
        : worst.symbol + " accounted for the largest loss.";
    }
    case "compare": {
      if (!m.reference)
        return "Matching SPY prices are unavailable. I’ve kept the portfolio history visible.";
      const gap = Math.round(m.values[m.start] * m.spread) / 100;
      return gap === 0
        ? "Both ended at the same value to the cent."
        : (gap < 0 ? "SPY" : "Your portfolio") +
            " would have finished " +
            usd(gap) +
            " ahead on the same starting amount.";
    }
    case "history": {
      if (view.accountImpact && !m.selected.units)
        return "This shows the stock price. To work out your gain or loss, how many shares did you hold and when did you trade?";
      const low = Math.min(...m.prices),
        end = m.prices.at(-1);
      const rebound = 100 * (end / low - 1);
      if (rebound >= 1 && m.prices.indexOf(low) > 0)
        return (
          "The price recovered " +
          rebound.toFixed(1) +
          "% from its " +
          new Date(
            report.days[m.start + m.prices.indexOf(low)] + "T12:00Z",
          ).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            timeZone: "UTC",
          }) +
          " low."
        );
      const high = Math.max(...m.prices);
      return end === high
        ? "The latest price is the high for this period."
        : "The latest price is " +
            (100 * (1 - end / high)).toFixed(1) +
            "% below the period high.";
    }
    case "scenario": {
      const position = m.rows.find((s) => s.symbol === view.symbol);
      return (
        "Each 1% move in " +
        position.symbol +
        " changes this portfolio by about " +
        usd(position.value / 100) +
        "."
      );
    }
    case "exposure": {
      const top = m.rows[0],
        loss = top.weight / 10;
      return (
        (top.weight > 50
          ? "One position outweighs all the others combined. "
          : "") +
        "A 10% drop in " +
        top.symbol +
        " alone would reduce the portfolio by " +
        loss.toFixed(2) +
        "%."
      );
    }
    default:
      return m.rows.length > 1
        ? m.rows[0].symbol + " is your largest holding."
        : "Select the holding to inspect its price history.";
  }
}
export async function resolveMarket(input, previous, lookup) {
  const { view, ...raw } = input;
  let positions, edited;
  if (raw.source === "current") {
    if (!previous) throw Error("There is no active portfolio.");
    edited = current.parse(raw).edit;
    positions = positionsOf(previous);
    if (edited) {
      if (view && view.kind !== "holdings")
        throw Error("Corrections require the holdings view.");
      const item = positions.positions.find((p) => p.symbol === edited.symbol);
      if (!item || !item.units) throw Error("That holding is unavailable.");
      item.units = edited.units;
    }
  } else {
    positions = request.parse(raw);
    if (previous?.stocks[0].units && view?.kind === "scenario") {
      const prior = positionsOf(previous);
      if (
        positions.positions.length !== prior.positions.length ||
        !prior.positions.every((p) =>
          positions.positions.some(
            (q) => p.symbol === q.symbol && p.units === q.units,
          ),
        )
      )
        throw Error("A scenario cannot replace existing holdings.");
      positions = prior;
    }
  }
  const report = await lookup(positions);
  report.view = validateFocus(
    report,
    view ??
      (report.stocks[0].units
        ? { kind: "holdings" }
        : { kind: "history", symbol: report.stocks[0].symbol, period: "year" }),
  );
  return {
    market: report,
    scene: null,
    reply: takeaway(report, edited, previous?.view),
  };
}
