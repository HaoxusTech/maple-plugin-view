import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("pane/pane.js", import.meta.url), "utf8");
function preview(hash) {
  const nodes = {}, listeners = {};
  class Element {
    children = [];
    dataset = {};
    remove() { nodes.chart.children = nodes.chart.children.filter(el => el !== this); }
    style = {};
    setAttribute(key, value) { this[key] = value; }
    removeAttribute(key) { delete this[key]; }
    classList = { add() {} };
    append(...children) { this.children.push(...children); }
    prepend(...children) { this.children.unshift(...children); }
    replaceChildren(...children) { this.children = children; }
  }
  const sent = [];
  let channel, timer;
  class WebSocket {
    constructor() { channel = this; }
    send(data) { sent.push(data); }
    close() {}
  }
  const location = { hash, host: "example.org", pathname: "/view/card" };
  vm.runInNewContext(source, {
    document: {
      getElementById: (key) => nodes[key] ??= new Element(),
      createElementNS: () => new Element(),
      createElement: () => new Element(),
    },
    window: { top: {}, addEventListener(name, f) { listeners[name] = f; } },
    history: { replaceState() { location.hash = ""; } },
    location, WebSocket,
    setTimeout(callback) { timer = callback; return 1; },
    clearTimeout() { timer = null; },
  });
  return { nodes, sent, listeners, get channel() { return channel; }, location, retry: () => timer() };
}

test("the public card cannot connect", () => {
  const { channel, nodes } = preview("");
  assert.equal(channel, undefined);
  assert.match(nodes.help.textContent, /Open interactive board/);
  assert.equal(nodes.progress.hidden, true);
});

test("auto-open once, show proportions, replace with signed bars and clear on disconnect", () => {
  const token = "a".repeat(43);
  const { channel, nodes, sent, location } = preview("#" + token);
  assert.equal(location.hash, "");
  channel.onopen();
  assert.deepEqual(sent, [token]);
  const draw = (rows) => channel.onmessage({ data: JSON.stringify({
    report: { title: "Account balance", unit: "USD", source: "Supplied figures", type: "donut", rows },
  }) });
  draw([["COST", 12621.72], ["IBM", 12519.32], ["Cash", 4720]]);
  assert.equal(nodes.lock, undefined);
  assert.equal(nodes.context.children[0].textContent, "Account balance");
  assert.equal(nodes.context.children[1].textContent, "Supplied figures · USD");
  nodes.details.onpointerenter({pointerType: "mouse"});
  assert.equal(nodes.context.hidden, false);
  const [figure, list] = nodes.chart.children;
  assert.equal(figure.children[1].children[1].textContent, "$29,861.04");
  assert.deepEqual(list.children.map(row => row.children[0].children.at(-1).textContent), ["42.27%", "41.93%", "15.81%"]);
  assert.equal(nodes.progress.hidden, true);
  const updating = (value) => channel.onmessage({ data: JSON.stringify({ updating: value }) });
  updating(true);
  assert.equal(nodes.progress.textContent, "");
  channel.onmessage({ data: JSON.stringify({ updating:true, label:"Adding July turnout" }) });
  assert.equal(nodes.progress.textContent, "Adding July turnout");
  assert.equal(nodes.progress.hidden, false);
  assert.equal(nodes.chart.children[0], figure);
  updating(false);
  assert.equal(nodes.progress.hidden, true);
  assert.equal(nodes.chart.children[0], figure);
  updating(true);
  draw(Array.from({ length: 14 }, (_, i) => [String(i), i + 1]));
  assert.equal(nodes.chart.children.length, 2);
  assert.equal(nodes.chart.children[1].children.length, 14);
  updating(true);
  draw([["Monday", -5], ["Tuesday", 20]]);
  assert.equal(nodes.progress.hidden, true);
  assert.equal(nodes.chart.children.length, 1);
  updating(true);
  channel.onclose();
  assert.equal(nodes.progress.hidden, true);
  assert.equal(nodes.context.children.length, 0);
  assert.equal(nodes.details.hidden, true);
  assert.equal(nodes.chart["aria-label"], undefined);
  assert.equal(nodes.chart.children.length, 0);
});

test("a broken connection resumes automatically and receives the latest topic", () => {
  const view = preview("#" + "a".repeat(43));
  const { nodes, channel } = view;
  channel.onopen();
  const update = (title, token) => view.channel.onmessage({ data: JSON.stringify({
    resume: token, report: { title, type: "bar", rows: [["A", 5]], unit: "%", source: "Supplied figures" }
  }) });
  update("First topic", "b".repeat(43));
  channel.onclose({code: 1006});
  assert.equal(nodes.progress.hidden, false);
  assert.equal(nodes.chart["aria-label"], "First topic");
  view.retry();
  view.channel.onopen();
  assert.deepEqual(view.sent, ["a".repeat(43), "b".repeat(43)]);
  update("Next topic", "c".repeat(43));
  assert.equal(nodes.chart["aria-label"], "Next topic");
  assert.equal(nodes.progress.hidden, true);
  view.channel.onclose({code: 4003});
  assert.equal(nodes.chart.hidden, true);
});

test("inspect both series at the same date without a refresh", () => {
  const { channel, nodes } = preview("#" + "a".repeat(43));
  channel.onmessage({ data: JSON.stringify({ report: {
    type: "comparison", title: "Price change", source: "Sample", unit: "%",
    rows: [["A", 4], ["B", 2]], history: [["2026-01-01", 0, 0], ["2026-01-02", -2, 1], ["2026-01-03", 4, 2]],
  } }) });
  const [heading, legend, graph, slider, summary] = nodes.chart.children;
  assert.deepEqual(summary.children[2].children.map(n => n.textContent), ["A  1", "B  1", "Tied  1"]);
  const cursor = summary.children[1].children.at(-1);
  assert.equal(Number(cursor.x1), 468);
  assert.equal(nodes.gate.hidden, true);
  assert.equal(heading.children[1].textContent, "Jan 3, 2026");
  assert.equal(graph.children.filter(n => n.points).length, 2);
  slider.value = "1";
  slider.oninput();
  assert.equal(slider["aria-valuetext"], "2026-01-02 A -2.00%, B 1.00%");
  assert.equal(Number(cursor.x1), 240);
  assert.equal(legend.children[2].children[1].textContent, "B ahead");
});

test("single series exposes the named reference, cursor and dates without changing allocations", () => {
  const { channel, nodes } = preview("#" + "a".repeat(43));
  const publish = report => channel.onmessage({data: JSON.stringify({report})});
  const report = { type: "trend", title: "Distance from peak", source: "Observations", unit: "%",
    rows: [["2026-01-02", 0], ["2026-01-05", -12], ["2026-01-06", -10.38]],
    reference: ["Watch level", -10] };
  publish(report);
  const [heading, legend, graph, slider, range] = nodes.chart.children;
  assert.equal(range.children.length, 3);
  assert.equal(legend.children[1].textContent, "0.38 percentage points below Watch level");
  slider.value = "1";
  slider.oninput();
  assert.equal(heading.children[1].textContent, "Jan 5, 2026");
  assert.match(slider["aria-valuetext"], /-12.00%/);
  assert.equal(graph.children.some(n => String(n.points).includes("NaN")), false);
  publish({...report, reference: undefined, rows: report.rows.map(([d]) => [d, 0])});
  assert.ok(nodes.chart.children[2].children.some(n => n.points && !n.points.includes("NaN")));
  publish({type:"donut", title:"Allocation", source:"Sample", unit:"USD", rows:[["A", 1], ["B", 2]]});
  assert.equal(nodes.chart.children.at(-1).className, "legend");
});

test("the frame gets only drawing inputs and is replaced with the next report", () => {
  const {channel, nodes, listeners} = preview("#" + "b".repeat(43));
  const report = {type:"canvas", title:"Route", summary:"Three stops", source:"Guide",
    program:"ctx.fillText(data.label, 10, 25)", data:{label:"Station"}};
  const update = report => channel.onmessage({data:JSON.stringify({report})});
  update(report);
  const [frame] = nodes.chart.children;
  assert.equal(frame.sandbox, "allow-scripts");
  assert.equal(frame.referrerPolicy, "no-referrer");
  const sent = [];
  frame.contentWindow = {postMessage: value => sent.push(value)};
  frame.onload();
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [{program:report.program, data:report.data}]);
  listeners.message({source:frame.contentWindow, data:"drawn"});
  assert.equal(nodes.chart.children[2].textContent, report.summary);
  assert.deepEqual(nodes.context.children.map(n => n.textContent), [report.summary, report.source]);
  assert.equal(nodes.chart.children.length, 3);
  update({...report, title:"New route"});
  assert.ok(nodes.chart.children.includes(frame));
  const second = nodes.chart.children.at(-1);
  second.contentWindow = {};
  listeners.message({source:second.contentWindow, data:"failed"});
  assert.ok(nodes.chart.children.includes(frame));
  const retry = nodes.chart.children.at(-1);
  retry.contentWindow = {};
  listeners.message({source:second.contentWindow, data:"drawn"});
  assert.ok(nodes.chart.children.includes(frame));
  listeners.message({source:retry.contentWindow, data:"drawn"});
  assert.ok(!nodes.chart.children.includes(frame));
  assert.equal(nodes.progress.hidden, true);
  update({...report, title:"Unavailable"});
  for (let i = 0; i < 2; ++i) {
    const failed = nodes.chart.children.at(-1);
    failed.contentWindow = {};
    listeners.message({source:failed.contentWindow, data:"failed"});
  }
  assert.ok(nodes.chart.children.includes(retry));
  assert.equal(nodes.progress.className, "error");
  listeners.message({source:retry.contentWindow, data:"failed"});
  assert.equal(nodes.chart.children.length, 2);
  assert.equal(nodes.chart.children[1].textContent, report.summary);
  assert.equal(nodes.chart.children[1].className, "summary");
  channel.onclose({code:4003});
  assert.equal(nodes.chart.children.length,0);
});
