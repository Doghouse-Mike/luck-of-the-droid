// node shot.mjs out.png  — screenshot the CDP page (CDP_PORT / CDP_MATCH as cdp.mjs)
import { writeFileSync } from "node:fs";
const port = process.env.CDP_PORT ?? 9333, want = process.env.CDP_MATCH;
const pages = await (await fetch(`http://localhost:${port}/json`)).json();
// Prefer app windows; a popped-out window (e.g. Settings in 1.16) is about:blank and only picked by an exact title match.
const match = (p) => p.type === "page" && !p.url.startsWith("devtools") && (!want || p.title.includes(want));
const page = pages.find((p) => match(p) && !p.url.startsWith("about:blank")) ?? pages.find(match);
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
ws.send(JSON.stringify({ id: 1, method: "Page.captureScreenshot", params: { format: "png" } }));
ws.addEventListener("message", (m) => { const d = JSON.parse(m.data); if (d.id !== 1) return; writeFileSync(process.argv[2], Buffer.from(d.result.data, "base64")); ws.close(); process.exit(0); });
