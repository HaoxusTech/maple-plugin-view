import { performanceSummary } from "./modules/maple-view/skills/maple-view/market.js";
import React, { useEffect, useRef, useState } from "react";
import { init, use } from "echarts/core";
import { LineChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { ArrowUpRight } from "lucide-react";
import "./market.css";
use([LineChart, GridComponent, TooltipComponent, CanvasRenderer]);

const money = (n) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const signed = (n) => (n > 0 ? "+" : "") + money(n);
const pct = (n) => (n > 0 ? "+" : "") + n.toFixed(2) + "%";
const change = (v) => v.at(-1) - v.at(-2);
const relative = (v) => (100 * change(v)) / v.at(-2);
const tone = (n) => (n < 0 ? "loss" : "gain");
const dayLabel = (d) =>
  new Date(d + "T12:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

function Trend({ values, days, reference, comparison }) {
  const ref = useRef(null);
  useEffect(() => {
    const chart = init(ref.current);
    const format = comparison ? pct : money;
    const color = comparison
      ? "#354ec5"
      : values.at(-1) >= values[0]
        ? "#00836b"
        : "#ce454b";
    chart.setOption({
      animationDuration: 380,
      grid: { left: 4, right: 15, top: 22, bottom: 12, containLabel: true },
      tooltip: {
        trigger: "axis",
        confine: true,
        renderMode: "richText",
        valueFormatter: format,
      },
      xAxis: {
        type: "category",
        data: days.map(dayLabel),
        boundaryGap: false,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#64748b", margin: 16, hideOverlap: true },
      },
      yAxis: {
        type: "value",
        scale: true,
        splitNumber: 4,
        axisLabel: {
          color: "#64748b",
          formatter: (v) =>
            comparison
              ? v.toLocaleString("en-US") + "%"
              : "$" + v.toLocaleString("en-US"),
        },
        splitLine: { lineStyle: { color: "#e8edf2", type: "dashed" } },
      },
      series: [
        {
          type: "line",
          name: comparison ? "Holdings" : "Price",
          data: values,
          showSymbol: false,
          symbol: "circle",
          symbolSize: 9,
          itemStyle: { color },
          lineStyle: { width: 3, color },
          areaStyle: {
            color: {
              type: "linear",
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: color + "49" },
                { offset: 1, color: color + "02" },
              ],
            },
          },
        },
        ...(reference
          ? [
              {
                name: "SPY",
                type: "line",
                data: reference,
                showSymbol: false,
                itemStyle: { color: "#b46a12" },
                lineStyle: { width: 2, type: "dashed", color: "#b46a12" },
              },
            ]
          : []),
      ],
    });
    const ob = new ResizeObserver(() => chart.resize());
    ob.observe(ref.current);
    return () => {
      ob.disconnect();
      chart.dispose();
    };
  }, [days, values, reference, comparison]);
  return (
    <div
      ref={ref}
      className="trend"
      role="img"
      aria-label={days
        .map(
          (d, i) =>
            dayLabel(d) +
            " " +
            (comparison ? pct : money)(values[i]) +
            (reference ? " vs " + pct(reference[i]) : ""),
        )
        .join(", ")}
    />
  );
}

import Portfolio from "./Portfolio.jsx";
export default function Market(props) {
  return props.report.view ? (
    <Portfolio {...props} Trend={Trend} />
  ) : (
    <ReportMarket {...props} />
  );
}
function ReportMarket({ report }) {
  const { stocks, days, asOf, sample } = report;
  const owned = stocks[0].units != null;
  const [choice, choose] = useState(null);
  const selected =
    stocks.find((s) => s.symbol === choice) ?? (!owned ? stocks[0] : null);
  const [sessions, setSessions] = useState(20);
  const summary = owned ? performanceSummary(report, sessions) : null;
  const total = summary?.values;
  const values = selected ? selected.prices : total;
  const end = values.at(-1);
  const offset = Math.max(0, days.length - 1 - sessions);
  const comparison = owned && !selected;
  const currentRows = summary?.rows ?? stocks;
  const periodLabel = sessions === 365 ? "1 year" : sessions + " sessions";
  const when = new Date(asOf * 1000).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  });
  const stale = Date.now() / 1000 - asOf > 3 * 86400;
  const rows = owned
    ? [...currentRows].sort(
        (a, b) => b.units * b.prices.at(-1) - a.units * a.prices.at(-1),
      )
    : currentRows;
  return (
    <div className="market">
      <div className="stamp">
        <span>{sample ? "Sample holdings" : "Yahoo Finance"} · USD</span>
        <span>
          {stale ? "Older quote · " : "As of "}
          {when} ET
        </span>
      </div>
      <div className="headline">
        <div>
          <h1>
            {selected
              ? stocks.length === 1 && !owned
                ? selected.symbol + " price"
                : "Selected share price"
              : "Portfolio value"}
          </h1>
          <strong>{money(end)}</strong>
          <div className={tone(change(values))}>
            {signed(change(values))} ({pct(relative(values))}){" "}
            <span>since previous close</span>
          </div>
        </div>
        <div className="period">
          {[5, 20, 365].map((v) => (
            <button
              key={v}
              aria-pressed={sessions === v}
              onClick={() => setSessions(v)}
            >
              {v === 365 ? "1 year" : v + " days"}
            </button>
          ))}
        </div>
      </div>
      {comparison && (
        <div className="finding" aria-live="polite">
          <b>
            {signed(summary.delta)} over {days.length - offset - 1} trading
            sessions
          </b>
          <span>{summary.insight}</span>
        </div>
      )}
      {comparison && (
        <div className="legend">
          <strong>Holdings {pct(summary.series.at(-1))}</strong>
          {summary.reference ? (
            <>
              <a
                target="_blank"
                rel="noreferrer"
                href="https://finance.yahoo.com/quote/SPY/history/"
              >
                SPY {pct(summary.reference.at(-1))}
              </a>
              <span>
                {Math.abs(summary.spread) < 0.005
                  ? "Matched SPY to two decimals"
                  : Math.abs(summary.spread).toFixed(2) +
                    " percentage points " +
                    (summary.spread < 0 ? "behind" : "ahead")}
              </span>
            </>
          ) : (
            <span>SPY comparison unavailable</span>
          )}
        </div>
      )}
      <Trend
        days={days.slice(offset)}
        comparison={comparison}
        values={comparison ? summary.series : values.slice(offset)}
        reference={comparison ? summary.reference : null}
      />
      <div className="context">
        <span>
          {dayLabel(days[offset])} – {dayLabel(days.at(-1))}{" "}
          {!comparison && (
            <b className={tone(end - values[offset])}>
              {pct((end / values[offset] - 1) * 100)}
            </b>
          )}
        </span>
        {owned && (
          <span>
            {selected ? (
              <button onClick={() => choose(null)}>← Portfolio value</button>
            ) : (
              "Using current quantities throughout"
            )}
          </span>
        )}
      </div>
      {(stocks.length > 1 || owned) && (
        <div className="list">
          <table>
            <thead>
              <tr>
                <th>{owned ? "Holding" : "Stock"}</th>
                <th>Price</th>
                <th>Day</th>
                {owned && (
                  <>
                    <th>Weight</th>
                    <th>{periodLabel} · USD</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const wt = owned
                  ? (100 * s.units * s.prices.at(-1)) / total.at(-1)
                  : 0;
                return (
                  <tr
                    key={s.symbol}
                    className={selected?.symbol === s.symbol ? "picked" : ""}
                  >
                    <th scope="row">
                      <button
                        aria-pressed={selected?.symbol === s.symbol}
                        onClick={() =>
                          choose(
                            selected?.symbol === s.symbol && owned
                              ? null
                              : s.symbol,
                          )
                        }
                      >
                        {s.symbol}
                        {owned && <small>{s.units} shares</small>}
                      </button>
                    </th>
                    <td>{money(s.prices.at(-1))}</td>
                    <td className={tone(change(s.prices))}>
                      {pct(relative(s.prices))}
                    </td>
                    {owned && (
                      <>
                        <td>
                          <span className="weight">
                            <i style={{ width: wt + "%" }} />
                          </span>
                          {wt.toFixed(1)}%
                        </td>
                        <td className={tone(s.impact)}>{signed(s.impact)}</td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <footer>
        {sample && <span>Yahoo Finance · </span>}
        {comparison && (
          <span>
            Price changes exclude dividends. SPY tracks the S&amp;P 500.{" "}
          </span>
        )}
        {stocks.length > 1
          ? "Select a ticker to inspect its price history. "
          : ""}
        {selected && (
          <a
            href={
              "https://finance.yahoo.com/quote/" + selected.symbol + "/history/"
            }
            target="_blank"
            rel="noreferrer"
          >
            Historical prices <ArrowUpRight size={13} />
          </a>
        )}
      </footer>
      {comparison && (
        <details>
          <summary>Sources and calculation</summary>
          <p>
            Daily USD prices from {days[offset]} to {days.at(-1)}. Each position
            uses the current share count on both dates, rounded to cents before
            subtraction. No trades, fees or dividends are included. The latest
            observation may be delayed or in progress.
          </p>
          {stocks.map((s) => (
            <a
              key={s.symbol}
              href={"https://finance.yahoo.com/quote/" + s.symbol + "/history/"}
              target="_blank"
              rel="noreferrer"
            >
              {s.symbol} history ↗{" "}
            </a>
          ))}
        </details>
      )}
    </div>
  );
}
