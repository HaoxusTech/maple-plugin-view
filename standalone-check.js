// Run against a fresh standalone process. Sends real chat requests and uses the configured model and price provider.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

const base = "http://127.0.0.1:" + (process.env.PORT || 4176);
const out = process.env.MAPLE_VIEW_EVIDENCE;
if (!out)
  throw Error(
    "Set MAPLE_VIEW_EVIDENCE to an output directory outside the repository.",
  );
await mkdir(out, { recursive: true });
const questions = [
  [
    "I have 4 shares of Adobe, 3.5 shares of Costco and 2 shares of IBM. Can you show my sample portfolio?",
    "holdings",
  ],
  ["How's my portfolio doing today?", "drivers", "day"],
  [
    "Why am I down this month when everything went up today?",
    "drivers",
    "month",
  ],
  ["Would I have done better just buying the S&P 500?", "compare", "month"],
  ["What if Costco drops 15%?", "scenario"],
  ["Actually, I only own 2.5 shares of Costco.", "holdings"],
  ["How has IBM performed over the past year?", "history", "year"],
  ["Am I too dependent on any one company?", "exposure"],
];
async function snapshot() {
  const stream = (await fetch(base + "/events")).body
    .pipeThrough(new TextDecoderStream())
    .getReader();
  let data = "";
  while (!data.includes("\n\n")) data += (await stream.read()).value;
  await stream.cancel();
  return JSON.parse(data.split("\n")[0].slice(6));
}
const start = await snapshot();
assert.ok(
  !start.messages.length && !start.market && !start.rev,
  "Start with a fresh test workspace.",
);
const b = await chromium.launch();
try {
  const p = await b.newPage({ viewport: { width: 1480, height: 920 } });
  p.on("pageerror", (e) => console.log(e.message));
  await p.goto(base);
  const fails = [];
  for (const [i, [text, kind, period]] of questions.entries()) {
    const input = p.getByLabel("Message Maple");
    await input.fill(text);
    const sent = p.waitForResponse((r) => r.url() === base + "/chat");
    await p.getByRole("button", { name: "Send", exact: true }).click();
    assert.equal((await sent).status(), 202);
    await p.waitForFunction(
      (n) =>
        document.querySelectorAll(".answer").length > n ||
        document.querySelector('[role="alert"]'),
      i,
      { timeout: 140000 },
    );
    await p.waitForTimeout(850);
    const state = await snapshot();
    const visible = await p.locator("body").innerText();
    await p.screenshot({ path: join(out, i + ".png"), fullPage: true });
    await writeFile(
      join(out, i + ".json"),
      JSON.stringify({ text, state, visible }),
    );
    const market = state.market,
      view = market?.view;
    console.log(i, view, state.error || state.messages.at(-1).content);
    assert.ok(!state.error, state.error);
    try {
      assert.equal(state.messages.at(-2).content, text);
      assert.equal(view.kind, kind);
      if (period) assert.equal(view.period, period);
      assert.equal(
        await p.locator(".portfolio").getAttribute("data-view"),
        kind,
      );
      assert.equal(market.stocks.length, 3);
      assert.equal(
        market.stocks.find((s) => s.symbol === "COST").units,
        i < 5 ? 3.5 : 2.5,
      );
      if (kind === "history") assert.equal(view.symbol, "IBM");
      if (kind === "scenario") {
        assert.equal(view.percent, -15);
        assert.equal(view.symbol, "COST");
      }
      if (kind === "compare") assert.ok(market.benchmark);
    } catch (e) {
      fails.push([i, e.message]);
    }
  }
  assert.deepEqual(fails, []);
} finally {
  await b.close();
}
