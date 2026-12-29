import { vaultTest as test } from "./vaultfiles";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { buildCompendium, Index } from "../src/compendium";
import { newCharacter } from "../src/model";
import { Rules } from "../src/rules";
import { exportOggDude, importOggDude } from "../src/oggdude";
import { readVault } from "./vaultfiles";

const rules = new Rules(new Index(buildCompendium(readVault())));
const SAMPLES = process.env.OGG_SAMPLES ?? "";

test("round trip through OggDude XML", () => {
  const c = newCharacter("Round Trip");
  c.species = "Wookiee"; c.career = "Bounty Hunter";
  c.specs = [{ name: "Assassin", cost: 0, talents: [0, 1, 4, 5, 9, 13, 17, 18], choices: { 18: "agility" } }, { name: "Gadgeteer", cost: 20, talents: [0] }];
  c.charBuys = { agility: 1 };
  c.skills = { "Brawl (Br)": { free: 1, bought: 1 }, "Charm (Pr)": { bought: 1 } };
  c.inventory = [{ kind: "weapon", name: "Holdout Blaster", qty: 1, equipped: true, attachments: [], notes: "" }];
  c.xpLog = [{ date: "2026-12-21", amount: 200, note: "" }];
  const { xml, notes } = exportOggDude(c, rules);
  console.log("export notes", notes);
  const back = importOggDude(xml, rules);
  console.log("import notes", back.notes);
  assert.equal(back.character.species, "Wookiee");
  assert.equal(back.character.career, "Bounty Hunter");
  assert.deepEqual(back.character.specs.map((s) => [s.name, s.cost, [...s.talents].sort((a, b) => a - b)]), c.specs.map((s) => [s.name, s.cost, [...s.talents].sort((a, b) => a - b)]));
  assert.equal(back.character.specs[0].choices?.[18], "agility");
  assert.deepEqual(back.character.skills["Brawl (Br)"], { free: 1, bought: 1 });
  assert.equal(rules.xpBreakdown(back.character).spent, rules.xpBreakdown(c).spent);
  assert.equal(back.character.inventory[0].name, "Holdout Blaster");
});

test("real OggDude character files import", { skip: !SAMPLES || !existsSync(SAMPLES) }, () => {
  for (const f of readdirSync(SAMPLES).filter((x) => x.endsWith(".xml"))) {
    const xml = readFileSync(`${SAMPLES}/${f}`, "utf8");
    if (!xml.includes("<Character")) continue;
    const { character: c, notes } = importOggDude(xml, rules);
    const xp = rules.xpBreakdown(c);
    console.log(`${f}: ${c.name} — ${c.species} ${c.career} [${c.specs.map((s) => `${s.name}:${s.talents.length}`).join(", ")}] XP ${xp.spent}/${xp.total}, items ${c.inventory.length}`);
    for (const n of notes) console.log("   ·", n);
    assert.ok(c.specs.length);
  }
});

