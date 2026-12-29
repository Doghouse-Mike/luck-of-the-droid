import { vaultTest as test } from "./vaultfiles";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import { buildCompendium, Index } from "../src/compendium";
import { newCharacter } from "../src/model";
import { Rules } from "../src/rules";
import { renderSheet } from "../src/sheet";
import { readCharacter, sheetEdited, writeCharacter } from "../src/store";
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
  const edited = note.replace("```swrpg-data", "My own GM notes.\n\n```swrpg-data");
  const again = writeCharacter(c, sheet + "\nextra", edited);
  assert.match(again, /My own GM notes\./);
  assert.equal((again.match(/swrpg-sheet:start/g) ?? []).length, 1);
  mkdirSync("build-tests/out", { recursive: true });
  writeFileSync("build-tests/out/Kessa Vool.md", again);
});

test("hand edits are detected; user frontmatter and old markers survive", () => {
  const c = sample();
  const sheet = renderSheet(c, rules, { links: true, talentText: false });
  const note = writeCharacter(c, sheet);
  assert.equal(sheetEdited(note), false);
  const hand = note.replace("## Characteristics", "## Characteristics (house rules!)");
  assert.equal(sheetEdited(hand), true);
  // A rewrite clears the flag and keeps a user property.
  const withProp = hand.replace("tags:\n", "campaign: \"Outer Rim\"\ntags:\n");
  const again = writeCharacter(c, sheet, withProp);
  assert.equal(sheetEdited(again), false);
  assert.match(again, /^campaign: "Outer Rim"$/m);
  assert.doesNotMatch(again, /house rules/);
  // Notes written with the old <!-- --> markers are migrated, not duplicated.
  // Notes in the two older formats (<!-- --> or %% markers, data in a %% comment) are migrated, not duplicated.
  const json = JSON.stringify(c, null, 1);
  for (const [a, b] of [["<!-- swrpg-sheet:start (old) -->", "<!-- swrpg-sheet:end -->"], ["%% swrpg-sheet:start — old %%", "%% swrpg-sheet:end %%"]]) {
    const old = `---\nswrpg-character: true\n---\n${a}\n# Old sheet\n${b}\n\nMy notes.\n\n%% swrpg-character\n\`\`\`json\n${json}\n\`\`\`\n%%\n`;
    assert.equal(readCharacter(old)?.name, c.name);
    const migrated = writeCharacter(c, sheet, old);
    assert.equal((migrated.match(/swrpg-sheet:start/g) ?? []).length, 1);
    assert.doesNotMatch(migrated, /<!--|%%|Old sheet/);
    assert.match(migrated, /My notes\./);
    assert.equal(readCharacter(migrated)?.name, c.name);
  }
});

test("portrait: top of the sheet, a property, and set-by-hand wins", async () => {
  const { portraitChanged } = await import("../src/store");
  const c = sample();
  c.portrait = "Characters/portraits/Kessa.png";
  const note = writeCharacter(c, renderSheet(c, rules, { links: true, talentText: false }));
  assert.match(note, /\nportrait: "\[\[Characters\/portraits\/Kessa.png\]\]"\n/);
  assert.match(note, /swrpg-edit[\s\S]*?```\n\n!\[\[Characters\/portraits\/Kessa.png\|260\]\]\n\n> \[!abstract\]/);
  assert.equal(readCharacter(note)!.portrait, "Characters/portraits/Kessa.png");
  assert.equal(portraitChanged(note), false);
  // Changed in the Properties panel: the property wins, and the note is flagged for a redraw.
  const edited = note.replace(/portrait: .*/, 'portrait: "[[Art/Kessa v2.jpg|big]]"');
  assert.equal(readCharacter(edited)!.portrait, "Art/Kessa v2.jpg");
  assert.equal(portraitChanged(edited), true);
  // URLs work too.
  c.portrait = "https://example.com/kessa.png";
  assert.match(renderSheet(c, rules, { links: true, talentText: false }), /^!\[Kessa Vool\|260\]\(https:\/\/example.com\/kessa.png\)/);
  // Cleared by hand: no portrait.
  assert.equal(readCharacter(note.replace(/portrait: .*/, "portrait:"))!.portrait, undefined);
});

test("upgrades: characteristic bonuses, granted skill ranks and talents, XP", () => {
  const c = sample();
  c.upgrades = [{ name: "Reinforced", cost: 25, chars: { brawn: 1 }, skills: ["Resilience (Br)"], talents: ["Durable talent"], notes: "" }];
  c.skills["Resilience (Br)"] = { bought: 1 };
  assert.equal(rules.char(c, "brawn"), 4);
  assert.equal(rules.skillRank(c, "Resilience (Br)"), 2);
  assert.equal(rules.skillXp(c, "Resilience (Br)"), 15); // the bought rank is rank 2, non-career
  assert.equal(rules.ranksOf(c, "Durable talent"), 1);
  assert.equal(rules.xpBreakdown(c).upgrades, 25);
  assert.match(renderSheet(c, rules, { links: true, talentText: false }), /## Upgrades\n\n- \*\*Reinforced\*\* \*\(25 XP\)\* — Brawn \+1; \[\[Resilience \(Br\)\|Resilience\]\] \+1; \[\[Durable talent\|Durable\]\]/);
});

test("MCAM: programming ranks may reach 3 at creation, only with the option on", () => {
  const c = sample();
  c.upgrades = [{ name: "Espionage", cost: 25, chars: { cunning: 1 }, skills: ["Deception (Cun)"], talents: [], notes: "" }];
  c.skills["Deception (Cun)"] = { bought: 2 };
  assert.ok(rules.warnings(c).some((w) => /Deception is rank 3/.test(w)));
  c.mcam = true;
  assert.ok(!rules.warnings(c).some((w) => /Deception is rank 3/.test(w)));
});
