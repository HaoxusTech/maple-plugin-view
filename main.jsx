import React, { useEffect, useState, useRef, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  ComposerPrimitive as Composer,
} from "@assistant-ui/react";
import {
  Layers,
  Maximize2,
  Minimize2,
  ArrowUp,
  Code2,
  Lock,
  LockOpen,
  X,
  GripVertical,
  MessageSquare,
  ArrowUpRight,
  Sparkles,
  SlidersHorizontal,
  ChartSpline,
  ChartColumn,
  ChartPie,
  Workflow,
  MousePointer2,
  ChevronDown,
} from "lucide-react";
import "@fontsource-variable/inter";
import Report from "./Report.jsx";
import { elements } from "./scene";
import "./style.css";
const Market = lazy(() => import("./Market"));
const Plot = lazy(() => import("./Plot"));
const Space = lazy(() => import("./Space"));
const Flow = lazy(() => import("./Flow"));
const clamp = (n, max = 100) => Math.min(max, Math.max(0, n));
const icons = {
  line: ChartSpline,
  bar: ChartColumn,
  pie: ChartPie,
  flow: Workflow,
};
const choices = [
  "Compare the sample revenue by month in a bar chart",
  "Show a product launch flowchart",
  "Build a 3D solar system",
];
const convert = (m) => ({
  role: m.role === "assistant" ? "assistant" : "user",
  content: [
    {
      type: "text",
      text: typeof m.content === "string" ? m.content : JSON.stringify(m),
    },
  ],
});
function Chat({ state, post, live }) {
  const { messages, busy, error } = state;
  const [sending, setSending] = useState(false);
  async function send(text) {
    setSending(true);
    try {
      if (!(await post("/chat", { text }))) {
        const composer = runtime.thread.composer;
        if (!composer.getState().text) composer.setText(text);
      }
    } finally {
      setSending(false);
    }
  }
  const runtime = useExternalStoreRuntime({
    messages,
    convertMessage: convert,
    isRunning: busy,
    onNew: async (m) => send(m.content[0].text),
  });
  const list = useRef();
  useEffect(() => {
    list.current.scrollTop = list.current.scrollHeight;
  }, [messages, busy, error]);
  return (
    <aside>
      <div className="chathead">
        <MessageSquare size={17} /> Chat
      </div>
      <div ref={list} className="log" role="log">
        {!messages.length && (
          <>
            <div className="agent">
              <Sparkles size={16} />
              Maple
            </div>
            <p>
              Edit the sample revenue chart or tell me what you’d like to see.
            </p>
            <div className="options">
              {choices.map((c) => (
                <button
                  disabled={!live || busy || sending}
                  key={c}
                  onClick={() => send(c)}
                >
                  {c}
                  <ArrowUpRight size={15} />
                </button>
              ))}
            </div>
          </>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.role === "assistant" ? "answer" : "user"}>
            {m.role === "assistant" && (
              <div className="agent">
                <Sparkles size={16} />
                Maple
              </div>
            )}
            {m.name && <b>{m.name} </b>}
            {convert(m).content[0].text}
          </div>
        ))}
        {busy && <p className="working">Maple is thinking…</p>}
        {error && (
          <div role="alert">
            {error}{" "}
            <button
              onClick={() => post("/chat", { retry: true })}
              disabled={!live}
            >
              Retry
            </button>
          </div>
        )}
      </div>
      <AssistantRuntimeProvider runtime={runtime}>
        <Composer.Root className="compose">
          <Composer.Input
            aria-label="Message Maple"
            placeholder="Ask Maple anything…"
            disabled={!live || busy || sending}
            maxRows={6}
          />
          <footer>
            <span>Enter to send</span>
            <Composer.Send
              disabled={!live || busy || sending}
              aria-label="Send"
            >
              <ArrowUp size={19} />
            </Composer.Send>
          </footer>
        </Composer.Root>
      </AssistantRuntimeProvider>
    </aside>
  );
}
function Inspector({ scene, id, select, edit }) {
  const all = elements(scene),
    item = all.find((i) => i.id === id) || all[0];
  const parent = scene.panels.find((p) => p.items.includes(item));
  const locked = parent?.editable === false;
  const nums =
    parent && parent.type !== "flow"
      ? ["value"]
      : scene.objects.includes(item)
        ? item.shape === "path"
          ? ["x", "y", "z"]
          : ["x", "y", "z", "width", "height", "depth"]
        : ["x", "y"];
  const index = (k) => ["width", "height", "depth"].indexOf(k);
  const value = (k) => (index(k) < 0 ? item[k] : item.size[index(k)]);
  return (
    <form
      key={JSON.stringify(item)}
      className="inspect"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const delta = { label: data.get("label") };
        for (const k of nums) if (index(k) < 0) delta[k] = Number(data.get(k));
        if (item.size && nums.includes("depth"))
          delta.size = ["width", "height", "depth"].map((k) =>
            Number(data.get(k)),
          );
        edit(item.id, delta);
      }}
    >
      <div className="row">
        <b>Edit element</b>
        <button type="button" aria-label="Close" onClick={() => select(null)}>
          <X size={16} />
        </button>
      </div>
      <select
        aria-label="Element"
        value={item.id}
        onChange={(e) => select(e.target.value)}
      >
        {all.map((i) => (
          <option key={i.id} value={i.id}>
            {i.label}
          </option>
        ))}
      </select>
      <button
        className="flag"
        type="button"
        disabled={locked}
        onClick={() => edit(item.id, { editable: !item.editable })}
      >
        {locked || !item.editable ? <Lock size={14} /> : <LockOpen size={14} />}
        {locked
          ? "Unlock panel first"
          : item.editable
            ? "Editable · Lock"
            : "Locked · Unlock"}
      </button>
      <fieldset disabled={locked || !item.editable}>
        <label>
          Name
          <input required name="label" defaultValue={item.label} />
        </label>
        {nums.map((k) => (
          <label key={k}>
            {k}
            <input
              type="number"
              required
              step="any"
              name={k}
              defaultValue={value(k)}
            />
          </label>
        ))}
        <button className="apply">Apply</button>
      </fieldset>
    </form>
  );
}
function Panel({ p, edit, select, stage }) {
  const moved = useRef(false),
    ref = useRef(),
    Icon = icons[p.type];
  function drag(e) {
    if (!p.editable) return;
    const t = e.currentTarget,
      box = ref.current,
      root = stage.current;
    const a = e.clientX,
      b = e.clientY;
    let x = p.x,
      y = p.y;
    moved.current = false;
    t.setPointerCapture(e.pointerId);
    t.onpointermove = (ev) => {
      x = clamp(
        p.x + ((ev.clientX - a) * 100) / root.clientWidth,
        100 - p.width,
      );
      y = clamp(
        p.y + ((ev.clientY - b) * 100) / root.clientHeight,
        100 - p.height,
      );
      box.style.left = x + "%";
      box.style.top = y + "%";
    };
    t.onlostpointercapture = () => {
      t.onpointermove = null;
      t.onlostpointercapture = null;
      box.style.left = p.x + "%";
      box.style.top = p.y + "%";
      if (x !== p.x || y !== p.y) {
        moved.current = true;
        edit(p.id, { x, y });
      }
    };
  }
  const last = p.items.at(-1),
    first = p.items[0],
    pct = ((last.value - first.value) / Math.abs(first.value)) * 100;
  const fmt = (v) =>
    ["$", "€", "£"].includes(p.unit)
      ? p.unit + v.toLocaleString(undefined, { maximumSignificantDigits: 17 })
      : v.toLocaleString(undefined, { maximumSignificantDigits: 17 }) +
        " " +
        p.unit;
  return (
    <section
      ref={ref}
      style={{
        left: p.x + "%",
        top: p.y + "%",
        width: p.width + "%",
        height: p.height + "%",
      }}
    >
      <div className="panelhead">
        <button
          className="grip"
          aria-label="Move or edit panel"
          onPointerDown={drag}
          onClick={() => {
            if (!moved.current) select(p.id);
            moved.current = false;
          }}
        >
          {p.editable ? <GripVertical size={17} /> : <Lock size={15} />}
        </button>
        <button className="title" onClick={() => select(p.id)}>
          {p.label}
        </button>
        <div className="type">
          <Icon size={15} />
          {p.type}
          <ChevronDown size={13} />
          <select
            disabled={!p.editable || p.type === "flow"}
            value={p.type}
            aria-label="Chart type"
            onChange={(e) => edit(p.id, { type: e.target.value })}
          >
            {Object.keys(icons)
              .filter((k) => k !== "flow" || p.type === "flow")
              .map((k) => (
                <option key={k}>{k}</option>
              ))}
          </select>
        </div>
      </div>
      {p.type !== "flow" && p.type !== "pie" && (
        <div className="metric">
          <button onClick={() => select(last.id)}>{fmt(last.value)}</button>
          <small>{last.label}</small>
          {Number.isFinite(pct) && last !== first && (
            <em className={pct < 0 ? "down" : ""}>
              {pct > 0 ? "+" : ""}
              {pct.toFixed(1)}% since {first.label}
            </em>
          )}
        </div>
      )}
      <Suspense fallback={<p>Drawing…</p>}>
        {p.type === "flow" ? (
          <Flow {...{ p, edit, select }} />
        ) : (
          <Plot {...{ p, select }} />
        )}
      </Suspense>
      <div className="strip">
        {p.items.map((i) => (
          <button key={i.id} onClick={() => select(i.id)}>
            <span>
              {(!i.editable || !p.editable) && "🔒 "}
              {i.label}
            </span>
            {p.type !== "flow" && <b>{fmt(i.value)}</b>}
          </button>
        ))}
      </div>
    </section>
  );
}
function App() {
  const [state, set] = useState(null),
    [live, online] = useState(false),
    [expanded, expand] = useState(false),
    [id, select] = useState(null),
    [error, warn] = useState(""),
    stage = useRef(),
    dialog = useRef();
  useEffect(() => {
    const es = new EventSource("/events");
    es.onmessage = (e) => {
      set(JSON.parse(e.data));
      online(true);
    };
    es.onerror = () => online(false);
    return () => es.close();
  }, []);
  async function post(path, body) {
    warn("");
    try {
      const r = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) warn(await r.text());
      return r.ok;
    } catch {
      warn("Connection lost. Check the current view before retrying.");
      return false;
    }
  }
  if (!state) return <p>Connecting to Maple View…</p>;
  if ("report" in state) return <Report state={state} live={live} />;
  const { scene, rev } = state;
  function edit(key, delta) {
    if (!live) return warn("Reconnecting. Try again when live.");
    const copy = structuredClone(scene);
    Object.assign(
      elements(copy).find((i) => i.id === key),
      delta,
    );
    post("/scene", { scene: copy, rev });
  }
  return (
    <>
      <header>
        <div className="brand">
          <Layers size={23} />
          Maple View
        </div>
        <span className="slash">/</span>
        <strong>{state.market ? "Markets" : scene.title}</strong>
        <span className={live ? "live" : "offline"}>
          {live ? "Connected" : "Reconnecting"}
        </span>
        <button className="expand-view" onClick={() => expand(!expanded)}>
          {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          {expanded ? "Show chat" : "Expand view"}
        </button>
        <button
          title="View source"
          aria-label="View source"
          onClick={() => dialog.current.showModal()}
        >
          <Code2 size={19} />
        </button>
      </header>
      <main className={expanded ? "expanded" : ""}>
        {state.market ? (
          <div style={{ overflow: "auto" }}>
            <Suspense fallback={<p role="status">Loading chart…</p>}>
              <Market
                report={state.market}
                disabled={!live || state.busy}
                change={(view) => post("/market", { rev, view })}
              />
            </Suspense>
          </div>
        ) : (
          <div className="canvas" ref={stage}>
            <div className="toolbar">
              <span>
                <MousePointer2 size={15} /> Canvas
              </span>
              <button onClick={() => select(elements(scene)[0].id)}>
                <SlidersHorizontal size={14} /> Edit
              </button>
            </div>
            {!!scene.objects.length && (
              <Suspense fallback={null}>
                <Space
                  rev={rev}
                  objects={scene.objects}
                  edit={edit}
                  select={select}
                />
              </Suspense>
            )}
            {scene.panels.map((p) => (
              <Panel key={p.id + ":" + rev} {...{ p, stage, edit, select }} />
            ))}
            {id && elements(scene).some((i) => i.id === id) && (
              <Inspector {...{ id, scene, edit, select }} />
            )}
            <small className="hint">
              Select an element to edit · Drag to move
            </small>
          </div>
        )}
        <Chat {...{ state, post, live }} />
      </main>
      {error && (
        <button role="alert" className="toast" onClick={() => warn("")}>
          {error} ×
        </button>
      )}
      <dialog ref={dialog}>
        <div className="row">
          <b>View source · revision {rev}</b>
          <button onClick={() => dialog.current.close()}>
            <X />
          </button>
        </div>
        <pre>{JSON.stringify(state.market ?? scene, null, 2)}</pre>
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
