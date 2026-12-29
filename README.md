# Maple-View

Maple-View turns a conversation into a shared, editable visualization.
The standalone prototype pairs a canvas with [assistant-ui](https://www.assistant-ui.com/) chat.
Maple deployments use a pinned version of the plugin.

Maple-View is licensed under the [Apache License 2.0](LICENSE).
The license covers the plugin independently of Maple Core.

## Package layout

The repository follows the Maple plugin template. The
[local Codex marketplace](.agents/plugins/marketplace.json) points to the
[package](modules/maple-view/.codex-plugin/plugin.json) with its chart skill.
The standalone app, browser dependencies and test fixtures stay outside
that package.

To check a release from a Linux Maple checkout with plugin inspection support,
set `plugin` to the absolute path of this repository and run

```sh
python3 -m scripts.plugin_catalog --inspect "$plugin" --revision "$(git -C "$plugin" rev-parse HEAD)"
```

Expect the `maple-view` catalog entry. Discovery does not activate a Slack
pane or grant access to a worker model.

The [manifest](manifest.json) selects the drawing worker through
`worker_model`. It defaults to `gpt-6.1-terra`. Choose an alias registered
in the deployment gateway and refresh the host pin and catalog together.
Only live board creation and revision through `prepare_view` use this
model. Chat, research, images and scheduled work keep their own routes.
Steering stays in the active turn.

## Background and foreground rendering

- **Background rendering** uses Three.js for shapes and custom paths. Drag objects or orbit the scene by dragging empty space.
- **Foreground rendering** uses React Flow for [CoWeb](https://github.com/covariant-cloud/coweb_backend)-style diagrams and Apache ECharts for line, bar and pie charts.

Select an item to edit or lock it. Drag a panel by its grip. Open **View source** to see the JSON that drives the renderers. Each turn sends the conversation and current source to Codex. A late reply cannot overwrite a newer edit.

## Run locally

Use Node.js 24 and a signed-in Codex CLI on your PATH. Run `npm ci`, `npm run build`, then `npm start`. Open [Maple-View](http://127.0.0.1:4176). Run `npm test` for scene checks.

Try changing January and asking “What is January now? Show this as bars.”

This local prototype shares one in-memory workspace across tabs. Restarting clears the conversation. The optional local portfolio file described below keeps share counts only. Use sample data. There are no separate user accounts or remote access controls. The agent produces validated scene JSON and cannot execute generated JavaScript in the page.

For standalone integration, POST JSON to `/chat` with `{"text":"..."}` or replace the conversation with `{"history":[{"role":"user","name":"Alex","content":"Plot A 3 and B 7"}]}`. Each message can carry additional JSON fields. Subscribe to `/events` for the current snapshot and live updates.

## Generic requests

POST any JSON directly to `/visualize` with Content-Type `application/json`. For example, send `{"discussion":[{"speaker":"A","utterance":"Plot counts as a pie"},{"speaker":"B","counts":{"Maple":8,"Oak":12}}]}`. The response contains `reply` and a validated `scene`, which can be null for a text answer. This endpoint is stateless. It never reads or replaces the browser conversation. Use `/chat` only to deliberately update the single shared local workspace.

Requests accept up to 512 KiB of UTF-8 JSON and 64 levels, including leaf values. Use ordinary JSON numbers within JavaScript precision, or strings for exact identifiers. Invalid requests return 400, oversized inputs 413, unsupported content types 415 and capacity conflicts 429. Three model calls can run at once. A failed generic model result returns 502. The shared workspace accepts one chat turn at a time, up to 500 input messages and 512 KiB of history. Send a shorter history to replace a full conversation. Concurrent edits use revision checks and return 409 on conflict.

The standalone Node process listens on loopback. Treat local callers as trusted. The service runs Codex under the current account in ephemeral read-only mode with shell, apps, plugins and search disabled. This is process separation, not an OS sandbox or a multi-tenant deployment. Do not expose this server publicly or connect Maple credentials to it.

For the optional browser regression check, run `npx playwright install chromium` and `npm run test:browser` after building. This starts its own local fixture with deterministic responses and checks drag recovery and reconnect without a model account.
## Local Maple plugin

The [skill](modules/maple-view/skills/maple-view/SKILL.md) describes the report
format. After building, run `node viewer.js` and paste one JSON report per
line on standard input. Open http://127.0.0.1:4177 and send another report
to replace the chart and table together. Keep the input open while publishing.
The source label comes from the sender. Connected refers to browser transport,
not data freshness. Each complete line is a replacement in arrival order.
Use one trusted writer and synthetic data only. This loopback process is
readable by other local users. It has no Slack grants or portfolio access.
It rejects writes from the browser and does not start the standalone agent.

## Yahoo Finance skill

Run `node server.js --yahoo` for standalone chat. Ask “How has IBM been
doing lately?” The [skill](modules/maple-view/skills/maple-view/SKILL.md)
tells the model to request symbols and gives it the expected output shape.
The trusted Node host resolves market requests on demand. For the read-only
report pipe use `node viewer.js --yahoo` and send one line like

```json
{"source":"yahoo","positions":[{"symbol":"IBM"}]}
```

The pipe refreshes every five minutes while open. The standalone model
requests data per turn. Without the flag the Yahoo reader is disabled.
Only use trusted local inputs. Enabling lookup lets the model select up to
12 US tickers per request. For holdings, the reader also requests SPY for comparison. The host sends symbols to Yahoo, never position
sizes or chat text. No caller-supplied URLs are accepted.

[marketReport](modules/maple-view/skills/maple-view/market.js) takes a validated
request and a host reader. The [local reader](yahoo.js) uses the public Yahoo
Finance chart endpoint for daily USD prices, which may be delayed or unavailable.
A deployment must use an approved InkBox reader. Keep the local reader out
of the Sandbox. No production adapter or data entitlement is assumed.

The [ECharts view](Market.jsx) shows five or twenty trading intervals or up to one year. The
five-day comparison uses six observations. Values use prices rounded to cents.
The latest observation can be a partial session. Quotes more than three days
old are labeled. Missing quotes or mismatched sessions reject the replacement.
The portfolio uses constant share quantities, excluding cash flows and dividends.


With quantities, the chart compares percentage changes against SPY over
matching dates. It omits the reference if unavailable and reuses an existing SPY holding for the reference when present.
The summary reports the offsetting gains and losses for the selected period.
Position values are rounded to cents before subtraction. The blue line
uses constant share quantities. The dashed line is the price change of the
ETF, excluding dividends. Expand Sources and calculation for the links.

## Standalone portfolio chat

Run `npm ci`, `npm run build`, then `node server.js --yahoo` and open
[the workspace](http://127.0.0.1:4176). Try “I have four Adobe shares,
3.5 Costco and two IBM. How did they do today?” Follow up with “How
about this month?” or “What if Costco fell 15%?”

The agent selects a view and date range. The service loads Yahoo prices,
computes the figures and publishes one revision to connected browsers.
Month to date uses the previous month's final close. The most recent
observation may predate today. The comparison uses SPY price changes.
A hypothetical shock is applied to one position before rounding the
position to cents. Drag the slider to preview the result. Releasing it
shares the assumption with other tabs and the next chat turn. Actual
prices are read-only. Correct a share count in chat to change the baseline.

Use `--save-portfolio` alongside `--yahoo` to persist the latest portfolio
in `.maple-view-portfolio.json` in your home directory. Set
`MAPLE_VIEW_DATA_DIR` to an existing private directory for an isolated
workspace. This opt-in file holds symbols, quantities and sample status
in plain text. Use one process per directory. Restarting fetches prices
again. The file does not sync to a brokerage or Maple-Syrup.

To reproduce the local chat journey use a fresh server with no prior
data. Set `MAPLE_VIEW_EVIDENCE` to a new directory outside this repository,
then run `node standalone-check.js` in another shell. Match the server's
`PORT` if customized. This sends a sample portfolio and seven questions
through the browser composer using real Codex calls and Yahoo requests.
It saves screenshots and conversation snapshots, checks the selected
views and the correction, and leaves the last view open on the server.
The wording assumes a down month and up day. Compare against observed
dates when repeating on another day.

### Slack stock board

Run `npm ci` and `npm run build:pane` and deploy the entire `dist-pane/`
directory as the Slack service's view assets. No external content is loaded.
The decorative landscape uses the bundled Three.js camera and projection.
Move over either plot or use the arrow keys on the slider to compare a date.
The lower plot shows the lead at each observation, with the first series
above zero and the second below. Counts include ties and the starting point.

Any question can use an original visual. The model supplies the drawing
and its data separately. No per-topic layout is required. The foreground
is a transparent canvas over the shared Three.js landscape. Static scenes
redraw on input or resize and animation opts into additional frames.
Drawings run in an isolated browser worker in a sandboxed frame.
The host must serve the bootstrap with its own script hash and restrictive
content policy. The generated drawing has no access to the board or DOM.
Unsupported browsers retain the plain-language summary.
