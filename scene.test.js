import test from "node:test";
import assert from "node:assert/strict";
import { initial, checkUpdate, scene } from "./scene.js";
import { resolveScene } from "./agent.js";
const patch = (s, ...changes) => resolveScene({ patch: changes }, s);
test("agent can update the chart while preserving a locked manual edit", () => {
  const lock = checkUpdate(
    initial,
    patch(initial, { id: "m0", value: 28765, editable: false }),
    false,
  );
  const result = checkUpdate(
    lock,
    patch(lock, { id: "sales", type: "bar" }, { id: "m1", value: 31234 }),
    true,
  );
  assert.equal(result.panels[0].items[0].value, 28765);
  assert.equal(result.panels[0].items[1].value, 31234);
  assert.equal(result.panels[0].type, "bar");
  assert.equal(initial.panels[0].items[0].value, 18200);
  for (const change of [{ value: 3 }, { editable: true }, { label: "Other" }])
    assert.throws(
      () => checkUpdate(lock, patch(lock, { id: "m0", ...change }), true),
      /Unlock/,
    );
  assert.throws(
    () =>
      checkUpdate(
        lock,
        patch(lock, { id: "m0", value: 5, editable: true }),
        false,
      ),
    /Unlock/,
  );
  assert.doesNotThrow(() =>
    checkUpdate(lock, patch(lock, { id: "m0", editable: true }), false),
  );
});
test("panel lock protects child edits and replacement", () => {
  const lock = patch(initial, { id: "sales", editable: false });
  assert.throws(
    () => checkUpdate(lock, patch(lock, { id: "m1", value: 7 }), true),
    /Unlock/,
  );
  assert.throws(
    () =>
      checkUpdate(
        lock,
        resolveScene(
          {
            scene: {
              title: "New",
              objects: [{ id: "sphere", label: "Ball", shape: "sphere" }],
            },
          },
          lock,
        ),
        true,
      ),
    /Unlock/,
  );
});
test("reject broken geometry, links, ids and negative pie data", () => {
  for (const change of [
    { x: 101 },
    { links: [["m0", "missing"]] },
    { type: "pie", items: [{ ...initial.panels[0].items[0], value: -2 }] },
    { items: Array(2).fill(initial.panels[0].items[0]) },
  ])
    assert.throws(() =>
      scene.parse(patch(initial, { id: "sales", ...change })),
    );
});
test("chart and 3D source can coexist and move independently", () => {
  const combined = scene.parse(
    resolveScene(
      {
        scene: {
          ...initial,
          objects: [{ id: "blue", label: "Blue", shape: "sphere", x: 33 }],
        },
      },
      initial,
    ),
  );
  const after = checkUpdate(
    combined,
    patch(combined, { id: "blue", x: 22, y: 10 }),
    false,
  );
  assert.equal(after.objects[0].x, 22);
  assert.deepEqual(after.panels, initial.panels);
});
test("locked numbers keep their units and remain chart data", () => {
  const before = patch(initial, { id: "m0", editable: false });
  for (const change of [{ unit: "%" }, { type: "flow" }]) {
    for (const agent of [false, true])
      assert.throws(
        () =>
          checkUpdate(before, patch(before, { id: "sales", ...change }), agent),
        /locked/i,
      );
  }
  assert.equal(
    checkUpdate(before, patch(before, { id: "sales", type: "bar" }), true)
      .panels[0].type,
    "bar",
  );
});
test("never fill omitted chart measurements with zero or silently drop model edits", () => {
  const p = {
    id: "count",
    label: "Count",
    type: "line",
    items: [{ id: "a", label: "A" }],
  };
  const decode = (panel) =>
    scene.parse(
      resolveScene({ scene: { title: "Example", panels: [panel] } }, null),
    );
  assert.throws(() => decode(p));
  p.items[0].value = 0;
  assert.equal(decode(p).panels[0].items[0].value, 0);
  assert.throws(() => decode({ ...p, type: "pie" }));
  assert.throws(() => scene.parse(patch(initial, { id: "m0", amount: 500 })));
  assert.throws(() => resolveScene({ patch: [], scene: null }, initial));
});
test("zero-extent solids and missing shape types cannot become arbitrary boxes", () => {
  const o = { id: "a", label: "A" };
  const decode = (object) =>
    scene.parse(
      resolveScene({ scene: { title: "Example", objects: [object] } }, null),
    );
  assert.throws(() => decode(o));
  assert.throws(() => decode({ ...o, shape: "box", size: [0, 1, 2] }));
});
