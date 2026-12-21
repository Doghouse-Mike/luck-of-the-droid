import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import { buildCompendium, Index } from "../src/compendium";
import { newCharacter } from "../src/model";
import { Rules } from "../src/rules";
import { renderSheet } from "../src/sheet";
import { readCharacter, writeCharacter } from "../src/store";
import { readVault } from "./vaultfiles";

const ix = new Index(buildCompendium(readVault()));
const rules = new Rules(ix);

function sample() {
  const c = newCharacter("Kessa Vool");
  c.player = "Test";
  c.species = "Aqualish"; // Br3 Ag2 Int1 Cun2 Will2 Pr2, WT11 ST8, 90 XP
  c.career = "Bounty Hunter";
  c.specs = [{ name: "Assassin", cost: 0, talents: [0, 4] }];
  c.charBuys = { agility: 1 }; // 2 -> 3 = 30 XP
  c.skills = {
    "Ranged - Heavy (Ag)": { free: 1, bought: 1 }, // career, rank 2 costs 10
    "Brawl (Br)": { free: 1 },
    "Charm (Pr)": { bought: 1 }, // non-career rank 1 = 10
  };
  c.inventory = [
    { kind: "weapon", name: "A280C Heavy Blaster Rifle", qty: 1, equipped: true, attachments: [], notes: "" },
    { kind: "armour", name: "Armored Clothing", qty: 1, equipped: true, attachments: [], notes: "" },
  ];
  return c;
}

test("xp costs", () => {
  const c = sample();
  const xp = rules.xpBreakdown(c);
  assert.equal(xp.total, 90);
  assert.equal(xp.characteristics, 30);
  assert.equal(xp.skills, 20);
  assert.equal(xp.talents, 15);
  assert.equal(xp.available, 90 - 65);
});

test("derived stats", () => {
  const d = rules.derived(sample());
  assert.equal(d.wounds, 14);
  assert.equal(d.strain, 11); // 8 + Will 2 + Grit (Assassin row 1)
  assert.equal(d.soak, 4);
  assert.equal(d.defRanged, 1);
  assert.equal(d.encThreshold, 8);
  assert.equal(d.encumbrance, 5); // rifle 5 + worn armour max(0, 3-3)
});

test("spec costs and tree reachability", () => {
  const c = sample();
  const out = ix.spec.get("Gadgeteer")!, other = ix.spec.get("Pilot")!;
  assert.equal(rules.nextSpecCost(c, out), 20);
  assert.equal(rules.nextSpecCost(c, other), 30);
  assert.equal(rules.reachable(undefined, [0], 4), true);
  assert.equal(rules.reachable(undefined, [0], 8), false);
  assert.equal(rules.reachable(undefined, [0, 4], 5), true);
  assert.deepEqual(rules.warnings(c), []);
});

test("sheet + round trip", () => {
  const c = sample();
  const sheet = renderSheet(c, rules, { links: true, talentText: true });
  assert.match(sheet, /\[\[A280C Heavy Blaster Rifle\]\]/);
  assert.match(sheet, /\[\[Ranged - Heavy \(Ag\)\\\|Ranged \(Heavy\)\]\]/);
  const note = writeCharacter(c, sheet);
  const back = readCharacter(note)!;
  assert.deepEqual(back, c);
  // User text outside markers survives a rewrite.
  const edited = note.replace("%% swrpg-character", "My own GM notes.\n\n%% swrpg-character");
  const again = writeCharacter(c, sheet + "\nextra", edited);
  assert.match(again, /My own GM notes\./);
  assert.equal((again.match(/swrpg-sheet:start/g) ?? []).length, 1);
  mkdirSync("build-tests/out", { recursive: true });
  writeFileSync("build-tests/out/Kessa Vool.md", again);
});
