// In-app test suite for Luck of the Droid. Runs inside Obsidian (desktop or mobile) via cdp.mjs:
//   node cdp.mjs @suite.js 'const EXPECT = { fromVault: false, linkMode: "fandom" };'
// Returns a JSON report: checks (name/ok/info), console errors, horizontal overflow per tab.
const P = app.plugins.plugins["luck-of-the-droid"];
const R = { platform: app.isMobile ? "mobile" : "desktop", width: document.body.clientWidth, theme: app.customCss?.theme || "default", dark: document.body.hasClass("theme-dark"), checks: [], errors: [], overflow: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (name, cond, info) => R.checks.push({ name, ok: !!cond, ...(info !== undefined ? { info } : {}) });
if (!window.__lotdHooked) {
  window.__lotdHooked = true; window.__errs = [];
  const oe = console.error.bind(console);
  console.error = (...a) => { window.__errs.push(a.map((x) => (x?.stack ?? String(x))).join(" ").slice(0, 400)); oe(...a); };
  window.addEventListener("error", (e) => window.__errs.push("onerror: " + e.message));
  window.addEventListener("unhandledrejection", (e) => window.__errs.push("rejection: " + (e.reason?.stack ?? e.reason)));
}
window.__errs.length = 0;
const view = () => app.workspace.activeLeaf?.view;
const root = () => view().contentEl;
const tabs = () => [...root().querySelectorAll(".swrpg-tabs > *")];
const clickTab = async (name) => { tabs().find((e) => e.textContent === name)?.click(); await sleep(250); };
const measure = (where) => {
  const c = root(); const right = c.getBoundingClientRect().right;
  // Controls hidden by a clipping cell (overflow: hidden) don't show up as overflow: check each one fits its cell.
  const cut = [...c.querySelectorAll("button, input, select")].filter((b) => { const cell = b.closest("td, th"); if (!cell || !b.getBoundingClientRect().width) return false; const r = b.getBoundingClientRect(), k = cell.getBoundingClientRect(); return r.right > k.right + 0.5 || r.left < k.left - 0.5; });
  if (cut.length) R.overflow.push({ where, clippedControls: cut.length });
  if (c.scrollWidth > c.clientWidth + 1) R.overflow.push({ where, over: c.scrollWidth - c.clientWidth, culprits: [...new Set([...c.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > right + 1 && e.getBoundingClientRect().width > 0).map((e) => (typeof e.className === "string" && e.className) || e.tagName))].slice(0, 4) });
};
const xpAvail = () => view().rules.xpBreakdown(view().c).available;
const closeModals = () => document.querySelectorAll(".modal-close-button").forEach((b) => b.click());

// ---- 1. data and settings
await P.ensureCompendium(true);
const comp = P.fullCompendium;
ok("rules source", P.fromVault === EXPECT.fromVault, { fromVault: P.fromVault, specs: comp.specs.length, talents: comp.talents.length });
ok("link mode", P.linkMode() === EXPECT.linkMode, P.linkMode());
ok("force power trees available", comp.forcePowers.filter((p) => p.tree).length >= 20, comp.forcePowers.filter((p) => p.tree).length);
app.setting.open(); app.setting.openTabById("luck-of-the-droid"); await sleep(app.isMobile ? 1500 : 500);
const st = app.setting.activeTab?.containerEl;
ok("settings tab renders", st && /Link names to/.test(st.textContent) && /Dice icons/.test(st.textContent));
if (st && st.scrollWidth > st.clientWidth + 1) R.overflow.push({ where: "settings", over: st.scrollWidth - st.clientWidth });
app.setting.close(); await sleep(app.isMobile ? 800 : 100);

// ---- 2. every character, every tab
const files = app.vault.getMarkdownFiles().filter((f) => f.path.startsWith("Characters/") && !/zz Suite/.test(f.path)).sort((a, b) => a.path.localeCompare(b.path));
let opened = 0;
for (const f of files) {
  await P.openView(f); await sleep(500);
  const v = view();
  if (v?.getViewType() !== "swrpg-character" || !v.c) { ok(`opens ${f.basename}`, false); continue; }
  opened++;
  for (const t of tabs().map((e) => e.textContent)) { await clickTab(t); measure(`${f.basename} / ${t}`); }
}
ok("every character opens in the builder", opened === files.length, `${opened}/${files.length}`);

// ---- 3. interactions on a scratch copy of Nira
const src = app.vault.getFileByPath("Characters/Nira Keth.md");
for (const p of ["Characters/zz Suite Test.md", "Characters/zz Suite Test rev b.md", "Characters/zz Suite NPC.md", "zz Suite dice.md"]) { const x = app.vault.getFileByPath(p); if (x) await app.vault.delete(x); }
const scratch = await app.vault.create("Characters/zz Suite Test.md", await app.vault.read(src));
await P.openView(scratch); await sleep(600);
let v = view();
// skills: + then − on the first enabled skill
await clickTab("Characteristics & skills");
let before = xpAvail();
// Each skill row has a Free stepper then a Bought one; buy through the second.
const plus = [...root().querySelectorAll(".swrpg-skills tr")].map((tr) => tr.querySelectorAll(".swrpg-stepper")[1]?.querySelectorAll("button")[1]).find((b) => b && !b.disabled);
plus?.click(); await sleep(300);
const spent = before - xpAvail();
ok("raising a skill costs 5–30 XP", spent >= 5 && spent <= 30, spent);
const rowOf = plus?.closest("tr")?.rowIndex;
root().querySelector("table.swrpg-skills").rows[rowOf]?.querySelectorAll(".swrpg-stepper")[1]?.querySelectorAll("button")[0]?.click(); await sleep(300);
ok("lowering it refunds the XP", xpAvail() === before, { before, now: xpAvail() });
// talents: buy a reachable talent, then refund it
await clickTab("Talents");
before = xpAvail();
const allBoxes = () => [...root().querySelectorAll(".swrpg-talent")];
const box = allBoxes().find((b) => !b.matches(".is-owned, .is-locked"));
const boxIx = allBoxes().indexOf(box);
const label = box?.querySelector(".swrpg-talent-name")?.textContent;
box?.click(); await sleep(300);
const tcost = before - xpAvail();
ok("buying a talent costs 5×row", [5, 10, 15, 20, 25].includes(tcost), { label, tcost });
allBoxes()[boxIx]?.click(); await sleep(300);
ok("refunding gives the XP back", xpAvail() === before, { before, now: xpAvail() });
// locked talent refuses
const locked = root().querySelector(".swrpg-talent.is-locked");
if (locked) { const n = view().c.specs.reduce((a, e) => a + e.talents.length, 0); locked.click(); await sleep(200); ok("locked talent can't be bought", view().c.specs.reduce((a, e) => a + e.talents.length, 0) === n); }
// gear: add an item through the model, check encumbrance and save
await clickTab("Gear");
v = view();
const encBefore = v.rules.derived(v.c).encumbrance;
v.c.inventory.push({ kind: "gear", name: "Comlink (Handheld)", qty: 1, equipped: true, attachments: [], notes: "" });
v.changed(); await sleep(1500);
ok("gear adds encumbrance", v.rules.derived(v.c).encumbrance >= encBefore, { encBefore, now: v.rules.derived(v.c).encumbrance });
const saved = await app.vault.read(scratch);
ok("changes save to the note", /Comlink/.test(saved));
ok("sheet links follow the link mode", EXPECT.linkMode === "vault" ? /\[\[/.test(saved.split("```swrpg-end")[0]) : /\]\(https:\/\//.test(saved));
// hand edit -> conflict prompt -> keep a copy
await app.vault.process(scratch, (t) => t.replace("## Weapons", "## Weapons\n\nHAND EDIT"));
await sleep(400);
v = view(); v.c.credits += 1; v.changed(); await sleep(1500);
const modal = document.querySelector(".modal-title");
ok("hand-edited sheet asks before overwriting", modal && /edited by hand/.test(modal.textContent), modal?.textContent);
[...document.querySelectorAll(".modal button")].find((b) => /Keep a copy/.test(b.textContent))?.click(); await sleep(1200);
ok("keeps a rev b copy", !!app.vault.getFileByPath("Characters/zz Suite Test rev b.md"));
// exports into the vault
P.opts.exportToVault = true;
await P.exportOggDude(scratch); await P.exportFile(scratch); await sleep(500);
ok("OggDude XML export", !!app.vault.getFileByPath(`${P.opts.exportFolder}/Nira Keth.xml`));
ok("JSON export", !!app.vault.getFileByPath(`${P.opts.exportFolder}/Nira Keth.swrpg.json`));
// new NPC from the model API
const npcFile = await P.createCharacterFile(Object.assign(JSON.parse(JSON.stringify(view().c)), { name: "zz Suite NPC" }));
ok("creates a character file", !!npcFile);
// dice icons in reading view
const diceNote = await app.vault.create("zz Suite dice.md", "Add [[Narrative Dice#Boost (Blue)|boost]], [[Narrative Dice#Triumph|triumph]] and [setback](https://star-wars-rpg-ffg.fandom.com/wiki/Narrative_Dice#Setback_%28Black%29), [threat](https://doghouse-mike.github.io/swrpg-wiki/rules--and--reference/narrative-dice#threat).\n");
const leaf = app.workspace.getLeaf("tab");
await leaf.openFile(diceNote, { state: { mode: "preview" } }); await sleep(1200);
const iconLinks = [...leaf.view.containerEl.querySelectorAll(".markdown-preview-view a")].filter((a) => /Narrative[ _-]Dice/i.test(a.getAttribute("data-href") || a.getAttribute("href") || ""));
const withIcon = iconLinks.filter((a) => getComputedStyle(a, "::before").backgroundImage !== "none" || getComputedStyle(a, "::before").maskImage !== "none" || getComputedStyle(a, "::before").webkitMaskImage !== "none");
ok("dice icons on Narrative Dice links", iconLinks.length === 4 && withIcon.length === 4, { links: iconLinks.length, withIcon: withIcon.length });
leaf.detach();
await app.vault.delete(diceNote);
// clean up
for (const p of ["Characters/zz Suite Test.md", "Characters/zz Suite Test rev b.md", "Characters/zz Suite NPC.md", `${P.opts.exportFolder}/Nira Keth.xml`, `${P.opts.exportFolder}/Nira Keth.swrpg.json`]) { const x = app.vault.getFileByPath(p); if (x) await app.vault.delete(x); }
P.opts.exportToVault = false;
closeModals();
app.setting.close();
app.workspace.getLeavesOfType("swrpg-character").forEach((l) => l.detach());
R.errors = [...window.__errs];
return R;
