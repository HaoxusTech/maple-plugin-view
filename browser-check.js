// Local production bundle with deterministic scene responses. No model or login.
import { chromium } from "playwright";
import { createHash } from "node:crypto";
import { once } from "node:events";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { reportView } from "./viewer.js";
import { createView } from "./server.js";
import { resolveScene } from "./agent.js";

const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader"],
});
const server = createView(async (messages) => {
  const title = messages.at(-1).content;
  const scene =
    title === "Flow"
      ? {
          title,
          panels: [
            {
              id: "p",
              label: "Steps",
              type: "flow",
              items: [
                { label: "Start", id: "a", x: 25, y: 25 },
                { label: "End", id: "b", x: 75, y: 75 },
              ],
              links: [["a", "b"]],
            },
          ],
        }
      : {
          title,
          objects: [
            { id: "ball", shape: "sphere", label: "Ball", size: [25, 25, 25] },
          ],
        };
  return { reply: title, scene: resolveScene({ scene }) };
}).listen(0, "127.0.0.1");
await once(server, "listening");
try {
  const stream = new PassThrough();
  const reports = reportView(stream).listen(0, "127.0.0.1");
  await once(reports, "listening");
  try {
    const page = await browser.newPage();
    await page.goto("http://127.0.0.1:" + reports.address().port);
    await page.getByText("Waiting for data…").waitFor();
    for (const [step, count, width] of [
      [1, 2.5, 1200],
      [2, 3.5, 1200],
      [3, 3.5, 390],
    ]) {
      await page.setViewportSize({ width, height: 850 });
      const rows = [
        ["Adobe", 4],
        ["Costco", count],
        ["IBM", 2],
      ];
      stream.write(
        JSON.stringify({
          title: "My stock holdings",
          source: "Maple-Syrup · Sample portfolio",
          unit: "Shares",
          type: "bar",
          rows,
        }) + "\n",
      );
      await page.getByText("Snapshot " + step, { exact: false }).waitFor();
      const chart = page.locator(".report canvas");
      await chart.waitFor();
      assert.ok((await chart.boundingBox()).width > 250);
      assert.deepEqual(
        await page.locator("tbody td").allTextContents(),
        rows.map(([, n]) => String(n)),
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.env.VIEW_PROOF) {
        await page.waitForTimeout(1300);
        await page.screenshot({
          path: process.env.VIEW_PROOF + "/holdings-" + step + ".png",
          fullPage: true,
        });
      }
    }
    await page.close();
    console.log("Report replacement and narrow layout passed");
  } finally {
    reports.closeAllConnections();
    reports.close();
  }
  const url = "http://127.0.0.1:" + server.address().port;
  const a = await browser.newPage(),
    b = await browser.newPage();
  for (const page of [a, b]) {
    await page.goto(url);
    await page.getByText("Connected", { exact: true }).waitFor();
  }
  const draft = a.getByRole("textbox", { name: "Message Maple" });
  await a.route("**/chat", (r) =>
    r.fulfill({ status: 429, body: "Test overload" }),
  );
  await draft.fill("Keep my unsent message");
  await draft.press("Enter");
  const alert = a.getByText(/Test overload/);
  await alert.waitFor({ timeout: 4000 });
  assert.equal(await draft.inputValue(), "Keep my unsent message");
  await alert.click();
  await a.setViewportSize({ width: 320, height: 680 });
  await a.getByRole("button", { name: "Expand view" }).click();
  assert.ok(await draft.isHidden());
  assert.ok(
    await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await a.getByRole("button", { name: "Show chat" }).click();
  assert.equal(await draft.inputValue(), "Keep my unsent message");
  await a.setViewportSize({ width: 1280, height: 720 });
  await a.unroute("**/chat");
  const chat = async (text) => {
    const r = await a.request.post(url + "/chat", { data: { text } });
    assert.equal(r.status(), 202);
    await a.locator("header strong").getByText(text).waitFor();
  };
  await chat("Flow");
  const node = b.locator(".react-flow__node").first();
  await node.waitFor();
  await node.hover();
  console.log("Second tab received Flow");
  await b.route("**/scene", (route) =>
    route.fulfill({ status: 409, body: "Rejected test edit" }),
  );
  async function rejectDrag(locator, read) {
    const box = await locator.boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    const before = await read();
    await b.mouse.move(x, y);
    await b.mouse.down();
    await b.mouse.move(x + 70, y + 50, { steps: 10 });
    assert.notDeepEqual(await read(), before);
    await b.mouse.up();
    const error = b.getByText("Rejected test edit");
    await error.waitFor({ timeout: 5000 });
    await error.click();
    await b.mouse.move(0, 0);
    assert.deepEqual(await read(), before);
  }
  await rejectDrag(node, () => node.evaluate((el) => el.style.transform));
  console.log("Rejected flow drag restored the original position");
  await b.context().setOffline(true);
  server.closeAllConnections();
  await b.getByText("Reconnecting").waitFor();
  await chat("Space");
  await b.context().setOffline(false);
  const canvas = b.locator(".space canvas");
  await canvas.waitFor();
  await b.getByText("Connected", { exact: true }).waitFor();
  console.log("Reconnected to the new 3D scene");
  await rejectDrag(canvas, () =>
    canvas
      .screenshot()
      .then((image) => createHash("sha256").update(image).digest("hex")),
  );
  console.log("Rejected sphere drag restored the original image");
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
