// Layout pass for one theme/mode: sets THEME ("" = default) and MODE ("dark"|"light"), opens a few views,
// measures overflow and text contrast, and leaves VIEW-specific state for screenshots via window.__lotdShow(n).
const P = app.plugins.plugins["luck-of-the-droid"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await app.customCss.readThemes?.(); await sleep(300);
if (THEME && !app.customCss.themes?.[THEME]) return { error: `theme ${THEME} not installed`, have: Object.keys(app.customCss.themes ?? {}) };
app.customCss.setTheme(THEME); app.changeTheme(MODE === "dark" ? "obsidian" : "moonstone"); await sleep(1500);
const R = { applied: app.customCss.theme || "default", theme: THEME || "default", mode: MODE, width: document.body.clientWidth, overflow: [], lowContrast: [] };

function rgba(s) {
  const m = s.replace(/^color\(srgb/, "").match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0];
  const k = s.startsWith("color(srgb") ? 255 : 1; // color-mix() results come back as color(srgb r g b / a), 0–1
  return { r: m[0] * k, g: m[1] * k, b: m[2] * k, a: m.length > 3 ? m[3] : 1 };
}
function bgOf(el) {
  const layers = [];
  for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c.a > 0) { layers.push(c); if (c.a >= 1) break; } }
  let out = { r: 255, g: 255, b: 255 };
  for (const c of layers.reverse()) out = { r: c.r * c.a + out.r * (1 - c.a), g: c.g * c.a + out.g * (1 - c.a), b: c.b * c.a + out.b * (1 - c.a) };
  return out;
}
const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
function contrast(el) {
  const cs = getComputedStyle(el); const fg = rgba(cs.color); const bg = bgOf(el);
  const f = { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a) };
  const [l1, l2] = [lum(f), lum(bg)].sort((a, b) => b - a);
  return (l1 + 0.05) / (l2 + 0.05);
}
const view = () => app.workspace.activeLeaf.view;
const root = () => view().contentEl;
const tab = async (n) => { [...root().querySelectorAll(".swrpg-tabs > *")].find((e) => e.textContent === n)?.click(); await sleep(300); };
function measure(where) {
  const c = root();
  const cut = [...c.querySelectorAll("button, input, select")].filter((b) => { const cell = b.closest("td, th"); if (!cell || !b.getBoundingClientRect().width) return false; const r = b.getBoundingClientRect(), k = cell.getBoundingClientRect(); return r.right > k.right + 0.5 || r.left < k.left - 0.5; });
  if (cut.length) R.overflow.push({ where, clippedControls: cut.length });
  if (c.scrollWidth > c.clientWidth + 1) R.overflow.push({ where, over: c.scrollWidth - c.clientWidth });
}
function checkContrast(where, selectors, min = 3) {
  for (const sel of selectors) for (const el of [...root().querySelectorAll(sel)].slice(0, 3)) {
    if (!el.textContent.trim() || el.closest(".is-locked")) continue; // locked boxes are dimmed on purpose
    const k = contrast(el);
    if (k < min) R.lowContrast.push({ where, sel, text: el.textContent.trim().slice(0, 30), ratio: Math.round(k * 100) / 100 });
  }
}
const ed = app.vault.getMarkdownFiles().find((f) => f.basename.startsWith("Ed (Z-X3ED)"));
await P.openView(ed); await sleep(800);
for (const t of ["Basics", "Characteristics & skills", "Talents", "Force & other XP", "Gear", "Story", "XP"]) {
  await tab(t); measure(`Ed / ${t}`);
  checkContrast(`Ed / ${t}`, [".swrpg-tabs > *", ".swrpg-stat .swrpg-stat-value, .swrpg-stat > *", ".swrpg-talent.is-owned .swrpg-talent-name", ".swrpg-talent:not(.is-owned):not(.is-locked) .swrpg-talent-name", ".swrpg-talent-top", "button", ".swrpg-muted", "table.swrpg-skills td", ".swrpg-badge"]);
}
const vader = app.vault.getMarkdownFiles().find((f) => f.basename === "Darth Vader");
if (vader) { await P.openView(vader); await sleep(800); for (const t of [...root().querySelectorAll(".swrpg-tabs > *")].map((e) => e.textContent)) { await tab(t); measure(`Vader / ${t}`); } }
return R;
