import React, { lazy, Suspense } from "react";
import { Layers } from "lucide-react";
const Market = lazy(() => import("./Market"));
const Plot = lazy(() => import("./Plot"));
const palette = [
  "#425ada",
  "#089483",
  "#e58442",
  "#9452c4",
  "#db557d",
  "#327aaa",
];

export default function Report({ state, live }) {
  const { report, rev, error } = state;
  const items = report?.rows?.map(([label, value], i) => ({
    label,
    value,
    color: palette[i % palette.length],
  }));
  return (
    <>
      <header>
        <div className="brand">
          <Layers size={23} /> Maple View
        </div>
        <span className={live ? "live" : "offline"}>
          {live ? "Connected" : "Reconnecting"}
        </span>
      </header>
      {report?.type === "market" ? (
        <Suspense fallback={null}>
          {error && (
            <p className="quote-warning" role="alert">
              {error}
            </p>
          )}
          <Market report={report} />
        </Suspense>
      ) : (
        <article className="report">
          {error && <p role="alert">{error}</p>}
          {report ? (
            <>
              <h1>{report.title}</h1>
              <p aria-live="polite">
                {report.source} · Snapshot {rev}
              </p>
              <section>
                <div>
                  <b>{report.unit}</b>
                  <Suspense fallback={<p>Loading chart…</p>}>
                    <Plot p={{ type: report.type, items }} />
                  </Suspense>
                </div>
                <div>
                  <table>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>{report.unit}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((i) => (
                        <tr key={i.label}>
                          <th scope="row">
                            <i
                              style={{
                                background:
                                  report.type === "line" ? palette[0] : i.color,
                              }}
                            />
                            {i.label}
                          </th>
                          <td>{i.value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          ) : (
            !error && <p>Waiting for data…</p>
          )}
        </article>
      )}
    </>
  );
}
