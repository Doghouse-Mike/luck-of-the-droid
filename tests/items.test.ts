import { vaultTest as test } from "./vaultfiles";
import assert from "node:assert/strict";
import { buildCompendium, Index, parseModOptions } from "../src/compendium";
import { applyEffect, itemStats, ItemStats } from "../src/items";
import { normalise } from "../src/model";
import { readVault } from "./vaultfiles";

const ix = new Index(buildCompendium(readVault()));
const blank = (): ItemStats => ({ skill: "", damage: 5, addsBrawn: false, crit: 3, range: "", qualities: ["Accurate 1"], encumbrance: 2, soak: 1, defense: 0, hardPoints: 2, price: 0, hands: 1, notes: [] });

test("mod option parsing", () => {
  assert.deepEqual(parseModOptions("1 Damage +1 Mod, 5 Item Quality ([[Item Qualities#Blast (Active)|Blast]] +1) Mods."),
    [{ count: 1, text: "Damage +1" }, { count: 5, text: "Item Quality ([[Item Qualities#Blast (Active)|Blast]] +1)" }]);
  assert.deepEqual(parseModOptions("None."), []);
  assert.deepEqual(parseModOptions("3x ENC +1."), [{ count: 3, text: "ENC +1" }]);
});

test("effects", () => {
  const s = blank();
  assert.ok(applyEffect(s, "Damage +1", 2));
  assert.ok(applyEffect(s, "Item Quality ([[Item Qualities#Accurate (Passive)|Accurate]] +1)"));
  assert.ok(applyEffect(s, "Item Quality (Pierce +1)", 2));
  assert.ok(applyEffect(s, "Grants the weapon the [[Item Qualities#Superior (Passive)|Superior]] quality."));
  assert.ok(applyEffect(s, "Decrease the weapon's critical rating by 1"));
  assert.ok(applyEffect(s, "Weapon Quality ([[Item Qualities#Accurate (Passive)|Accurate]] +1)"));
  assert.ok(applyEffect(s, "Increase soak by +1"));
  assert.equal(applyEffect(s, "Add a boost die to all ranged attacks made by the wearer at long or extreme range."), false);
  assert.equal(applyEffect(s, "Damage +2 versus droids"), false);
  assert.equal(s.damage, 7); assert.equal(s.crit, 2);
  assert.deepEqual(s.qualities, ["Accurate 3", "Pierce 2", "Superior"]); assert.equal(s.soak, 2);
});

test("attachments parse across the vault", () => {
  const withOpts = ix.c.attachments.filter((a) => a.options.length);
  console.log(`${withOpts.length} of ${ix.c.attachments.length} attachments have mod options; sample:`, withOpts.slice(0, 3).map((a) => [a.name, a.options]));
  assert.ok(withOpts.length > 150);
});

test("legacy items normalise; stats overrides and mods apply", () => {
  const c = normalise({ format: "swrpg-chargen", inventory: [
    { kind: "custom", name: "Grandad's blaster", qty: 1, equipped: true, attachments: [], notes: "" },
    { kind: "weapon", name: "Holdout Blaster", qty: 1, equipped: true, attachments: ["Superior Weapon Customization"], notes: "" },
  ] });
  assert.equal(c.inventory[0].kind, "gear"); assert.equal(c.inventory[0].custom, true);
  assert.deepEqual(c.inventory[1].attachments, [{ name: "Superior Weapon Customization" }]);
  const st = itemStats(c.inventory[1], ix);
  assert.ok(st.qualities.includes("Superior"), JSON.stringify(st.qualities));
  c.inventory[1].stats = { damage: 6 };
  assert.equal(itemStats(c.inventory[1], ix).damage, 6);
});

test("talent tweaks: stats, rank budget, per-item limit", async () => {
  const { Rules } = await import("../src/rules");
  const { newCharacter } = await import("../src/model");
  const rules = new Rules(ix);
  const spec = ix.c.specs.find((s) => s.name === "Outlaw Tech")!;
  const tink = spec.tree.findIndex((x) => x.talent === "Tinkerer talent");
  const c = newCharacter("Tweaker"); c.species = "Human"; c.career = "Technician";
  c.specs = [{ name: "Outlaw Tech", cost: 0, talents: [tink] }];
  c.inventory = [
    { kind: "weapon", name: "Holdout Blaster", qty: 1, equipped: true, attachments: [], notes: "", tweaks: [{ source: "Tinkerer talent", effect: "hp+1" }] },
    { kind: "weapon", name: "Vibroknife", qty: 1, equipped: true, attachments: [], notes: "", tweaks: [{ source: "Other", effect: "crit-1" }, { source: "Other", effect: "crit-1" }, { source: "Other", effect: "crit-1" }, { source: "Other", effect: "enc-2" }] },
  ];
  const base = ix.weapon.get("Holdout Blaster")!;
  assert.equal(itemStats(c.inventory[0], ix).hardPoints, (base.hardPoints ?? 0) + 1);
  const knife = itemStats(c.inventory[1], ix);
  assert.equal(knife.crit, 1); assert.equal(knife.encumbrance, 1);
  assert.deepEqual(rules.warnings(c).filter((w) => /Tinkerer|Jury/.test(w)), []);
  c.inventory[1].tweaks!.push({ source: "Tinkerer talent", effect: "hp+1" }); // 2 items, 1 rank
  assert.ok(rules.warnings(c).some((w) => /Tinkerer is on 2 items/.test(w)));
  c.inventory[0].tweaks!.push({ source: "Jury Rigged talent", effect: "damage+1" }); // not owned
  assert.ok(rules.warnings(c).some((w) => /Jury Rigged is applied to gear, but/.test(w)));
});

test("upgrade presets parse from the Droid Hardware page", async () => {
  const { parseUpgradeNote } = await import("../src/upgrades");
  const { readFileSync } = await import("node:fs");
  const { VAULT } = await import("./vaultfiles");
  const text = readFileSync(`${VAULT}/Rules & Reference/Droid Hardware.md`, "utf8");
  const list = parseUpgradeNote(text, ix, "Droid Hardware");
  const by = (n: string) => list.find((p) => p.upgrade.name === n)!.upgrade;
  assert.ok(list.length >= 15);
  assert.deepEqual(by("Reinforced"), { name: "Reinforced", cost: 25, chars: { brawn: 1 }, skills: ["Resilience (Br)"], talents: ["Durable talent"], notes: "" });
  assert.deepEqual(by("Adaptive Optics").chars, { cunning: 1 });
  assert.match(by("Adaptive Optics").notes, /Remove two setback/);
  assert.equal(by("Compact").cost, 5);
});

test("Memory Cores and Motivators note: all 33 options parse", async () => {
  const { parseUpgradeNote } = await import("../src/upgrades");
  const { readFileSync, existsSync } = await import("node:fs");
  const path = `${process.env.SWRPG_CHARGEN_VAULT ?? `${process.env.HOME}/Work/swrpgchargen-vault`}/Homebrew/Memory Cores and Motivators.md`;
  if (!existsSync(path)) return;
  const list = parseUpgradeNote(readFileSync(path, "utf8"), ix, "MCAM").map((p) => p.upgrade);
  const by = (n: string) => list.find((u) => u.name === n)!;
  assert.equal(list.length, 33);
  assert.deepEqual(by("Espionage"), { name: "Espionage", cost: 25, chars: { cunning: 1 }, skills: ["Deception (Cun)", "Cool (Pr)"], talents: ["Indistinguishable talent"], notes: "" });
  assert.deepEqual(by("Navigation").skills, ["Astrogation (Int)", "Piloting - Planetary (Ag)", "Piloting - Space (Ag)"]);
  assert.deepEqual(by("Administration").talents, ["Nobody's Fool talent"]);
  assert.equal(by("Limited Mobility").cost, -5);
  assert.match(by("Combat").notes, /3 combat skills of your choice/);
  assert.equal(by("Jets").chars.agility, 1);
});
