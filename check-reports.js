import { chromium } from "playwright";
import { PassThrough } from "node:stream";
import { reportView } from "./viewer.js";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const dir = process.argv[2] + "/";
const reports = Object.fromEntries(
  readFileSync(dir + "run.jsonl", "utf8")
    .trim()
    .split("\n")
    .map((x) => {
      let r = JSON.parse(x);
      return [r.case.slice(7), r];
    }),
);
let input = new PassThrough(),
  s = reportView(input);
await new Promise((r) => s.listen(0, "127.0.0.1", r));
let url = "http://127.0.0.1:" + s.address().port;
const b = await chromium.launch();
try {
  const a = await b.newPage({ viewport: { width: 1300, height: 840 } }),
    c = await b.newPage({ viewport: { width: 390, height: 844 } });
  await Promise.all([a.goto(url), c.goto(url)]);
  let t = await a.evaluate(() => performance.timeOrigin),
    mobile = await c.evaluate(() => performance.timeOrigin);
  let rev = 0;
  for (let id of [
    "01",
    "02",
    "03",
    "04",
    "05",
    "06",
    "07",
    "08",
    "11_105",
    "11_95",
    "11_94",
    "12",
    "13",
    "14",
    "15",
    "16",
    "17",
    "20_retry",
  ]) {
    const r = reports[id]?.report;
    assert.ok(r, "Missing report for " + id);
    if (id === "08") {
      await c.context().setOffline(true);
      s.closeAllConnections();
      await c.getByText("Reconnecting").waitFor({ timeout: 6000 });
    }
    input.write(JSON.stringify(r) + "\n");
    rev++;
    await a
      .getByText("Snapshot " + rev, { exact: false })
      .waitFor({ timeout: 6000 });
    if (id === "08") {
      await c.context().setOffline(false);
    }
    await c
      .getByText("Snapshot " + rev, { exact: false })
      .waitFor({ timeout: 8000 });
    for (const p of [a, c]) {
      const cells = await p.locator("tbody tr").allTextContents();
      assert.equal(cells.length, r.rows.length);
      for (const [i, [label, n]] of r.rows.entries()) {
        assert.ok(cells[i].includes(label) && cells[i].includes(String(n)));
      }
    }
    assert.equal(t, await a.evaluate(() => performance.timeOrigin));
    assert.equal(mobile, await c.evaluate(() => performance.timeOrigin));
    console.log(id, rev, r.rows.length);
    if (["01", "03", "05", "07", "08", "16"].includes(id)) {
      await a.waitForTimeout(650);
      await a.screenshot({ path: dir + "view-" + id + ".png", fullPage: true });
      await c.screenshot({
        path: dir + "phone-" + id + ".png",
        fullPage: true,
      });
    }
  }
  const other = await b.newPage();
  await other.goto(url);
  if (
    await other
      .getByText("Snapshot " + rev, { exact: false })
      .waitFor({ timeout: 5000 })
      .then(
        () => true,
        () => false,
      )
  ) {
    process.exitCode = 1;
    console.warn(
      "19 FAILED: separate context can read local workspace, no Slack grant",
    );
  }
  for (const path of ["/scene", "/chat", "/market"])
    assert.equal(
      (
        await fetch(url + path, {
          method: "POST",
          body: "{}",
          headers: { "Content-Type": "application/json" },
        })
      ).status,
      405,
    );
  let cross = await fetch(url + "/events", {
    headers: { Origin: "https://foreign.example" },
  });
  console.log("cross-origin", cross.status);
  assert.equal(cross.status, 403);
} finally {
  await b.close();
  input.end();
  s.close();
}
