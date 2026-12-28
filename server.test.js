import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createView } from "./server.js";
import { initial } from "./scene.js";

async function start(t, model, instance = createView(model)) {
  const server = instance.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const url = "http://127.0.0.1:" + server.address().port;
  const post = (path, input, headers = {}) =>
    fetch(url + path, {
      method: "POST",
      body: JSON.stringify(input),
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        ...headers,
      },
    });
  const snapshot = async () => {
    const res = await fetch(url + "/events");
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let s = "";
    while (!s.endsWith("\n\n")) s += (await reader.read()).value;
    await reader.cancel();
    return JSON.parse(s.slice(6));
  };
  return { post, snapshot };
}

test("generic JSON is isolated from shared chat and concurrent requests", async (t) => {
  const { post, snapshot } = await start(t, async (data, source) => ({
    reply: source ? "workspace" : JSON.stringify(data),
    scene: source ? null : initial,
  }));
  const history = [
    { name: "A", content: { private: "workspace only" } },
    { role: "agent", data: 3 },
  ];
  assert.equal((await post("/chat", { history })).status, 202);
  const before = await snapshot();
  assert.equal(before.messages.length, 3);
  await Promise.all(
    [
      [
        { from: "A", text: "你好" },
        { from: "B", data: 2 },
      ],
      { input: [1, 2], other: true },
      "visualize",
    ].map(async (data) => {
      const res = await post("/visualize", data);
      assert.equal(res.status, 200);
      const { reply, scene } = await res.json();
      assert.deepEqual(JSON.parse(reply), data);
      assert.deepEqual(scene, initial);
    }),
  );
  assert.deepEqual(await snapshot(), before);
});
test("invalid requests never reach the model and invalid output cannot publish", async (t) => {
  let calls = 0;
  const { post, snapshot } = await start(t, async () => {
    calls++;
    return { reply: "oops", scene: {} };
  });
  for (const item of [
    { history: [[]] },
    { history: [{ name: {} }] },
    { text: " " },
    { text: "a", history: [] },
    null,
  ])
    assert.equal((await post("/chat", item)).status, 400);
  assert.equal(
    (await post("/visualize", {}, { Origin: "https://elsewhere.example" }))
      .status,
    403,
  );
  assert.equal(
    (await post("/visualize", {}, { "Content-Type": "text/plain" })).status,
    415,
  );
  assert.equal((await post("/visualize", "界".repeat(180000))).status, 413);
  assert.equal(
    (
      await post(
        "/visualize",
        Array(70)
          .fill(1)
          .reduce((a) => [a], 0),
      )
    ).status,
    400,
  );
  assert.equal(calls, 0);
  assert.equal((await post("/visualize", { x: 1 })).status, 502);
  assert.equal((await post("/chat", { text: "draw" })).status, 202);
  const s = await snapshot();
  assert.ok(s.error);
  assert.equal(s.rev, 0);
  assert.deepEqual(s.scene, initial);
});
test("a manual edit wins a race, retry sees it and stale writes fail", async (t) => {
  const gate = Promise.withResolvers();
  let count = 0;
  const { post, snapshot } = await start(t, async (messages, source) => {
    if (!count++) return gate.promise;
    return { reply: source.title, scene: null };
  });
  await post("/chat", { text: "change" });
  assert.equal((await post("/chat", { text: "busy" })).status, 409);
  const edit = { rev: 0, scene: { ...initial, title: "Manual" } };
  assert.equal((await post("/scene", edit)).status, 202);
  assert.equal((await post("/scene", edit)).status, 409);
  gate.resolve({ reply: "stale", scene: initial });
  const saved = await snapshot();
  assert.match(saved.error, /changed/);
  assert.equal(saved.scene.title, "Manual");
  await post("/chat", { retry: true });
  const final = await snapshot();
  assert.deepEqual(
    final.messages.map((m) => m.content),
    ["change", "Manual"],
  );
  assert.equal(final.busy, false);
});
test("model capacity recovers after rejected calls", async (t) => {
  const gate = Promise.withResolvers(),
    full = Promise.withResolvers();
  let calls = 0;
  const { post } = await start(t, () => {
    if (++calls === 3) full.resolve();
    return gate.promise;
  });
  const pending = [1, 2, 3].map((i) => post("/visualize", i));
  await full.promise;
  assert.equal((await post("/visualize", 4)).status, 429);
  gate.reject(Error("offline"));
  for (const result of await Promise.all(pending))
    assert.equal(result.status, 502);
  assert.equal((await post("/visualize", 5)).status, 502);
});
import { PassThrough } from "node:stream";
import { reportView } from "./viewer.js";

test("local reports stay read-only and recover from bad updates and reconnects", async (t) => {
  const input = new PassThrough();
  const { post, snapshot } = await start(t, null, reportView(input));
  assert.equal((await snapshot()).scene, null);
  const data = {
    title: "Attendance",
    unit: "People",
    source: "Register",
    type: "bar",
    rows: [["May", 12]],
  };
  const raw = JSON.stringify(data);
  input.write(raw.slice(0, 10));
  input.write(raw.slice(10) + "\n");
  assert.deepEqual((await snapshot()).report, data);
  for (const path of ["/chat", "/visualize", "/scene"])
    assert.equal((await post(path, {})).status, 405);
  for (const invalid of [
    "{",
    "x".repeat(65537),
    JSON.stringify({
      ...data,
      rows: [
        ["X", 1],
        ["X", 2],
      ],
    }),
    JSON.stringify({ ...data, type: "pie", rows: [["May", -1]] }),
  ]) {
    input.write(invalid + "\n");
    const s = await snapshot();
    assert.match(s.error, /rejected/);
    assert.deepEqual(s.report, data);
    assert.equal(s.rev, 1);
  }
  data.rows[0][1] = 19;
  input.write(JSON.stringify(data) + "\n");
  const current = await snapshot();
  assert.equal(current.rev, 2);
  assert.equal(current.error, "");
  assert.deepEqual(current.report, data);
  input.end();
  await once(input, "end");
  assert.match((await snapshot()).error, /disconnected/);
});

test("a slower quote cannot replace the latest request or a manual report", async (t) => {
  const input = new PassThrough();
  let finish;
  const { snapshot } = await start(
    t,
    null,
    reportView(
      input,
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    ),
  );
  input.write('{"source":"yahoo","positions":[{"symbol":"IBM"}]}\n');
  const data = {
    title: "Practice",
    unit: "People",
    source: "Register",
    type: "bar",
    rows: [["Friday", 12]],
  };
  input.write(JSON.stringify(data) + "\n");
  finish({ type: "market" });
  assert.deepEqual((await snapshot()).report, data);
  input.end();
});

test("browser adjustments stay scoped to the current view and cannot supply market prices", async (t) => {
  const report = {
    stocks: [{ symbol: "XYZ", prices: [10, 11], units: 2 }],
    days: ["2026-01-02", "2026-01-05"],
    view: { kind: "holdings" },
  };
  const seen = [];
  const instance = createView(
    async (_, source, previous) => {
      seen.push(previous?.view);
      return { reply: "Acknowledged", scene: null };
    },
    null,
    null,
    { report },
  );
  const { post, snapshot } = await start(t, null, instance);
  const view = { kind: "scenario", symbol: "XYZ", percent: -7 };
  assert.equal((await post("/market", { rev: 0, view })).status, 202);
  assert.equal((await post("/market", { rev: 0, view })).status, 409);
  assert.equal(
    (await post("/market", { rev: 1, view: { ...view, prices: [44, 55] } }))
      .status,
    400,
  );
  assert.equal((await post("/scene", { rev: 1, scene: initial })).status, 405);
  assert.equal(
    (await post("/visualize", { question: "How much has it changed?" })).status,
    200,
  );
  assert.equal(
    (await post("/chat", { text: "What does that leave me with?" })).status,
    202,
  );
  assert.deepEqual(seen, [undefined, view]);
  assert.deepEqual((await snapshot()).market.stocks, [
    { symbol: "XYZ", prices: [10, 11], units: 2 },
  ]);
});
