import { build } from "vite";
await build({
  configFile: false,
  publicDir: false,
  build: {
    outDir: "dist-pane",
    emptyOutDir: true,
    lib: { entry: "terrain.js", formats: ["iife"], name: "Terrain", fileName: () => "terrain.js" },
  },
});

// Only the isolated pane assets are deployed to the Slack host.
import { cp } from "node:fs/promises";
await cp("pane", "dist-pane", { recursive: true });
