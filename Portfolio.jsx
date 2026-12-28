import React, { useState, useEffect } from "react";
import { metrics } from "./focus.js";
import { ArrowUpRight } from "lucide-react";

const color = (n) => (n < 0 ? "loss" : "gain");
const money = (n) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const signed = (n) => (n > 0 ? "+" : "") + money(n);
const rate = (n) => (n > 0 ? "+" : "") + n.toFixed(2) + "%";
const label = (d) =>
  new Date(d + "T12:00Z").toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
const periods = {
  day: "1 day",
  "5d": "5 days",
  month: "Month to date",
  "20d": "20 days",
  year: "1 year",
};
const modes = {
  holdings: "Holdings",
  drivers: "Contributions",
  compare: "vs SPY",
  scenario: "What if",
  exposure: "Exposure",
  history: "Prices",
};

function Bars({ rows, kind, onSelect }) {
  const drivers = kind === "drivers",
    weight = kind === "exposure";
  const max = Math.max(
    0.01,
    ...rows.map((s) => Math.abs(drivers ? s.impact : s.value)),
  );
  return (
    <div className="values">
      {rows.map((s) => {
        const amount = drivers ? s.impact : s.value;
        const size = weight
          ? s.weight
          : (Math.abs(amount) / max) * (drivers ? 50 : 100);
        return (
          <button
            className="position"
            key={s.symbol}
            onClick={() => onSelect(s.symbol)}
            title={"Price history for " + s.symbol}
          >
            <span>
              {s.symbol}
              <ArrowUpRight size={14} />
              {!drivers && !weight && (
                <small>
                  {s.units} {s.units === 1 ? "share" : "shares"} ×{" "}
                  {money(s.prices.at(-1))}
                </small>
              )}
            </span>
            <span className={"track" + (drivers ? " diverge" : "")}>
              <i
                style={{
                  left: (drivers ? (amount < 0 ? 50 - size : 50) : 0) + "%",
                  width: size + "%",
                  background: drivers
                    ? amount < 0
                      ? "#d75657"
                      : "#008875"
                    : undefined,
                }}
              />
            </span>
            <strong className={drivers ? color(amount) : ""}>
              {drivers
                ? signed(amount)
                : weight
                  ? s.weight.toFixed(1) + "%"
                  : money(amount)}
            </strong>
          </button>
        );
      })}
    </div>
  );
}
function Scenario({ report, change }) {
  const { view } = report;
  const [draft, set] = useState(view.percent);
  useEffect(() => set(view.percent), [view.percent, view.symbol]);
  const m = metrics({ ...report, view: { ...view, percent: draft } });
  const max = Math.max(m.total, m.projected);
  function commit(e) {
    const percent = Number(e.currentTarget.value);
    if (percent !== view.percent)
      change({ ...view, percent }).then((ok) => {
        if (!ok) set(view.percent);
      });
  }
  return (
    <>
      <div className="headline">
        <div>
          <h1>Hypothetical portfolio change</h1>
          <strong className={color(m.effect)}>{signed(m.effect)}</strong>{" "}
          <b>{rate((m.effect / m.total) * 100)}</b>
        </div>
      </div>
      <div className="shock">
        <div className="row">
          <label>
            Move in{" "}
            <select
              aria-label="Scenario holding"
              value={view.symbol}
              onChange={(e) => change({ ...view, symbol: e.target.value })}
            >
              {report.stocks.map((s) => (
                <option key={s.symbol}>{s.symbol}</option>
              ))}
            </select>
          </label>
          <output>{rate(draft)}</output>
        </div>
        <input
          aria-label="Hypothetical percentage change"
          type="range"
          min="-100"
          max="100"
          step="0.1"
          value={draft}
          onChange={(e) => set(Number(e.target.value))}
          onPointerUp={commit}
          onPointerCancel={() => set(view.percent)}
          onKeyUp={commit}
        />
        <div className="context">
          <span>−100%</span>
          <button
            onClick={() => {
              set(0);
              change({ ...view, percent: 0 });
            }}
          >
            Reset
          </button>
          <span>+100%</span>
        </div>
      </div>
      {[
        [m.total, "Actual"],
        [m.projected, "Scenario"],
      ].map(([n, name]) => (
        <div key={name} className="position">
          <span>{name}</span>
          <span className="track">
            <i
              style={{
                width: (n / max) * 100 + "%",
                background: name === "Actual" ? "#95a6ba" : "#425ce6",
              }}
            />
          </span>
          <strong>{money(n)}</strong>
        </div>
      ))}
      <p>All other prices held constant.</p>
    </>
  );
}
export default function Portfolio({ report, change, disabled, Trend }) {
  const { view, stocks, days, asOf } = report;
  const { kind, period } = view;
  const m = metrics(report),
    owned = !!stocks[0].units;
  const history = kind === "history",
    compare = kind === "compare",
    drivers = kind === "drivers";
  const timestamp = new Date(asOf * 1000).toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const inspect = (symbol) =>
    change({
      kind: "history",
      symbol,
      period: period === "day" ? "5d" : (period ?? "year"),
    });
  function switchMode(next) {
    const symbol = view.symbol ?? m.rows?.[0].symbol ?? stocks[0].symbol;
    if (next === "history") return inspect(symbol);
    if (next === "scenario")
      return change({ kind: next, symbol, percent: -10 });
    if (next === "drivers" || next === "compare")
      return change({
        kind: next,
        period: period ?? (next === "drivers" ? "day" : "month"),
      });
    change({ kind: next });
  }
  return (
    <div className="market portfolio" data-view={kind}>
      <div className="stamp">
        <span>
          {report.synthetic
            ? "Synthetic prices"
            : (report.sample ? "Sample holdings · " : "") +
              "Yahoo Finance"}{" "}
          · USD
        </span>
        <span>
          {Date.now() / 1000 - asOf > 259200 ? "Older quote · " : "As of "}
          {timestamp} ET
        </span>
      </div>
      <fieldset disabled={disabled}>
        {owned && (
          <nav aria-label="Portfolio views">
            {Object.entries(modes).map(([key, text]) => (
              <button
                key={key}
                aria-pressed={key === kind}
                onClick={() => switchMode(key)}
              >
                {text}
              </button>
            ))}
          </nav>
        )}
        {kind === "scenario" ? (
          <Scenario report={report} change={change} />
        ) : (
          <>
            <div className="headline">
              <div>
                <h1>
                  {history ? (
                    <>
                      {stocks.length === 1 ? (
                        view.symbol
                      ) : (
                        <select
                          aria-label="Stock"
                          value={view.symbol}
                          onChange={(e) =>
                            change({ ...view, symbol: e.target.value })
                          }
                        >
                          {stocks.map((s) => (
                            <option key={s.symbol}>{s.symbol}</option>
                          ))}
                        </select>
                      )}{" "}
                      price return
                    </>
                  ) : compare ? (
                    "Portfolio price return"
                  ) : drivers ? (
                    period === "day" ? (
                      "Since previous close"
                    ) : (
                      "Change in value"
                    )
                  ) : kind === "exposure" ? (
                    "Portfolio concentration"
                  ) : (
                    "Portfolio value"
                  )}
                </h1>
                {history ? (
                  <>
                    <strong className={color(m.rate)}>{rate(m.rate)}</strong>
                    <div>
                      {money(m.prices[0])} → {money(m.prices.at(-1))}
                    </div>
                  </>
                ) : compare ? (
                  <strong className={color(m.series.at(-1))}>
                    {rate(m.series.at(-1))}
                  </strong>
                ) : drivers ? (
                  <>
                    <strong className={color(m.delta)}>
                      {signed(m.delta)}
                    </strong>
                    <div>
                      {rate(m.series.at(-1))} · Now {money(m.total)}
                    </div>
                  </>
                ) : kind === "exposure" ? (
                  <strong>
                    {m.rows.length}{" "}
                    {m.rows.length === 1 ? "holding" : "holdings"}
                  </strong>
                ) : (
                  <strong>{money(m.total)}</strong>
                )}
              </div>
              {period && (
                <div className="period">
                  {Object.entries(periods).map(([key, text]) => (
                    <button
                      key={key}
                      aria-pressed={period === key}
                      onClick={() => change({ ...view, period: key })}
                    >
                      {text}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {period && (
              <p>
                {label(days[m.start])} – {label(days.at(-1))}
              </p>
            )}
            {compare && (
              <div className="legend">
                <strong>Portfolio</strong>
                {m.reference ? (
                  <>
                    <a
                      href="https://finance.yahoo.com/quote/SPY/history/"
                      target="_blank"
                      rel="noreferrer"
                    >
                      SPY {rate(m.reference.at(-1))}
                    </a>
                    <span>
                      {Math.abs(m.spread) < 0.005
                        ? "Level to two decimals"
                        : Math.abs(m.spread).toFixed(2) +
                          " percentage points " +
                          (m.spread < 0 ? "behind" : "ahead")}
                    </span>
                  </>
                ) : (
                  <span>SPY comparison unavailable</span>
                )}
              </div>
            )}
            {compare && period === "year" && (
              <div className="finding">
                {[...m.rows]
                  .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact))
                  .slice(0, 2)
                  .map((r) => (
                    <b className={color(r.impact)} key={r.symbol}>
                      {r.symbol} {signed(r.impact)}
                    </b>
                  ))}
                <span>Largest contributions to the change in value</span>
              </div>
            )}
            {history || compare ? (
              <Trend
                days={days.slice(m.start)}
                comparison={compare}
                values={compare ? m.series : m.prices}
                reference={compare ? m.reference : null}
              />
            ) : (
              <Bars
                rows={
                  drivers
                    ? [...m.rows].sort(
                        (a, b) => Math.abs(b.impact) - Math.abs(a.impact),
                      )
                    : m.rows
                }
                kind={kind}
                onSelect={inspect}
              />
            )}
          </>
        )}
      </fieldset>
      <footer>
        {owned && !history ? "Fixed share counts. " : ""}Price changes exclude
        fees and dividends. Quotes may be delayed.
        {compare ? " SPY tracks the S&P 500." : ""}
      </footer>
      {!report.synthetic && (
        <details>
          <summary>Price sources</summary>
          {stocks
            .filter((s) => !history || s.symbol === view.symbol)
            .map((s) => (
              <a
                key={s.symbol}
                href={
                  "https://finance.yahoo.com/quote/" + s.symbol + "/history/"
                }
                target="_blank"
                rel="noreferrer"
              >
                {s.symbol} ↗
              </a>
            ))}
        </details>
      )}
    </div>
  );
}
