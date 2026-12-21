import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCompendium, Index, parseModOptions } from "../src/compendium";
import { applyEffect, itemStats, ItemStats } from "../src/items";
import { normalise } from "../src/model";
import { readVault } from "./vaultfiles";

const ix = new Index(buildCompendium(readVault()));
const blank = (): ItemStats => ({ skill: "", damage: 5, addsBrawn: false, crit: 3, range: "", qualities: ["Accurate 1"], encumbrance: 2, soak: 1, defense: 0, hardPoints: 2, price: 0, notes: [] });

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
