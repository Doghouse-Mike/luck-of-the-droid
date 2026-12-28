import { test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { Index } from "../src/compendium";
import type { Compendium } from "../src/compendium";
import { BUNDLE_GZ_B64 } from "../src/bundled-data";
import { Linker, fandomUrl, quartzSlug, symbolText } from "../src/links";
import { newCharacter } from "../src/model";
import { Rules } from "../src/rules";
import { renderSheet } from "../src/sheet";
import { swaText } from "../src/swa";
import { fillFromBundle } from "../src/merge";

const bundle = JSON.parse(gunzipSync(Buffer.from(BUNDLE_GZ_B64, "base64")).toString("utf8")) as {
  comp: Compendium; notes: Record<string, [string] | [string, string]>; upgrades: Record<string, string>;
};
const resolve = (t: string) => { const h = bundle.notes[t]; return h ? { path: h[0], url: h[1] } : null; };

test("bundled data holds the whole rules set", () => {
  assert.ok(bundle.comp.specs.length > 150 && bundle.comp.talents.length > 600 && bundle.comp.weapons.length > 300);
  assert.ok(bundle.comp.specs.some((s) => s.links), "tree links survive bundling");
  assert.match(bundle.upgrades["Memory Cores and Motivators"], /REINFORCED/);
  assert.equal(bundle.notes["Jury Rigged talent"][0], "Talents/Jury Rigged talent.md");
});

test("quartz slugs and fandom URLs", () => {
  assert.equal(quartzSlug("Adversaries & Creatures/3PX-Series Protocol Droid.md"), "adversaries--and--creatures/3px-series-protocol-droid");
  assert.equal(fandomUrl("Jury Rigged talent"), "https://star-wars-rpg-ffg.fandom.com/wiki/Jury_Rigged_talent");
  assert.equal(fandomUrl("Category - Talents"), "https://star-wars-rpg-ffg.fandom.com/wiki/Category:Talents");
});

test("each link mode", () => {
  const t = "Jury Rigged talent";
  assert.equal(new Linker("vault").link(t, "Jury Rigged"), "[[Jury Rigged talent|Jury Rigged]]");
  assert.equal(new Linker("vault").link(t, "Jury Rigged", true), "[[Jury Rigged talent\\|Jury Rigged]]");
  assert.equal(new Linker("none").link(t, "Jury Rigged"), "Jury Rigged");
  assert.equal(new Linker("fandom", resolve).link(t, "Jury Rigged"), "[Jury Rigged](https://star-wars-rpg-ffg.fandom.com/wiki/Jury_Rigged_talent)");
  assert.equal(new Linker("mirror", resolve).link(t, "Jury Rigged"), "[Jury Rigged](https://doghouse-mike.github.io/swrpg-wiki/talents/jury-rigged-talent)");
  assert.equal(new Linker("mirror", resolve, "https://example.org/wiki").url("Narrative Dice#Boost (Blue)"), "https://example.org/wiki/rules--and--reference/narrative-dice#boost-blue");
  // Unknown to the mirror: falls back to the official wiki.
  assert.match(new Linker("mirror", resolve).url("Nowhere Note")!, /fandom\.com\/wiki\/Nowhere_Note$/);
});

test("text rewriting keeps embeds and handles table pipes", () => {
  const lk = new Linker("fandom", resolve);
  const s = "![[Ed.png|260]] add [[Narrative Dice#Boost (Blue)|boost]] | [[Mechanics (Int)\\|Mechanics]]";
  assert.equal(lk.text(s), "![[Ed.png|260]] add [boost](https://star-wars-rpg-ffg.fandom.com/wiki/Narrative_Dice#Boost_%28Blue%29) | [Mechanics](https://star-wars-rpg-ffg.fandom.com/wiki/Mechanics_%28Int%29)");
  assert.equal(new Linker("none").text("add [[Narrative Dice#Boost (Blue)|boost]]"), "add boost");
});

test("dice symbols become Narrative Dice links", () => {
  assert.equal(symbolText("boost", 2), "2 [[Narrative Dice#Boost (Blue)|boost]]");
  assert.equal(swaText("Add :advantage::advantage: and :setback:"), "Add 2 [[Narrative Dice#Advantage|advantage]] and [[Narrative Dice#Setback (Black)|setback]]");
  assert.equal(swaText(":hard-3:"), "[[Narrative Dice#Standard Difficulties|Hard (3)]]");
  assert.equal(symbolText("wibble"), "*wibble*");
});

test("a sheet built from the bundled data links to the official wiki", () => {
  const rules = new Rules(new Index(bundle.comp));
  const c = newCharacter("Bundle Test");
  c.species = "Human"; c.career = "Technician"; c.specs = [{ name: "Mechanic", cost: 0, talents: [0] }];
  const sheet = renderSheet(c, rules, { links: true, linker: new Linker("fandom", resolve), talentText: true });
  assert.doesNotMatch(sheet, /\[\[(?!.*\.(png|jpg))/, "no wikilinks left");
  assert.match(sheet, /\]\(https:\/\/star-wars-rpg-ffg\.fandom\.com\/wiki\//);
});

test("a plain wiki copy gets tree links and species chargen data from the bundle", () => {
  const comp = JSON.parse(JSON.stringify(bundle.comp)) as Compendium;
  const spec = comp.specs.find((s) => s.name === "Mechanic")!;
  const droid = comp.species.find((s) => s.name === "Droid")!;
  const wantLinks = JSON.stringify(spec.links), wantCareer = droid.careerFreeRanks;
  delete spec.links;
  Object.assign(droid, { freeRanks: [], freeTalents: [], rules: [], careerFreeRanks: null, specFreeRanks: null });
  assert.ok(fillFromBundle(comp, bundle.comp) >= 2);
  assert.equal(JSON.stringify(spec.links), wantLinks);
  assert.equal(droid.careerFreeRanks, wantCareer);
});

test("links with a vault folder use just the page name online", () => {
  assert.equal(new Linker("fandom", resolve).url("Adversaries & Creatures/B1-series Battle Droid"), "https://star-wars-rpg-ffg.fandom.com/wiki/B1-series_Battle_Droid");
  assert.match(new Linker("mirror", resolve).url("Adversaries & Creatures/B1-series Battle Droid")!, /swrpg-wiki\/adversaries--and--creatures\/b1-series-battle-droid$/);
  assert.match(new Linker("fandom", resolve).link("'Subduer-9' Riot Blaster", "Subduer"), /%22Subduer-9%22/);
});
