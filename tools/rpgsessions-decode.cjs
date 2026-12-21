// Reads an RPG Sessions page on stdin, runs its inline SSR payload in a vm context, prints the character JSON.
const vm = require("node:vm");
let html = "";
process.stdin.on("data", (d) => (html += d)).on("end", () => {
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).filter((s) => !s.startsWith("import("));
  const ctx = { document: { currentScript: { remove() {} } }, console };
  ctx.self = ctx; ctx.window = ctx;
  vm.createContext(ctx);
  for (const s of scripts) { try { vm.runInContext(s, ctx, { timeout: 2000 }); } catch (e) { /* hydration hooks may fail; data is already built */ } }
  const R = ctx.$R?.tsr ?? ctx.$R;
  // Find the character: an object with skills + characteristics-ish fields.
  const seen = new Set(); let best = null;
  const walk = (o, depth) => {
    if (!o || typeof o !== "object" || seen.has(o) || depth > 40) return;
    seen.add(o);
    if (Array.isArray(o.skills) && o.skills.length > 20 && (o.name || o.id)) { if (!best || JSON.stringify(o).length > JSON.stringify(best).length) best = o; }
    for (const k of Object.keys(o)) walk(o[k], depth + 1);
  };
  walk(ctx.$_TSR ?? ctx, 0); if (!best) walk(ctx.$R, 0);
  const cache = new WeakSet();
  process.stdout.write(JSON.stringify(best, (k, v) => { if (v && typeof v === "object") { if (cache.has(v)) return undefined; cache.add(v); } return v; }, 1));
});
