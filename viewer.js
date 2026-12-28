import { yahoo } from "./yahoo.js";
import { z } from "zod";
import { createView } from "./server.js";
import { pathToFileURL } from "node:url";

const label = z.string().trim().min(1).max(160);
const report = z
  .strictObject({
    title: label,
    source: label,
    unit: label.max(30),
    type: z.enum(["bar", "line", "pie"]),
    rows: z
      .array(z.tuple([label, z.number().min(-1e14).max(1e14)]))
      .min(1)
      .max(200),
  })
  .refine(
    ({ rows, type }) =>
      new Set(rows.map(([name]) => name)).size === rows.length &&
      (type !== "pie" ||
        (rows.every(([, n]) => n >= 0) && rows.some(([, n]) => n > 0))),
  );

// One trusted local source per process. Keep only the last accepted snapshot.
export function reportView(input, lookup) {
  return createView(null, (publish) => {
    let generation = 0,
      timer;
    async function accept(raw) {
      const turn = ++generation;
      clearTimeout(timer);
      try {
        const data = JSON.parse(raw);
        if (!lookup || data?.source !== "yahoo")
          return publish(report.parse(data));
        timer = setTimeout(() => accept(raw), 300000);
        timer.unref();
        const next = await lookup(data);
        if (turn !== generation) return;
        publish(next);
      } catch {
        if (turn === generation) publish(null);
      }
    }
    let line = "",
      overflow = false;
    input.setEncoding("utf8");
    input.on("data", (chunk) => {
      const parts = chunk.split("\n");
      for (const [i, part] of parts.entries()) {
        if (line.length + part.length > 65536) overflow = true;
        if (!overflow) line += part;
        if (i === parts.length - 1) break;
        accept(overflow ? "" : line);
        line = "";
        overflow = false;
      }
    });
    input.once("end", () => {
      clearTimeout(timer);
      generation++;
      publish(null, true);
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4177);
  reportView(
    process.stdin,
    process.argv.includes("--yahoo") ? yahoo : null,
  ).listen(port, "127.0.0.1", () =>
    console.log("Maple View http://127.0.0.1:" + port),
  );
}
