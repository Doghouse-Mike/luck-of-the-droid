import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { buildCompendium } from "../src/compendium";
import { mergePacks, splitName } from "../src/merge";
import type { DatasetPack } from "../src/dataset";
import { chargenPacks, readVault } from "./vaultfiles";

test("splitName", () => {
  assert.deepEqual(splitName("Advocate (reSpecialized) 1.12"), { base: "Advocate", respec: true, version: 1.12 });
  assert.deepEqual(splitName("Marshal (Respec)"), { base: "Marshal", respec: true, version: 0 });
  assert.deepEqual(splitName("Blockade Runner 1.12"), { base: "Blockade Runner", respec: false, version: 1.12 });
});

// Packs built by dataset.test from local OggDude zips, or else the datasets saved as notes in swrpgchargen-vault (CI).
const built = ["build-tests/packs/official.json", "build-tests/packs/respec.json", "build-tests/packs/fires.json"].filter(existsSync).map((p) => JSON.parse(readFileSync(p, "utf8")) as DatasetPack);
const packs = built.length >= 2 ? built : chargenPacks();
test("merge packs into the vault data", { skip: packs.length < 2 }, () => {
  const base = buildCompendium(readVault());
  const { comp, report } = mergePacks(base, packs);
  for (const r of report) console.log(r);
  const noLinks = comp.specs.filter((s) => !s.links).map((s) => s.name);
  console.log("still without tree links:", noLinks.length, noLinks);
  const enh = comp.forcePowers.find((p) => p.name === "Enhance")!;
  assert.ok(enh.tree && !enh.fromDataset);
  console.log("force powers with trees:", comp.forcePowers.filter((p) => p.tree).length, "/", comp.forcePowers.length,
    "signatures with trees:", comp.signatures.filter((p) => p.tree).length, "/", comp.signatures.length);
  assert.equal(comp.specs.filter((s) => s.name === "Advisor").length, 1);
});

test("Force power trees: XP, reachability, OggDude round trip", { skip: packs.length < 2 }, async () => {
  const { Index } = await import("../src/compendium");
  const { Rules } = await import("../src/rules");
  const { newCharacter } = await import("../src/model");
  const { exportOggDude, importOggDude } = await import("../src/oggdude");
  const { buyable, nodeId } = await import("../src/powers");
  const rules = new Rules(new Index(mergePacks(buildCompendium(readVault()), packs).comp));
  const t = rules.powerTree("force", "Enhance")!;
  const basic = t.nodes.find((n) => n.row === 0)!, r1 = t.nodes.find((n) => n.row === 1)!, r2 = t.nodes.find((n) => n.row === 2 && n.col === r1.col)!;
  assert.equal(buyable(t, [], r1), false);
  assert.equal(buyable(t, [nodeId(basic)], r1), true);
  const c = newCharacter("Jedi"); c.species = "Human"; c.career = "Guardian"; c.forceRatingBase = 1;
  c.powers = [{ kind: "force", name: "Enhance", nodes: [nodeId(basic), nodeId(r1), nodeId(r2)] }];
  assert.equal(rules.xpBreakdown(c).force, basic.cost + r1.cost + r2.cost);
  const { xml } = exportOggDude(c, rules);
  const back = importOggDude(xml, rules).character;
  assert.deepEqual(back.powers, c.powers);
  const SAMPLES = process.env.OGG_SAMPLES;
  if (SAMPLES) {
    const z = importOggDude(readFileSync(`${SAMPLES}/zeroki.xml`, "utf8"), rules).character;
    console.log("zeroki powers", JSON.stringify(z.powers), "xp", rules.xpBreakdown(z).spent);
  }
});
