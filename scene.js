import { z } from "zod";
const label = z.string().trim().min(1).max(160),
  num = z.number().min(-1e14).max(1e14);
const base = {
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
  label,
  editable: z.boolean(),
};
const pos = { x: z.number().min(0).max(100), y: z.number().min(0).max(100) };
const item = z.strictObject({
  ...base,
  ...pos,
  value: num,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  shape: z.enum(["box", "sphere", "cylinder", "cone", "torus", "path"]),
  z: num,
  size: z.tuple([num, num, num]),
  points: z.array(z.tuple([num, num, num])).max(500),
});
const panel = z.strictObject({
  ...base,
  ...pos,
  type: z.enum(["line", "bar", "pie", "flow"]),
  unit: z.string().max(20),
  width: z.number().min(20).max(100),
  height: z.number().min(20).max(100),
  items: z.array(item).min(1).max(200),
  links: z.array(z.tuple([z.string(), z.string()])).max(400),
});
export const scene = z
  .strictObject({
    title: label,
    panels: z.array(panel).max(10),
    objects: z.array(item).max(100),
  })
  .superRefine((s, c) => {
    const ids = new Set();
    const fail = (message) => c.addIssue({ code: "custom", message });
    if (!s.panels.length && !s.objects.length)
      fail("Keep at least one visual.");
    for (const i of elements(s)) {
      if (ids.has(i.id)) fail("Duplicate item ID.");
      ids.add(i.id);
    }
    for (const o of s.objects) {
      if (o.shape === "path" ? o.points.length < 2 : o.size.some((n) => n <= 0))
        fail("Provide path points or positive dimensions.");
    }
    for (const p of s.panels) {
      if (p.links.flat().some((id) => !p.items.some((i) => i.id === id)))
        fail("Unknown link endpoint.");
      if (p.type === "pie" && p.items.some((i) => i.value < 0))
        fail("Pie values must be positive or zero.");
      if (p.type === "pie" && !p.items.some((i) => i.value > 0))
        fail("A pie needs at least one positive value.");
      if (p.x + p.width > 100.01 || p.y + p.height > 100.01)
        fail("Panel extends beyond the canvas.");
    }
  });
export function elements(s) {
  return [...s.panels, ...s.objects, ...s.panels.flatMap((p) => p.items)];
}
export function checkUpdate(before, after, agent) {
  const parsed = scene.parse(after);
  for (const old of elements(before).filter((i) => !i.editable)) {
    const next = elements(parsed).find((i) => i.id === old.id);
    if (
      !next ||
      (before.objects.includes(old) && !parsed.objects.includes(next)) ||
      JSON.stringify(next) !==
        JSON.stringify(agent ? old : { ...old, editable: next.editable })
    )
      throw Error(
        "Unlock “" + old.label + "” before changing or replacing it.",
      );
    const parent = before.panels.find((p) => p.items.includes(old));
    if (parent) {
      const updated = parsed.panels.find((p) => p.id === parent.id);
      if (
        !updated?.items.includes(next) ||
        updated.unit !== parent.unit ||
        (parent.type === "flow") !== (updated.type === "flow")
      )
        throw Error(
          "A locked item must keep its panel, units and kind. Unlock it first.",
        );
    }
  }
  return parsed;
}
export const initial = scene.parse({
  title: "Revenue overview",
  objects: [],
  panels: [
    {
      id: "sales",
      type: "line",
      label: "Monthly revenue",
      unit: "$",
      editable: true,
      x: 8,
      y: 12,
      width: 84,
      height: 76,
      links: [],
      items: [
        18200, 24100, 21500, 32600, 28900, 36400, 42100, 38700, 49600, 46200,
        55800, 62400,
      ].map((value, i) => ({
        id: "m" + i,
        label: "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[i],
        value,
        editable: true,
        color: "#4966ee",
        x: 50,
        y: 50,
        z: 0,
        shape: "box",
        size: [1, 1, 1],
        points: [],
      })),
    },
  ],
});
