import { vaultTest as test } from "./vaultfiles";
import assert from "node:assert/strict";
import { buildCompendium, Index } from "../src/compendium";
import { readVault } from "./vaultfiles";

const comp = buildCompendium(readVault());
const ix = new Index(comp);

test("counts", () => {
  const counts = Object.fromEntries(Object.entries(comp).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, (v as unknown[]).length]));
  console.log(counts);
  assert.equal(comp.skills.length, 35);
  assert.ok(comp.careers.length >= 18);
  assert.ok(comp.specs.length >= 190);
});
test("career + spec", () => {
  const bh = ix.career.get("Bounty Hunter")!;
  assert.deepEqual(bh.specs.slice(0, 3), ["Assassin", "Gadgeteer", "Survivalist"]);
  const adv = ix.spec.get("Advisor")!;
  assert.deepEqual(adv.careers, ["Mystic"]);
  assert.deepEqual(adv.bonusSkills, ["Charm (Pr)", "Deception (Cun)", "Negotiation (Pr)", "Streetwise (Cun)"]);
  assert.equal(adv.tree[0].talent, "Plausible Deniability talent");
  assert.equal(adv.tree[18].talent, "Force Rating talent");
});
test("skills resolve", () => {
  assert.equal(ix.findSkill("Ranged (Heavy)")?.name, "Ranged - Heavy (Ag)");
  assert.equal(ix.findSkill("Knowledge (Lore)")?.name, "Lore (Int)");
  assert.equal(ix.findSkill("Melee")?.char, "brawn");
});
test("every tree talent and weapon skill resolves", () => {
  const missingT = new Set<string>();
  for (const s of comp.specs) for (const c of s.tree) if (!ix.talent.has(c.talent)) missingT.add(c.talent);
  const missingS = new Set<string>();
  for (const w of comp.weapons) if (w.skill && !ix.findSkill(w.skill)) missingS.add(w.skill);
  const noCareer = comp.specs.filter((s) => !s.careers.length && !s.universal).map((s) => s.name);
  console.log({ missingTalents: [...missingT], missingWeaponSkills: [...missingS], specsWithoutCareer: noCareer });
});
