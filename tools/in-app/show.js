// Put Obsidian in a state worth a screenshot. SHOW = "talents" | "skills" | "gear" | "sheet" | "npc" | "dice".
const P = app.plugins.plugins["luck-of-the-droid"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
document.querySelectorAll(".modal-close-button").forEach((b) => b.click());
app.setting.close();
app.workspace.getLeavesOfType("swrpg-character").slice(1).forEach((l) => l.detach());
await sleep(300);
const find = (n) => app.vault.getMarkdownFiles().find((f) => f.basename.startsWith(n));
const tab = async (n) => { [...app.workspace.activeLeaf.view.contentEl.querySelectorAll(".swrpg-tabs > *")].find((e) => e.textContent === n)?.click(); await sleep(400); };
const read = async (f, scroll = 0) => { const leaf = app.workspace.getLeaf(false); await leaf.openFile(f, { state: { mode: "preview" } }); await sleep(1200); const s = leaf.view.containerEl.querySelector(".markdown-preview-view"); if (s) s.scrollTop = scroll; await sleep(300); };
if (SHOW === "talents" || SHOW === "skills" || SHOW === "gear") {
  await P.openView(find("Ed (Z-X3ED)")); await sleep(800);
  await tab({ talents: "Talents", skills: "Characteristics & skills", gear: "Gear" }[SHOW]);
  app.workspace.activeLeaf.view.contentEl.scrollTop = SHOW === "talents" ? 380 : SHOW === "skills" ? 300 : 0; await sleep(300);
}
if (SHOW === "sheet") await read(find("Ed (Z-X3ED)"), 0);
if (SHOW === "sheet2") await read(find("Ed (Z-X3ED)"), 1400);
if (SHOW === "npc") await read(app.vault.getMarkdownFiles().find((f) => f.basename === "Darth Vader"), 250);
if (SHOW === "dice") {
  let f = app.vault.getFileByPath("zz dice icons.md");
  if (!f) f = await app.vault.create("zz dice icons.md", "## Dice\n\n" + ["Boost (Blue)|boost", "Setback (Black)|setback", "Ability (Green)|ability", "Difficulty (Purple)|difficulty", "Proficiency (Yellow)|proficiency", "Challenge (Red)|challenge", "Force (White)|Force die"].map((x) => `- [[Narrative Dice#${x}]]`).join("\n") + "\n\n## Results\n\n" + ["Success", "Advantage", "Triumph", "Failure", "Threat", "Despair", "Light Point|light side point", "Dark Point|dark side point"].map((x) => `- [[Narrative Dice#${x}${x.includes("|") ? "" : "|" + x.toLowerCase()}]]`).join("\n") + "\n");
  await read(f, 0);
}
return "shown " + SHOW;
