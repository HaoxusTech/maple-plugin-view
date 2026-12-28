import http from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { initial, checkUpdate, scene } from "./scene.js";
import { resolveMarket, validateFocus, positionsOf } from "./focus.js";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { request } from "./modules/maple-view/skills/maple-view/market.js";
import { yahoo } from "./yahoo.js";
import { ask } from "./agent.js";

const maxBytes = 512 * 1024;
const bytes = (value) => Buffer.byteLength(JSON.stringify(value));
const chatInput = z.union([
  z.strictObject({ text: z.string().trim().min(1) }),
  z.strictObject({
    history: z
      .array(z.looseObject({ name: z.string().optional() }))
      .min(1)
      .max(500),
  }),
  z.strictObject({ retry: z.literal(true) }),
]);
function parse(raw) {
  let depth = 0;
  const data = JSON.parse(raw);
  // Avoid recursive serialization of pathological input.
  let level = [data];
  while (level.length) {
    if (++depth > 64) throw Error("JSON is nested too deeply.");

    if (level.some((v) => typeof v === "number" && !Number.isFinite(v)))
      throw Error("Non-finite number.");
    level = level.flatMap((v) =>
      v && typeof v === "object" ? Object.values(v) : [],
    );
  }
  return data;
}
function failure(e) {
  return e instanceof Error && e.name === "Error"
    ? e.message
    : "Invalid response from the visual agent. Try again.";
}

// All browser state belongs to this instance. Generic requests never use this store.
export function createView(model = ask, subscribe, lookup, workspace) {
  const clients = new Set();
  const state = {
    scene: initial,
    ...(workspace?.report ? { market: workspace.report } : {}),
    rev: 0,
    busy: false,
    error: "",
    messages: [],
  };
  let pending = 0;
  function sendSnapshot(c) {
    if (c.writableNeedDrain) {
      c.destroy();
      return;
    }
    c.write("data: " + JSON.stringify(state) + "\n\n");
  }
  const publish = () => clients.forEach(sendSnapshot);
  if (subscribe) {
    state.scene = null;
    state.report = null;
    subscribe((report, ended = false) => {
      if (report) {
        state.report = report;
        state.rev++;
        state.error = "";
      } else {
        state.error = ended ? "Source disconnected." : "Update rejected.";
        if (state.report) state.error += " Showing the last accepted snapshot.";
      }
      publish();
    });
  }
  async function generate(input, source, previous) {
    pending++;
    try {
      const result = await model(input, source, previous);
      if (lookup && result?.market) {
        try {
          return await resolveMarket(result.market, previous, lookup);
        } catch {
          throw Error(
            "I couldn’t verify the price history. Check the US ticker or try again later.",
          );
        }
      }
      if (!result?.reply?.trim() || bytes(result) > maxBytes - 128)
        throw Error("Invalid or oversized agent response.");
      return {
        reply: result.reply,
        scene:
          result.scene == null
            ? null
            : source
              ? checkUpdate(source, result.scene, true)
              : scene.parse(result.scene),
      };
    } finally {
      pending--;
    }
  }
  async function chat(messages) {
    state.busy = true;
    state.error = "";
    state.messages = messages;
    const revision = state.rev;
    publish();
    try {
      const result = await generate(messages, state.scene, state.market);
      if (revision !== state.rev)
        throw Error(
          "The view changed during this turn. Retry with the latest edits.",
        );
      if (result.market) {
        if (
          workspace &&
          result.market.stocks[0].units &&
          result.market.view.kind !== "scenario"
        )
          workspace.save(positionsOf(result.market));
        state.market = result.market;
        state.rev++;
      } else if (result.scene) {
        delete state.market;
        state.scene = result.scene;
        state.rev++;
      }
      state.messages.push({ role: "assistant", content: result.reply });
    } catch (e) {
      state.error = failure(e);
    } finally {
      state.busy = false;
      publish();
    }
  }
  return http.createServer(async (req, res) => {
    const send = (code, msg) => {
      res.writeHead(code, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(msg);
    };
    const host = req.headers.host;
    if (
      !["localhost", "127.0.0.1"].some(
        (h) => host === h + ":" + req.socket.localPort,
      ) ||
      (req.headers.origin && req.headers.origin !== "http://" + host) ||
      req.headers["sec-fetch-site"] === "cross-site"
    )
      return send(403, "Local requests only");
    const path = req.url.split("?")[0];
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "frame-ancestors 'none'; default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:",
    );
    if (req.method === "GET" && path === "/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      clients.add(res);
      res.on("close", () => clients.delete(res));
      sendSnapshot(res);
      return;
    }
    if (req.method === "POST") {
      if (subscribe) return send(405, "Read-only report");
      if (!["/scene", "/chat", "/visualize", "/market"].includes(path))
        return send(404, "Unknown request");
      if (
        req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !==
        "application/json"
      )
        return send(415, "Use application/json.");
      try {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > maxBytes) return send(413, "Request exceeds 512 KiB.");
          chunks.push(chunk);
        }
        const body = parse(
          new TextDecoder("utf8", { fatal: true }).decode(
            Buffer.concat(chunks),
          ),
        );
        if (path === "/market") {
          if (state.busy || !state.market || body?.rev !== state.rev)
            return send(409, "View changed. Retry the selection.");
          const view = validateFocus(state.market, body.view);
          state.market = { ...state.market, view };
          state.rev++;
          publish();
          return send(202, "Accepted");
        }
        if (path === "/scene") {
          if (state.market) return send(405, "Source prices are read-only.");
          if (body?.rev !== state.rev)
            return send(409, "View changed. Try that edit again.");
          const next = checkUpdate(state.scene, body.scene, false);
          if (bytes(next) > maxBytes - 128)
            return send(413, "Scene too large.");
          state.scene = next;
          state.rev++;
          publish();
          return send(202, "Accepted");
        }
        if (pending >= 3) return send(429, "Agent at capacity. Retry later.");
        if (path === "/visualize") {
          try {
            const result = await generate(body, null);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(result));
          } catch (e) {
            send(502, failure(e));
          }
          return;
        }
        if (state.busy) return send(409, "Wait for this reply.");
        const input = chatInput.parse(body);
        if (input.retry && !state.error)
          return send(409, "No failed turn to retry.");
        const messages =
          input.history ??
          (input.retry
            ? state.messages
            : [...state.messages, { role: "user", content: input.text }]);
        if (bytes(messages) > maxBytes || messages.length > 500)
          return send(413, "History limit reached. Submit a shorter history.");
        void chat(messages);
        return send(202, "Accepted");
      } catch (e) {
        return send(
          400,
          e.issues?.[0]?.message ||
            (e.name === "Error" ? e.message : "Invalid JSON request."),
        );
      }
    }
    if (req.method !== "GET") return send(405, "Unsupported method");
    const file = path === "/" ? "/index.html" : path;
    if (!/^\/(index\.html|assets\/[\w.-]+)$/.test(file))
      return send(404, "Not found");
    try {
      const data = await readFile(new URL("./dist" + file, import.meta.url));
      res.writeHead(200, {
        "Content-Type":
          {
            html: "text/html",
            js: "text/javascript",
            css: "text/css",
            woff2: "font/woff2",
          }[file.split(".").pop()] || "application/octet-stream",
      });
      res.end(data);
    } catch {
      send(404, "Run npm run build first.");
    }
  });
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4176);
  const enabled = process.argv.includes("--yahoo");
  const skill = enabled
    ? await readFile(
        new URL(
          "./modules/maple-view/skills/maple-view/SKILL.md",
          import.meta.url,
        ),
        "utf8",
      )
    : "";
  let workspace;
  if (enabled && process.argv.includes("--save-portfolio")) {
    const path = join(
      process.env.MAPLE_VIEW_DATA_DIR || homedir(),
      ".maple-view-portfolio.json",
    );
    workspace = {
      save(data) {
        const temp = path + "." + process.pid + ".tmp";
        writeFileSync(temp, JSON.stringify(data), { mode: 0o600, flag: "wx" });
        renameSync(temp, path);
      },
    };
    let prior;
    try {
      prior = request.parse(JSON.parse(readFileSync(path, "utf8")));
    } catch (e) {
      if (e.code !== "ENOENT")
        throw Error(
          "Cannot read the saved portfolio. Check the local portfolio file.",
        );
    }
    if (prior) {
      try {
        workspace.report = (await resolveMarket(prior, null, yahoo)).market;
      } catch {
        throw Error(
          "The saved portfolio could not be refreshed. Check Yahoo availability before restarting.",
        );
      }
    }
  }
  createView(
    (messages, source, market) => ask(messages, source, skill, market),
    null,
    enabled ? yahoo : null,
    workspace,
  ).listen(port, "127.0.0.1", () =>
    console.log("Maple View http://127.0.0.1:" + port),
  );
}
