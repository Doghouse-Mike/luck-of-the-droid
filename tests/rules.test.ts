// Core-rulebook character creation and advancement rules, checked on the built-in data (no vault needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { Index } from "../src/compendium";
import type { Compendium } from "../src/compendium";
import { BUNDLE_GZ_B64 } from "../src/bundled-data";
import { newCharacter } from "../src/model";
import type { Character } from "../src/model";
import { DEFENCE_CAP, Rules, charStepCost, skillStepCost, specCostFor, talentCost } from "../src/rules";

const comp = (JSON.parse(gunzipSync(Buffer.from(BUNDLE_GZ_B64, "base64")).toString("utf8")) as { comp: Compendium }).comp;
const rules = new Rules(new Index(comp));

function human(): Character {
  const c = newCharacter("Test");
  c.species = "Human"; c.career = "Technician";
  c.specs = [{ name: "Mechanic", cost: 0, talents: [] }];
  return c;
}

test("XP cost formulas", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((r) => skillStepCost(r, true)), [5, 10, 15, 20, 25]);
  assert.deepEqual([1, 2, 3].map((r) => skillStepCost(r, false)), [10, 15, 20]);
  assert.deepEqual([3, 4, 5].map(charStepCost), [30, 40, 50]);
  assert.deepEqual([0, 4, 8, 12, 16].map(talentCost), [5, 10, 15, 20, 25]);
  assert.equal(specCostFor(2, true), 20);
  assert.equal(specCostFor(2, false), 30);
  assert.equal(specCostFor(3, true), 30);
});

test("dice pools: the higher of characteristic and rank, upgraded by the lower", () => {
  assert.deepEqual(rules.pool(3, 2), { proficiency: 2, ability: 1 });
  assert.deepEqual(rules.pool(2, 4), { proficiency: 2, ability: 2 });
  assert.deepEqual(rules.pool(3, 0), { proficiency: 0, ability: 3 });
});

test("starting stats: species thresholds + Brawn / Willpower, encumbrance 5 + Brawn", () => {
  const c = human(); // Human: all 2s, WT 10, ST 10, 110 XP
  const d = rules.derived(c);
  assert.equal(d.wounds, 12);
  assert.equal(d.strain, 12);
  assert.equal(d.soak, 2);
  assert.equal(d.encThreshold, 7);
  assert.equal(rules.xpBreakdown(c).total, 110);
});

test("ranked talents add up across trees (Toughened from two specialisations)", () => {
  const c = human();
  c.specs = [{ name: "Mechanic", cost: 0, talents: [1] }, { name: "Bodyguard", cost: 30, talents: [0] }];
  assert.equal(rules.ranksOf(c, "Toughened talent"), 2);
  assert.equal(rules.derived(c).wounds, 12 + 4);
});

test("talent trees: a talent must join a bought path from the top row", () => {
  const sp = comp.specs.find((s) => s.name === "Mechanic")!;
  assert.equal(rules.connectedToTop(sp, [1, 5], 5), true);
  assert.equal(rules.connectedToTop(sp, [5], 5), false);
  const c = human();
  c.specs[0].talents = [9];
  assert.ok(rules.warnings(c).some((w) => /isn't joined/.test(w)));
});

test("creation caps: characteristics 5, skills 2; skills 5 after creation", () => {
  const c = human();
  c.charBuys = { brawn: 4 };
  assert.ok(rules.warnings(c).some((w) => /can't exceed 5 at creation/.test(w)));
  c.charBuys = {};
  c.skills = { "Mechanics (Int)": { bought: 3 } };
  assert.ok(rules.warnings(c).some((w) => /cap at creation is 2/.test(w)));
  c.creationDone = true;
  assert.ok(!rules.warnings(c).some((w) => /cap/.test(w)));
});

test("free career ranks can't go in non-career skills", () => {
  const c = human();
  c.skills = { "Charm (Pr)": { free: 1 } }; // not a Technician/Mechanic skill
  assert.ok(rules.warnings(c).some((w) => /non-career skills/.test(w)));
});

test(`defence is capped at ${DEFENCE_CAP}`, () => {
  const c = human();
  c.bonuses.defMelee = 9; c.bonuses.defRanged = 9;
  const d = rules.derived(c);
  assert.equal(d.defMelee, DEFENCE_CAP);
  assert.equal(d.defRanged, DEFENCE_CAP);
});

test("only one suit of armour may be worn: wearing two warns", () => {
  const c = human();
  for (const name of ["Padded Armor", "Heavy Clothing"]) c.inventory.push({ kind: "armour", name, qty: 1, equipped: true, attachments: [], notes: "" });
  assert.ok(rules.warnings(c).some((w) => /armour are worn; the rules allow only one/.test(w)));
});

test("droids can't have a Force rating", () => {
  const c = human();
  c.species = "Droid";
  c.forceRatingBase = 1;
  assert.ok(rules.warnings(c).some((w) => /Droids can't/.test(w)));
  c.forceRatingBase = 0;
  assert.ok(!rules.warnings(c).some((w) => /Droids can't/.test(w)));
});

test("Force talents need a Force rating", () => {
  const c = human();
  c.career = "Seeker"; c.specs = [{ name: "Ataru Striker", cost: 0, talents: [] }];
  const sp = comp.specs.find((s) => s.name === "Ataru Striker");
  if (!sp) return; // F&D content missing would be its own failure elsewhere
  const i = sp.tree.findIndex((cell, k) => k < 4 && comp.talents.find((t) => t.name === cell.talent)?.force);
  if (i < 0) return;
  c.specs[0].talents = [i];
  assert.ok(!rules.warnings(c).some((w) => /Force talent/.test(w)), "a Force-sensitive spec grants rating 1");
});

test("hands: heavy weapons take two, a Pistol Grip makes one, extra limbs and extra arms add hands", () => {
  const c = human();
  const w = (name: string, inHand = true) => ({ kind: "weapon" as const, name, qty: 1, equipped: true, inHand, attachments: [], notes: "" });
  c.inventory.push(w("Blaster Rifle"), w("Blaster Pistol"));
  assert.equal(rules.handsAvailable(c), 2);
  assert.equal(rules.handsInUse(c), 3);
  assert.ok(rules.warnings(c).some((x) => /need 3 hands; the character has 2/.test(x)));
  c.inventory[0].attachments.push({ name: "Pistol Grip" });
  assert.equal(rules.handsInUse(c), 2);
  assert.ok(!rules.warnings(c).some((x) => /hands/.test(x)));
  c.inventory[0].attachments = [];
  c.extraHands = 1;
  assert.ok(!rules.warnings(c).some((x) => /hands/.test(x)));
  delete c.extraHands;
  c.species = "Besalisk";
  assert.equal(rules.handsAvailable(c), 4);
  c.inventory.push(w("Blaster Rifle"));
  assert.equal(rules.handsInUse(c), 5);
  c.inventory[2].stats = { hands: 1 };
  assert.equal(rules.handsInUse(c), 4);
  c.inventory[2].equipped = false; // stowed weapons can't be in hand
  assert.equal(rules.handsInUse(c), 3);
});
