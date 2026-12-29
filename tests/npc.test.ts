import { vaultTest as test } from "./vaultfiles";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { parse } from "yaml";
import { buildCompendium, CHARS, Index } from "../src/compendium";
import { newCharacter, newNpc } from "../src/model";
import { Rules } from "../src/rules";
import { itemStats } from "../src/items";
import { npcFromAdversary, npcFromCharacter, renderNpcSheet, npcFrontmatter } from "../src/npc";
import { SwaAdversary, npcFromSwa, npcToSwa } from "../src/swa";
import { readCharacter, writeCharacter } from "../src/store";
import { readVault, VAULT } from "./vaultfiles";

const ix = new Index(buildCompendium(readVault()));
const rules = new Rules(ix);
const opt = { links: true, talentText: true };

function adversary(name: string) {
  const path = `Adversaries & Creatures/${name}.md`;
  const text = readFileSync(`${VAULT}/${path}`, "utf8");
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text)!;
  return npcFromAdversary({ name, path, fm: parse(m[1]) as Record<string, unknown>, body: text.slice(m[0].length) }, ix);
}

test("NPC copied from a vault nemesis keeps its stat block", () => {
  const c = adversary("Assassin Droid");
  const n = c.npc!;
  assert.equal(n.type, "Nemesis");
  assert.equal(rules.char(c, "brawn"), 4);
  const d = rules.derived(c);
  assert.deepEqual([d.soak, d.wounds, d.strain, d.defMelee, d.defRanged], [7, 19, 10, 0, 1]);
  assert.equal(rules.skillRank(c, "Ranged - Heavy (Ag)"), 5);
  assert.equal(rules.skillRank(c, "Piloting - Space (Ag)"), 3);
  const adv = n.talents.find((t) => t.name === "Adversary talent");
  assert.equal(adv?.ranks, 2);
  assert.match(adv?.text ?? "", /upgrade difficulty/);
  assert.match(n.abilities[0].text, /breathe/);
  const missile = c.inventory.find((i) => /missile tube/i.test(i.name))!;
  assert.equal(missile.kind, "weapon");
  assert.equal(itemStats(missile, ix).damage, 20);
  const sheet = renderNpcSheet(c, rules, opt);
  assert.match(sheet, /\| \[\[Ranged - Heavy \(Ag\)\\\|Ranged \(Heavy\)\]\] \(Ag\) \| 5 \|/);
  assert.match(sheet, /Missile Tube.* \| 20 \| \d \| Extreme \|/i);
  assert.match(sheet, /^- \*\*\[\[Adversary talent\|Adversary\]\] 2\*\* — Upgrade difficulty/m);
  assert.doesNotMatch(sheet, /\\$/m);
});

test("minion group skills follow the group size", () => {
  const c = adversary("AC1-series Surveillance Droid");
  assert.equal(c.npc!.type, "Minion");
  assert.ok("Perception (Cun)" in c.npc!.skills);
  c.npc!.groupSize = 4;
  assert.equal(rules.skillRank(c, "Perception (Cun)"), 3);
  assert.equal(rules.derived(c).strain, 0);
  const sheet = renderNpcSheet(c, rules, opt);
  assert.match(sheet, /### Skills \(group of 4\)/);
  assert.match(sheet, /\| \[\[Perception \(Cun\)\\\|Perception\]\] \(Cun\) \| 3 \|/);
});

test("NPC note round-trips and writes Bestiary-style frontmatter", () => {
  const c = newNpc("Gamorrean Bouncer", "Rival");
  c.species = "Gamorrean";
  c.npc!.chars = { brawn: 3, agility: 2, intellect: 1, cunning: 2, willpower: 2, presence: 1 };
  c.npc!.skills = { "Brawl (Br)": 2, "Melee (Br)": 2 };
  c.npc!.talents = [{ name: "Adversary talent", ranks: 1 }];
  c.inventory.push({ kind: "weapon", name: "Vibro-ax", qty: 1, equipped: true, attachments: [], notes: "" });
  const note = writeCharacter(c, renderNpcSheet(c, rules, opt), "", npcFrontmatter(c, rules));
  assert.match(note, /^---\nswrpg-character: true\nswrpg-npc: true\nadversary_type: "Rival"/);
  assert.match(note, /\nbrawn: 3\n/);
  assert.match(note, /  - "Brawl 2"/);
  assert.match(note, /  - swrpg\/npc/);
  const back = readCharacter(note)!;
  assert.deepEqual(back.npc, c.npc);
  // A user's own frontmatter survives a rewrite; managed keys are replaced, not duplicated.
  const edited = note.replace("tags:", "faction: Hutt Cartel\ntags:");
  c.npc!.chars.brawn = 4;
  const again = writeCharacter(c, renderNpcSheet(c, rules, opt), edited, npcFrontmatter(c, rules));
  assert.match(again, /faction: Hutt Cartel/);
  assert.equal(again.match(/\nbrawn: /g)?.length, 1);
  assert.match(again, /\nbrawn: 4\n/);
});

test("player character -> NPC keeps the numbers", () => {
  const pc = newCharacter("Kessa");
  pc.species = "Aqualish"; pc.career = "Bounty Hunter";
  pc.specs = [{ name: "Assassin", cost: 0, talents: [0, 4] }];
  pc.skills = { "Ranged - Heavy (Ag)": { free: 1, bought: 1 } };
  const c = npcFromCharacter(pc, rules);
  for (const k of CHARS) assert.equal(rules.char(c, k), rules.char(pc, k));
  assert.equal(rules.skillRank(c, "Ranged - Heavy (Ag)"), 2);
  const a = rules.derived(pc), b = rules.derived(c);
  assert.deepEqual([b.wounds, b.strain, b.soak], [a.wounds, a.strain, a.soak]);
  assert.deepEqual([...rules.talentRanks(c).keys()].sort(), [...rules.talentRanks(pc).keys()].sort());
});

const SWA = process.env.SWA_FILE;
test("Star Wars Adversaries data imports, and exports back the same", { skip: !SWA || !existsSync(SWA) }, () => {
  const list = JSON.parse(readFileSync(SWA!, "utf8")) as SwaAdversary[];
  const unmatched = new Map<string, number>();
  let n = 0;
  for (const a of list) {
    const { character, notes } = npcFromSwa(a, ix);
    for (const x of notes) unmatched.set(x, (unmatched.get(x) ?? 0) + 1);
    renderNpcSheet(character, rules, opt);
    const back = npcToSwa(character, rules);
    assert.deepEqual(back.characteristics, a.characteristics, a.name);
    if (a.derived.soak != null) assert.equal(back.derived.soak, a.derived.soak, a.name);
    if (a.derived.wounds != null) assert.equal(back.derived.wounds, a.derived.wounds, a.name);
    const again = npcFromSwa(back, ix).character;
    assert.deepEqual(again.npc!.skills, character.npc!.skills, a.name);
    n++;
  }
  console.log(`SWA: ${n} adversaries; unmatched`, [...unmatched].sort((a, b) => b[1] - a[1]).slice(0, 15));
});
