const el = (id) => document.getElementById(id);
let grant = location.hash.slice(1), socket, retry, attempts = 0;
try {
  history.replaceState(null, "", location.pathname);
} catch {
  location.hash = "";
}
const panel = el("chart"), progress = el("progress");
function node(tag, text, cls) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
const details = el("details"), info = el("info"), context = el("context");
function showDetails(open) {
  context.hidden = !open;
  info.setAttribute("aria-expanded", String(open));
}
details.onpointerenter = (e) => {
  if (e.pointerType === "mouse") showDetails(true);
};
details.onpointerleave = (e) => {
  if (e.pointerType === "mouse" && !info.matches(":focus-visible")) showDetails(false);
};
info.onfocus = () => {
  if (info.matches(":focus-visible")) showDetails(true);
};
info.onclick = () => showDetails(context.hidden);
details.onfocusout = (e) => {
  if (!details.contains(e.relatedTarget)) showDetails(false);
};
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !context.hidden) {
    e.preventDefault();
    showDetails(false);
  }
});
window.addEventListener("pointerdown", (e) => {
  if (!details.contains(e.target)) showDetails(false);
});
function end(title) {
  if (retry) clearTimeout(retry);
  grant = "";
  if (socket) {
    socket.onmessage = socket.onclose = null;
    socket.close(1000);
    socket = null;
  }
  discard();
  panel.replaceChildren();
  panel.hidden = true;
  progress.hidden = true;
  el("gate").hidden = false;
  showDetails(false);
  context.replaceChildren();
  details.hidden = true;
  panel.removeAttribute("aria-label");
  el("heading").textContent = title;
  el("help").textContent =
    "Choose “Open interactive board” in the original Slack conversation.";
}

const colors = ["#4553d4", "#089584", "#f1a33b", "#965bd5", "#dc5664", "#367fb6"];
const colorAt = i => colors[i] ?? `hsl(${(i * 137.508) % 360} 65% 53%)`;
function allocation(report, total, format) {
  const figure = node("div", null, "allocation");
  const ring = node("div", null, "ring");
  const label = node("div", null, "total");
  const amount = format.format(total) + (["USD", "CAD"].includes(report.unit) ? "" : " " + report.unit);
  label.append(node("small", "Total"), node("strong", amount));
  let edge = 0;
  const stops = report.rows.map(([, value], i) => {
    const start = edge;
    edge += (value / total) * 100;
    return colorAt(i) + " " + start + "% " + edge + "%";
  });
  ring.style.background = "conic-gradient(" + stops.join(",") + ")";
  figure.append(ring, label);
  if (amount.length > 11) figure.classList.add("wide");
  return figure;
}
function historyChart({ title, source, rows, history, reference, unit }) {
  const paired = Boolean(history);
  const data = history || rows;
  const times = data.map(([day]) => Date.parse(day));
  const day = (i, year = true) => new Date(times[i]).toLocaleDateString("en-US", {
    month: "short", day: "numeric", ...(year && { year: "numeric" }), timeZone: "UTC",
  });
  const currency = ["USD", "CAD"].includes(unit);
  const fmt = (n) => {
    const precise = Math.abs(n) > 0 && Math.abs(n) < .01;
    const value = n.toLocaleString("en-US", {
      ...(currency && { style: "currency", currency: unit }),
      ...(precise ? { maximumSignificantDigits: 4 } : { minimumFractionDigits: 2, maximumFractionDigits: 4 }),
    });
    return value + (currency ? "" : unit === "%" ? "%" : " " + unit);
  };
  const svg = (tag, attrs, text) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    if (text != null) el.textContent = text;
    return el;
  };
  const values = data.flatMap(p => p.slice(1));
  const min = Math.min(...values), max = Math.max(...values);
  const low = Math.min(min, reference?.[1] ?? min);
  const high = Math.max(max, reference?.[1] ?? max);
  const span = high - low || Math.abs(high) * .05 || 1;
  const base = high === low ? low - span / 2 : low;
  const x = i => 12 + 456 * (times[i] - times[0]) / (times.at(-1) - times[0]);
  const y = v => 218 - 186 * ((v - base) / span);
  const graph = svg("svg", { viewBox: "0 0 480 270", class: "paths", "aria-hidden": true });
  const gradient = svg("linearGradient", { id: "wash", x1: 0, x2: 0, y1: 0, y2: 1 });
  for (const [offset, opacity] of [[0, .21], [1, .01]])
    gradient.append(svg("stop", { offset, "stop-color": "#55e9cf", "stop-opacity": opacity }));
  graph.append(gradient);
  for (let i = 0; i < 5; i++) {
    const height = 32 + i * 46.5;
    graph.append(svg("line", { x1: 12, x2: 468, y1: height, y2: height, stroke: "#223343" }));
  }
  const last = data.length - 1;
  const label = v => {
    const val = Math.abs(v) >= 1e5 ? v.toLocaleString("en-US", { notation: "compact" }) : Number(v.toPrecision(5));
    return (currency ? "$" : "") + val + (unit === "%" ? "%" : "");
  };
  if (high !== low) {
    graph.append(svg("text", { x: 12, y: 21 }, label(high)),
      svg("text", { x: 12, y: 238 }, label(low)));
  }
  const crossYear = data[0][0].slice(0, 4) !== data[last][0].slice(0, 4);
  for (const i of [0, last]) {
    graph.append(svg("text", { x: x(i), y: 264, "text-anchor": i ? "end" : "start" }, day(i, crossYear)));
  }
  const mid = times.reduce((a, _, i) => Math.abs(x(i) - 240) < Math.abs(x(a) - 240) ? i : a, 0);
  if (Math.abs(x(mid) - 240) < 35) {
    graph.append(svg("text", { x: x(mid), y: 264, "text-anchor": "middle" }, day(mid, crossYear)));
  }
  if (reference || (paired && low < 0 && high > 0)) {
    const height = y(reference?.[1] ?? 0);
    graph.append(svg("line", { x1: 12, x2: 468, y1: height, y2: height,
      stroke: reference ? "#ffad7b" : "#657887", "stroke-width": 1.8, "stroke-dasharray": "5 5" }));
  }
  const cursor = svg("line", { y1: 27, y2: 226, stroke: "#7b8a9e", "stroke-dasharray": "3 4" });
  const legend = node("div", null, paired ? "series-key" : "reading");
  const date = node("span", null, "observation");
  const gap = node("div", null, "distance");
  const lines = (paired ? rows : [[title]]).map(([name], i) => {
    const color = i ? "#ffb278" : "#55e9cf";
    const points = data.map((p, j) => x(j) + "," + y(p[i + 1])).join(" ");
    if (!i) {
      graph.append(svg("path", { d: "M12,227 L" + points + " L468,227 Z", fill: "url(#wash)" }));
    }
    const mark = svg("circle", { r: 6, fill: color, stroke: "#081522", "stroke-width": 2.5 });
    graph.append(svg("polyline", { points, stroke: color, "stroke-width": i ? 2.2 : 2.8,
      "stroke-linejoin": "round", "stroke-dasharray": i ? "5 5" : "none" }));
    const value = node("strong"), item = node("span", paired ? name + " " : "");
    if (paired) item.style.color = color;
    item.append(value);
    legend.append(item);
    return { mark, value };
  });
  if (!paired && min < max) {
    for (const v of [min, max]) {
      const j = values.indexOf(v);
      graph.append(svg("circle", { cx: x(j), cy: y(v), r: 4.5, fill: "white", stroke: "#55e9cf", "stroke-width": 2.5 }));
    }
  }
  graph.append(cursor, ...lines.map(line => line.mark));
  const ribbon = svg("svg", { viewBox: "0 0 480 60", class: "leadership", "aria-hidden": true });
  const tracker = svg("line", { y1: 0, y2: 60, stroke: "white", "stroke-width": 2 });
  const leader = node("strong");
  const caption = node("small");
  if (paired) gap.append(leader, caption);
  const slider = node("input");
  slider.type = "range";
  slider.min = 0;
  slider.max = last;
  slider.setAttribute("aria-label", paired ? "Compare by date" : "Inspect by date");
  function show(j) {
    const point = data[j];
    date.textContent = day(j);
    slider.value = j;
    cursor.setAttribute("x1", x(j));
    cursor.setAttribute("x2", x(j));
    lines.forEach(({ mark, value }, i) => {
      mark.setAttribute("cx", x(j));
      mark.setAttribute("cy", y(point[i + 1]));
      value.textContent = fmt(point[i + 1]);
    });
    if (paired) {
      const delta = point[1] - point[2];
      const amount = Number(Math.abs(delta).toPrecision(4));
      leader.textContent = delta ? amount + (amount === 1 ? " pt" : " pts") : "Tied";
      caption.textContent = delta ? rows[delta > 0 ? 0 : 1][0] + " ahead" : "";
      tracker.setAttribute("x1", x(j));
      tracker.setAttribute("x2", x(j));
    } else if (reference) {
      const delta = point[1] - reference[1];
      const difference = Math.abs(delta);
      const amount = unit === "%" ? Number(difference.toPrecision(4)) +
        (difference === 1 ? " percentage point" : " percentage points") : fmt(difference);
      const name = reference[0];
      gap.textContent = delta ? amount + (delta > 0 ? " above " : " below ") + name : "Level with " + name;
    }
    slider.setAttribute("aria-valuetext", point[0] + " " + lines.map((l,i) =>
      (paired ? rows[i][0] : title) + " " + l.value.textContent).join(", "));
  }
  slider.oninput = () => show(Number(slider.value));
  graph.onpointermove = graph.onpointerdown = e => {
    const rect = graph.getBoundingClientRect();
    const px = (e.clientX - rect.left) * 480 / rect.width;
    show(times.reduce((a, _, j) => Math.abs(x(j) - px) < Math.abs(x(a) - px) ? j : a, 0));
  };
  graph.onpointerleave = e => {
    if (e.pointerType === "mouse" && document.activeElement !== slider) show(last);
  };
  show(last);
  const summary = node("div", null, "range-summary");
  if (!paired) {
    const extremes = [["Low", min, day(values.indexOf(min), crossYear)], ["High", max, day(values.indexOf(max), crossYear)]];
    for (const [label, value, when] of [...extremes, ...(reference ? [reference] : [])]) {
      const item = node("div");
      item.append(node("span", label), node("strong", fmt(value)));
      if (when) item.append(node("small", when));
      summary.append(item);
    }
    if (reference) summary.classList.add("with-reference");
  }
  if (paired) {
    summary.className = "leaders";
    const counts = [0, 0, 0];
    const palette = ["#55e9cf", "#ffb278", "#8fa6bb"];
    const width = Math.min(8, 320 / last);
    const extent = Math.max(...data.map(([, a, b]) => Math.abs(a - b))) || 1;
    ribbon.append(svg("line", { x1: 12, x2: 468, y1: 30, y2: 30, stroke: "#455b70" }));
    data.forEach(([, a, b], i) => {
      const k = a === b ? 2 : a > b ? 0 : 1;
      counts[k]++;
      ribbon.append(svg("line", { x1: x(i), x2: x(i), y1: 30,
        y2: 30 - (a === b ? 0 : Math.sign(a-b)*2 + (a-b)/extent*25),
        "stroke-linecap": "butt", stroke: palette[k], "stroke-width": width }));
    });
    ribbon.append(tracker);
    const head = node("div");
    head.append(node("strong", "Who led"), node("small", data.length + " observations"));
    const labels = node("div");
    counts.forEach((count, k) => {
      if (k === 2 && !count) return;
      const label = node("span", (k === 2 ? "Tied" : rows[k][0]) + "  " + count);
      label.style.color = palette[k];
      labels.append(label);
    });
    summary.append(head, ribbon, labels);
    ribbon.onpointerdown = ribbon.onpointermove = graph.onpointermove;
    ribbon.onpointerleave = graph.onpointerleave;
  }
  const heading = node("div", null, "heading");
  heading.append(node("h1", title), date);
  panel.replaceChildren(heading, legend, graph, slider, summary, node("p", source, "citation"));
  legend.append(gap);
  panel.setAttribute("aria-label", title);
  context.replaceChildren(node("strong", title), node("p", source + " · " + unit));
  el("gate").hidden = true;
  panel.hidden = details.hidden = false;
}

// Keep the working frame connected. Moving a loaded iframe resets its document.
let candidate, active, status = "", failure = "", pending = false;
function indicator() {
  progress.hidden = !(pending || status || candidate || failure);
  progress.className = failure && !pending && !status && !candidate ? "error" : "";
  progress.textContent = status || (pending || candidate ? "" : failure);
}
function discard() {
  if (!candidate) return;
  clearTimeout(candidate.timer);
  candidate.frame.remove();
  candidate = null;
}
function rejected() {
  const {report, retries} = candidate;
  discard();
  if (retries) return illustration(report, 0);
  if (active) {
    failure = "The update didn’t load. Showing the previous chart.";
  } else {
    panel.replaceChildren(node("h1", report.title), node("p", report.summary, "summary"));
    context.replaceChildren(node("strong", report.summary), node("p", report.source));
    panel.setAttribute("aria-label", report.title);
    failure = "The chart didn’t load.";
  }
  indicator();
}
window.addEventListener("message", event => {
  if (active?.frame && event.source === active.frame.contentWindow && event.data === "failed") {
    const {report, retries} = active;
    active.frame.remove();
    active = null;
    if (!candidate && retries) illustration(report, 0);
    else if (!candidate) {
      failure = "The chart didn’t load.";
      indicator();
    }
    return;
  }
  if (!candidate || event.source !== candidate.frame.contentWindow) return;
  if (event.data === "failed") return rejected();
  if (event.data !== "drawn") return;
  const {frame, report, timer, retries} = candidate;
  clearTimeout(timer);
  candidate = null;
  for (const child of Array.from(panel.children)) if (child !== frame) child.remove();
  frame.className = "";
  frame.inert = false;
  frame.dataset.state = "drawn";
  const heading = node("div", null, "heading");
  heading.append(node("h1", report.title));
  panel.prepend(heading);
  panel.append(node("p", report.summary, "summary"));
  panel.setAttribute("aria-label", report.title);
  context.replaceChildren(node("strong", report.summary), node("p", report.source));
  details.hidden = false;
  active = {frame, report, retries};
  indicator();
});

function illustration(report, retries = 1) {
  const frame = node("iframe", null, "preparing");
  frame.title = report.title;
  frame.inert = true;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.referrerPolicy = "no-referrer";
  frame.src = "/view-assets/stage.html";
  frame.onload = () => {
    frame.onload = null;
    if (candidate?.frame === frame)
      frame.contentWindow.postMessage({program:report.program, data:report.data ?? {}}, "*");
  };
  candidate = {frame, report, retries, timer:setTimeout(rejected, 10000)};
  el("gate").hidden = true;
  panel.hidden = false;
  panel.append(frame);
  indicator();
}

function draw({ report }) {
  discard();
  failure = "";
  if (report.type === "canvas") return illustration(report);
  active = true;
  if (report.type === "comparison" || report.type === "trend") return historyChart(report);
  const diverging = report.rows.some(([, n]) => n < 0);
  const max = Math.max(...report.rows.map(([, n]) => Math.abs(n))) || 1;
  const money = ["USD", "CAD"].includes(report.unit);
  const format = new Intl.NumberFormat("en-US", {
    ...(money
      ? {
          style: "currency",
          currency: report.unit,
          currencyDisplay: "symbol",
        }
      : {}),
    maximumFractionDigits: money && report.type === "donut" ? 2 : 20,
    signDisplay: diverging ? "exceptZero" : "auto",
  });
  const total = report.rows.reduce((sum, [, v]) => sum + v, 0);
  const donut = report.type === "donut" && !diverging && total > 0 &&
    report.rows.length >= 2;
  const list = node("ul", null, donut ? "legend" : "");
  const suffix = money ? "" : report.unit === "%" ? "%" : " " + report.unit;
  const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 });
  for (const [name, value] of report.rows) {
    const row = node("li"),
      line = node("div", null, "line");
    const amount =
      value !== 0 && Math.abs(value) < 1e-18
        ? value.toString()
        : format.format(value);
    const tone =
      diverging && value ? (value < 0 ? "negative" : "positive") : "";
    line.append(
      node("span", name),
      node("b", amount + suffix, tone),
    );
    if (donut) {
      const marker = node("i");
      marker.style.background = colorAt(list.children.length);
      const share = value / total;
      const text = share > 0 && share < 0.00005 ? "<0.01%" : percent.format(share);
      line.prepend(marker);
      line.append(node("span", text, "share"));
      row.append(line);
      list.append(row);
      continue;
    }
    const track = node("div", null, diverging ? "track signed" : "track");
    const bar = node("div", null, "bar " + tone);
    const width = (Math.abs(value) / max) * (diverging ? 50 : 100);
    bar.style.width = width + "%";
    bar.style.left = (diverging ? 50 - (value < 0 ? width : 0) : 0) + "%";
    track.append(bar);
    row.append(line, track);
    list.append(row);
  }
  panel.replaceChildren();
  panel.setAttribute("aria-label", report.title);
  // The host's comparison titles carry the time window or coverage limit.
  const comparison = !donut && report.source !== "Supplied figures";
  if (comparison) panel.append(node("h1", report.title));
  const warning = report.source.split(" · ").filter(
    (part) => part === "Fixed-unit estimate" || part === "Synthetic replay",
  );
  if (warning.length) panel.append(node("strong", warning.join(" · "), "notice"));
  context.replaceChildren();
  if (!comparison) context.append(node("strong", report.title));
  context.append(node("p", report.source + " · " + report.unit));
  if (donut) panel.append(allocation(report, total, format));
  panel.append(list);
  el("gate").hidden = true;
  details.hidden = false;
  panel.hidden = false;
}
function connect() {
  const stream = socket = new WebSocket("wss://" + location.host + "/view-stream/" + location.pathname.split("/").pop());
  stream.onopen = () => stream.send(grant);
  stream.onmessage = (e) => {
    const update = JSON.parse(e.data);
    if (update.resume) grant = update.resume;
    attempts = 0;
    if (update.report) draw(update);
    pending = !!update.updating;
    status = pending ? update.label || "" : "";
    indicator();
  };
  stream.onclose = ({ code } = {}) => {
    socket = null;
    if (code === 4003 || code === 1000 || !code || attempts >= 9) {
      end(panel.hidden ? "Open this chart from Slack" : "Access ended");
      return;
    }
    // Keep the last confirmed chart visible while transport recovers.
    status = "Reconnecting…";
    indicator();
    retry = setTimeout(connect, Math.min(500 * 2 ** attempts++, 8000));
  };
}
if (!/^[A-Za-z0-9_-]{43}$/.test(grant) || window.top === window) {
  end("Open this chart from Slack");
} else {
  connect();
}
window.addEventListener("pagehide", () => end("Access ended"));
