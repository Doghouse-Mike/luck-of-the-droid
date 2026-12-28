// Render every example character with the online link modes and check the addresses respond.
//   npx tsx tools/check-links.ts <chargen vault>
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { Index } from "../src/compendium";
import type { Compendium } from "../src/compendium";
import { BUNDLE_GZ_B64 } from "../src/bundled-data";
import { Linker } from "../src/links";
import { isNpc } from "../src/model";
import { renderNpcSheet } from "../src/npc";
import { Rules } from "../src/rules";
import { renderSheet } from "../src/sheet";
import { readCharacter } from "../src/store";

const vault = process.argv[2];
const b = JSON.parse(gunzipSync(Buffer.from(BUNDLE_GZ_B64, "base64")).toString()) as { comp: Compendium; notes: Record<string, [string] | [string, string]> };
const rules = new Rules(new Index(b.comp));
const resolve = (t: string) => { const h = b.notes[t]; return h ? { path: h[0], url: h[1] } : null; };
const files = (d: string): string[] => readdirSync(d).flatMap((n) => statSync(join(d, n)).isDirectory() ? files(join(d, n)) : n.endsWith(".md") ? [join(d, n)] : []);
const urls = { fandom: new Set<string>(), mirror: new Set<string>() };
let leftovers = 0;
for (const f of files(join(vault, "Characters"))) {
  const c = readCharacter(readFileSync(f, "utf8")); if (!c) continue;
  for (const mode of ["fandom", "mirror", "none"] as const) {
    const opt = { links: true, talentText: true, linker: new Linker(mode, resolve) };
    const s = isNpc(c) ? renderNpcSheet(c, rules, opt) : renderSheet(c, rules, opt);
    const wl = s.match(/(?<!!)\[\[[^\]]+\]\]/g) ?? [];
    if (wl.length) { leftovers += wl.length; console.log(`${mode} ${f}: wikilinks left: ${wl.slice(0, 3).join(" ")}`); }
    if (mode === "none" && /\]\(http/.test(s.replace(/!\[[^\]]*\]\([^)]*\)/g, ""))) console.log(`none ${f}: has a web link`);
    if (mode !== "none") for (const m of s.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)) if (!/raw\.githubusercontent|wikia\.nocookie/.test(m[1])) urls[mode].add(m[1]);
  }
}
console.log(`unique: fandom ${urls.fandom.size}, mirror ${urls.mirror.size}; leftover wikilinks ${leftovers}`);
async function check(list: string[], label: string) {
  const bad: string[] = [];
  for (let i = 0; i < list.length; i += 8) {
    await Promise.all(list.slice(i, i + 8).map(async (u) => {
      const page = u.split("#")[0];
      try { const r = await fetch(page, { method: "GET", redirect: "follow", headers: { "user-agent": "link-check" } }); if (r.status >= 400) bad.push(`${r.status} ${u}`); }
      catch (e) { bad.push(`ERR ${u} ${(e as Error).message}`); }
    }));
  }
  console.log(`${label}: ${list.length} checked, ${bad.length} bad`); for (const x of bad.slice(0, 30)) console.log("  " + x);
}
const pages = (s: Set<string>) => [...new Set([...s].map((u) => u.split("#")[0]))];
await check(pages(urls.mirror), "mirror (all)");
// Fandom refuses scripted page requests, so ask its API whether each title exists.
const titles = pages(urls.fandom).map((u) => decodeURIComponent(u.replace(/^.*\/wiki\//, "")).replace(/_/g, " "));
const missing: string[] = [];
for (let i = 0; i < titles.length; i += 50) {
  const q = titles.slice(i, i + 50).map(encodeURIComponent).join("|");
  const r = await (await fetch(`https://star-wars-rpg-ffg.fandom.com/api.php?action=query&redirects=1&format=json&titles=${q}`, { headers: { "user-agent": "link-check" } })).json() as { query: { pages: Record<string, { title: string; missing?: string }> } };
  for (const p of Object.values(r.query.pages)) if (p.missing !== undefined) missing.push(p.title);
}
console.log(`fandom (API): ${titles.length} checked, ${missing.length} missing`); for (const x of missing) console.log("  " + x);
