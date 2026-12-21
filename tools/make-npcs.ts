// Example NPCs: common enemies and iconic characters copied from Star Wars Adversaries data or the vault's
// adversary notes, plus an original shopkeeper built from scratch. Usage:
//   node build-tests/make-npcs.mjs <vault> <swa adversaries.json> <outDir>      (WRITE=1 writes notes into <vault>/Characters/NPCs)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { parse } from "yaml";
import { buildCompendium, Index } from "../src/compendium";
import { Character, newNpc } from "../src/model";
import { Rules } from "../src/rules";
import { npcFromAdversary, npcFrontmatter, renderNpcSheet } from "../src/npc";
import { SwaAdversary, npcFromSwa, npcToSwa } from "../src/swa";
import { writeCharacter } from "../src/store";
import { readVault } from "../tests/vaultfiles";

const [vault, swaFile, outDir] = process.argv.slice(2);
const ix = new Index(buildCompendium(readVault(vault)));
const rules = new Rules(ix);
const swa = JSON.parse(readFileSync(swaFile, "utf8")) as SwaAdversary[];

const fromSwa = (name: string, tweak?: (c: Character) => void) => {
  const a = swa.find((x) => x.name === name);
  if (!a) throw new Error(`no SWA adversary ${name}`);
  const { character, notes } = npcFromSwa(a, ix);
  if (notes.length) console.warn(name, notes);
  // Keep only the stat block: drop the SWA contributors' own description/notes (their writing, unlicensed).
  character.npc!.tactics = "";
  tweak?.(character);
  return character;
};
const fromVault = (name: string) => {
  const path = `Adversaries & Creatures/${name}.md`;
  const text = readFileSync(`${vault}/${path}`, "utf8");
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text)!;
  return npcFromAdversary({ name, path, fm: parse(m[1]) as Record<string, unknown>, body: text.slice(m[0].length) }, ix);
};
const must = <T>(x: T | undefined, what: string): T => { if (x === undefined) throw new Error(`missing ${what}`); return x; };
const skill = (d: string) => must(ix.findSkill(d), d).name;
const talent = (d: string) => must(ix.c.talents.find((t) => t.display.toLowerCase() === d.toLowerCase()), d).name;
const item = (kind: "weapon" | "armour" | "gear", name: string) => {
  const list = kind === "weapon" ? ix.c.weapons : kind === "armour" ? ix.c.armour : ix.c.gear;
  const hit = must(list.find((x) => x.name.toLowerCase() === name.toLowerCase()), name);
  return { kind, name: hit.name, qty: 1, equipped: true, attachments: [], notes: "" };
};

// An original shopkeeper: Granny Tsoo, a four-armed Xexto curio dealer on a backwater spaceport.
function tsoo(): Character {
  const c = newNpc("Granny Tsoo", "Rival");
  const n = c.npc!;
  c.species = "Xexto";
  n.chars = { brawn: 1, agility: 3, intellect: 3, cunning: 4, willpower: 3, presence: 2 };
  n.skills = {
    [skill("Negotiation")]: 3, [skill("Streetwise")]: 3, [skill("Deception")]: 2, [skill("Perception")]: 3,
    [skill("Underworld")]: 2, [skill("Mechanics")]: 2, [skill("Ranged (Light)")]: 1, [skill("Cool")]: 2,
  };
  n.talents = [
    { name: talent("Wheel and Deal"), ranks: 2, text: "sells goods for 20% more than the usual price" },
    { name: talent("Black Market Contacts"), ranks: 2 },
    { name: talent("Nobody's Fool"), ranks: 1 },
    { name: "Adversary talent", ranks: 1 },
    { name: talent("Confidence"), ranks: 1 },
  ];
  n.abilities = [
    { name: "Additional limbs", text: "one extra free maneuver per turn (still no more than two maneuvers); never caught without a hand free" },
    { name: "Everything has a price", text: "once per session, Tsoo can produce almost any common or uncommon item from the back room, at one and a half times its listed price" },
    { name: "Grudge ledger", text: "anyone who cheats her adds a setback die to every Streetwise check in this port until they make it right" },
  ];
  c.inventory = [
    { ...item("weapon", "Holdout Blaster"), notes: "under the counter" },
    item("gear", "Datapad"),
    item("gear", "Comlink"),
    { kind: "gear", custom: true, name: "R-1 'Pockets' (battered treadwell droid)", qty: 1, equipped: true, attachments: [], notes: "fetches stock, watches the door, gossips in binary", stats: { encumbrance: 0 } },
  ];
  n.tactics = "Won't fight in her own shop if she can help it: she hits the alarm, ducks behind the counter and lets Pockets lock the shutters. Always knows who's in port and what they're after, and sells that too.\n\nHooks: she has a crate she can't open and won't say where it came from; she owes a Hutt more than she lets on; she once ran guns for the Rebellion and still has the codes.";
  c.motivations = [{ kind: "Ambition", name: "Retire somewhere with real weather", notes: "needs one last big score" }];
  c.description = { ...c.description, age: "Old enough to remember the Republic", build: "Small, all elbows", features: "Four arms always busy: one on a datapad, one on a caf cup, one counting credits, one near the blaster." };
  return c;
}

const npcs: Character[] = [
  // Common enemies
  fromSwa("Stormtrooper: Sandtrooper", (c) => (c.npc!.groupSize = 4)),
  fromSwa("Stormtrooper Sergeant"),
  fromSwa("Imperial Navy Officer"),
  fromSwa("Pirate Crew", (c) => (c.npc!.groupSize = 3)),
  fromSwa("Pirate Captain"),
  fromSwa("Swoop Ganger"),
  fromSwa("Street Tough"),
  fromSwa("Gamorrean Guard"),
  fromSwa("Hutt Crime Lord"),
  fromVault("B1-series Battle Droid"),
  // Iconic characters
  fromSwa("Darth Vader"),
  fromSwa("Boba Fett"),
  fromSwa("Lando Calrissian (Allies and Adversaries)", (c) => (c.name = "Lando Calrissian")),
  // An original
  tsoo(),
];

const WRITE = process.env.WRITE === "1";
const dir = `${vault}/Characters/NPCs`;
if (WRITE) mkdirSync(dir, { recursive: true });
mkdirSync(outDir, { recursive: true });
const all: SwaAdversary[] = [];
for (const c of npcs) {
  const w = rules.warnings(c);
  console.log(`${c.name} (${c.npc!.type})${w.length ? `\n  ! ${w.join("\n  ! ")}` : ""}`);
  const path = `${dir}/${c.name.replace(/[\\/:*?"<>|#^[\]]/g, "")}.md`;
  const sheet = renderNpcSheet(c, rules, { links: true, talentText: true });
  if (WRITE) writeFileSync(path, writeCharacter(c, sheet, existsSync(path) ? readFileSync(path, "utf8") : "", npcFrontmatter(c, rules)));
  all.push(npcToSwa(c, rules));
}
writeFileSync(`${outDir}/example-npcs.swa.json`, JSON.stringify(all, null, 1));
console.log(`${npcs.length} NPCs${WRITE ? ` written to ${dir}` : ""}; SWA export in ${outDir}/example-npcs.swa.json`);
