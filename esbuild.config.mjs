import esbuild from "esbuild";
import { readdirSync } from "node:fs";

const mode = process.argv[2];

if (mode === "test") {
  const entries = readdirSync("tests").filter((f) => f.endsWith(".test.ts")).map((f) => `tests/${f}`);
  await esbuild.build({
    entryPoints: entries,
    bundle: true,
    platform: "node",
    format: "esm",
    outdir: "build-tests",
    outExtension: { ".js": ".mjs" },
    external: ["obsidian", "yaml"],
    logLevel: "warning",
  });
} else {
  const prod = mode === "production";
  const ctx = await esbuild.context({
    entryPoints: ["src/main.ts"],
    bundle: true,
    external: ["obsidian", "electron", "@codemirror/*", "@lezer/*"],
    format: "cjs",
    target: "es2022",
    logLevel: "info",
    sourcemap: prod ? false : "inline",
    treeShaking: true,
    outfile: "main.js",
  });
  if (prod) { await ctx.rebuild(); await ctx.dispose(); } else { await ctx.watch(); }
}
