import { mkdirSync, copyFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const dist = resolve(root, "dist");
const assets = resolve(dist, "assets");
mkdirSync(assets, { recursive: true });

const result = await Bun.build({
  entrypoints: [resolve(root, "web/main.tsx")],
  outdir: assets,
  target: "browser",
  minify: false,
  sourcemap: "none",
  naming: "client.[ext]",
  define: {
    "process.env.NODE_ENV": '"production"',
  },
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

copyFileSync(resolve(root, "web/index.html"), resolve(dist, "index.html"));
console.log("Built frontend → dist/", result.outputs.map((o) => o.path.split("/").pop()).join(", "));
