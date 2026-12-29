// node cdp.mjs '<js expression>'  — evaluate in the emulator's Obsidian (main page), awaiting promises.
const port = process.env.CDP_PORT ?? 9333;
const pages = await (await fetch(`http://localhost:${port}/json`)).json();
const want = process.env.CDP_MATCH;
// Prefer app windows; a popped-out window (e.g. Settings in 1.16) is about:blank and only picked by an exact title match.
const match = (p) => p.type === "page" && !p.url.startsWith("devtools") && (!want || p.title.includes(want));
const page = pages.find((p) => match(p) && !p.url.startsWith("about:blank")) ?? pages.find(match);
if (!page) { console.error("no Obsidian page"); process.exit(2); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
import { readFileSync } from "node:fs";
const arg = process.argv[2];
const expr = arg.startsWith("@") ? (process.argv[3] ?? "") + "\n" + readFileSync(arg.slice(1), "utf8") : arg;
ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: `(async () => { ${expr.includes("return") ? expr : `return (${expr})`} })()`, awaitPromise: true, returnByValue: true, timeout: 600000 } }));
ws.addEventListener("message", (m) => {
  const d = JSON.parse(m.data);
  if (d.id !== 1) return;
  const r = d.result;
  if (r.exceptionDetails) console.log("EXCEPTION", r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  else console.log(typeof r.result.value === "string" ? r.result.value : JSON.stringify(r.result.value, null, 1));
  ws.close(); process.exit(0);
});
