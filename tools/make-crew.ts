// Builds test characters (the crew of the Revenge, from Our Flag Means Death) with the plugin's own engine.
// Every choice is priced and checked by Rules; talents are bought along real tree paths until XP runs out.
// Usage: node build-tests/make-crew.mjs <vault> <outDir for OggDude XML> <packs dir>
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { buildCompendium, CHARS, CharKey, Index } from "../src/compendium";
import { mergePacks } from "../src/merge";
import type { DatasetPack } from "../src/dataset";
import { Character, Item, newCharacter } from "../src/model";
import { Rules, talentCost } from "../src/rules";
import { renderSheet } from "../src/sheet";
import { writeCharacter } from "../src/store";
import { exportOggDude, importOggDude } from "../src/oggdude";
import KEYS from "../src/oggdude-keys.json";
const rk = (m: Record<string, string>) => new Set(Object.values(m));
const KW = rk((KEYS as unknown as { weapons: Record<string, string> }).weapons), KA = rk((KEYS as unknown as { armour: Record<string, string> }).armour), KG = rk((KEYS as unknown as { gear: Record<string, string> }).gear);
const K = { weapon: (n: string) => KW.has(n), armour: (n: string) => KA.has(n), gear: (n: string) => KG.has(n) };
import { buyable, nodeId } from "../src/powers";
import { hardPointsUsed, itemStats } from "../src/items";
import { readVault } from "../tests/vaultfiles";

const [vault, outDir, packDir] = process.argv.slice(2);
const packs = ["official.json", "respec.json", "fires.json"].map((f) => `${packDir}/${f}`).filter(existsSync).map((p) => JSON.parse(readFileSync(p, "utf8")) as DatasetPack);
const comp = mergePacks(buildCompendium(readVault(vault)), packs).comp;
const ix = new Index(comp);
const rules = new Rules(ix);

const sk = (display: string) => {
  const s = ix.findSkill(display);
  if (!s) throw new Error(`no skill ${display}`);
  return s.name;
};

interface Plan {
  name: string; player?: string; game?: Character["game"]; species: string; career: string; spec: string;
  chars: Partial<Record<CharKey, number>>;
  free: string[];        // skills given a free rank (career / spec / species picks)
  buy?: [string, number][]; // skill, ranks bought with XP
  extraSpecs?: string[];
  forceBase?: number;
  powers?: { kind: "force" | "signature"; name: string; boxes: number }[];
  items: (Partial<Item> & { kind: Item["kind"]; name: string; mods?: [string, string, number][] })[];
  credits?: number;
  xpBonus?: [string, number][];
  earned?: number;       // XP earned in play (creation then counts as finished)
  obligations?: [string, number, string][];
  duties?: [string, number, string][];
  morality?: [number, string, string];
  motivations: [string, string, string][];
  description: Partial<Character["description"]>;
  speciesNotes?: string;
  freeBudget?: [number, number, number]; // career, spec, species free ranks if not the defaults
  /** Talents to steer towards first (tree cell indexes, per spec). */
  prefer?: Record<string, number[]>;
}

function build(p: Plan): Character {
  const c = newCharacter(p.name);
  c.player = p.player ?? "Test";
  c.game = p.game ?? "EotE";
  c.species = p.species; c.career = p.career;
  const sp = ix.species.get(p.species); if (!sp) throw new Error(`no species ${p.species}`);
  if (!ix.career.get(p.career)) throw new Error(`no career ${p.career}`);
  if (!ix.spec.get(p.spec)) throw new Error(`no spec ${p.spec}`);
  c.speciesFreeRanks = p.freeBudget?.[2] ?? sp.freeRanks.length;
  c.freeCareerRanks = p.freeBudget?.[0] ?? sp.careerFreeRanks ?? 4;
  c.freeSpecRanks = p.freeBudget?.[1] ?? sp.specFreeRanks ?? 2;
  c.forceRatingBase = p.forceBase ?? (c.game === "FaD" ? 1 : 0);
  c.specs = [{ name: p.spec, cost: 0, talents: [] }];
  c.charBuys = { ...p.chars };
  for (const s of p.free) { const n = sk(s); c.skills[n] = { ...(c.skills[n] ?? {}), free: (c.skills[n]?.free ?? 0) + 1 }; }
  for (const [s, r] of p.buy ?? []) { const n = sk(s); c.skills[n] = { ...(c.skills[n] ?? {}), bought: (c.skills[n]?.bought ?? 0) + r }; }
  c.xpBonus = (p.xpBonus ?? []).map(([label, amount]) => ({ label, amount }));
  if (p.earned) { c.xpLog = [{ date: "2026-12-21", amount: p.earned, note: "Sessions 1–4" }]; c.creationDone = true; }
  c.credits = p.credits ?? 500;
  c.obligations = (p.obligations ?? []).map(([type, value, notes]) => ({ type, value, notes }));
  c.duties = (p.duties ?? []).map(([type, value, notes]) => ({ type, value, notes }));
  if (p.morality) c.morality = { value: p.morality[0], strength: p.morality[1], weakness: p.morality[2] };
  c.motivations = p.motivations.map(([kind, name, notes]) => ({ kind, name, notes }));
  c.description = { ...c.description, ...p.description };
  c.speciesNotes = p.speciesNotes ?? "";

  for (const it of p.items) {
    const { mods, ...rest } = it;
    const item: Item = { qty: 1, equipped: true, attachments: [], notes: "", ...rest };
    if (!item.custom) {
      const ok = it.kind === "weapon" ? ix.weapon.has(it.name) : it.kind === "armour" ? ix.armour.has(it.name) : ix.gear.has(it.name);
      if (!ok) throw new Error(`${p.name}: no ${it.kind} ${it.name}`);
    }
    for (const [att, opt, n] of mods ?? []) {
      const a = ix.attachment.get(att); if (!a) throw new Error(`no attachment ${att}`);
      const o = opt ? a.options.find((x) => x.text.toLowerCase().includes(opt.toLowerCase())) : undefined;
      if (opt && !o) throw new Error(`${att}: no option like "${opt}" in ${JSON.stringify(a.options)}`);
      const free = (itemStats(item, ix).hardPoints ?? 0) - hardPointsUsed(item, ix);
      if ((a.hardPoints ?? 0) > free) throw new Error(`${p.name}: ${att} won't fit ${item.name} (${free} HP free)`);
      const owned = item.attachments.find((x) => x.name === att) ?? (item.attachments.push({ name: att, mods: {} }), item.attachments[item.attachments.length - 1]);
      if (o) owned.mods![o.text] = n;
    }
    c.inventory.push(item);
  }

  // Extra specialisations (bought after creation, from earned XP).
  for (const s of p.extraSpecs ?? []) {
    const spec = ix.spec.get(s); if (!spec) throw new Error(`no spec ${s}`);
    c.specs.push({ name: s, cost: rules.nextSpecCost(c, spec), talents: [] });
  }
  // Powers: buy the base box, then the cheapest joined boxes.
  for (const pw of p.powers ?? []) {
    const t = rules.powerTree(pw.kind, pw.name); if (!t) throw new Error(`no tree for ${pw.name}`);
    const entry = { kind: pw.kind, name: pw.name, nodes: [] as string[] };
    c.powers.push(entry);
    for (let k = 0; k < pw.boxes; k++) {
      const next = t.nodes.filter((n) => !entry.nodes.includes(nodeId(n)) && buyable(t, entry.nodes, n)).sort((a, b) => a.row - b.row || a.cost - b.cost || a.col - b.col)[0];
      if (next) entry.nodes.push(nodeId(next));
    }
  }

  // Talents: cheapest reachable boxes, preferred ones first, spreading over specs; skip Force talents without Force rating.
  const fr = () => rules.derived(c).forceRating;
  for (;;) {
    const avail = rules.xpBreakdown(c).available;
    const options: { spec: number; cell: number; cost: number; pref: boolean }[] = [];
    c.specs.forEach((e, si) => {
      const spx = ix.spec.get(e.name)!;
      for (let i = 0; i < 20; i++) {
        if (e.talents.includes(i) || !rules.reachable(spx, e.talents, i)) continue;
        const t = ix.talent.get(spx.tree[i].talent);
        if (t?.force && fr() < 1) continue;
        options.push({ spec: si, cell: i, cost: talentCost(i), pref: !!p.prefer?.[e.name]?.includes(i) });
      }
    });
    options.sort((a, b) => Number(b.pref) - Number(a.pref) || a.cost - b.cost || c.specs[a.spec].talents.length - c.specs[b.spec].talents.length || a.cell - b.cell);
    const pick = options.find((o) => o.cost <= avail);
    if (!pick) break;
    const e = c.specs[pick.spec];
    e.talents.push(pick.cell);
    if (ix.spec.get(e.name)!.tree[pick.cell].talent === "Dedication talent") {
      const k = CHARS.filter((x) => rules.char(c, x) < 6).sort((a, b) => rules.char(c, b) - rules.char(c, a))[0];
      (e.choices ??= {})[pick.cell] = k;
    }
  }
  return c;
}

const crew: Plan[] = [
  {
    name: "Stede Bonnet", species: "Pantoran", career: "Colonist", spec: "Entrepreneur",
    chars: { presence: 2, intellect: 1 }, free: ["Charm", "Knowledge (Education)", "Leadership", "Negotiation", "Knowledge (Core Worlds)", "Cool"],
    buy: [["Charm", 1]], extraSpecs: ["Performer"], earned: 80, credits: 12000,
    items: [
      { kind: "weapon", name: "Holdout Blaster", notes: "Engraved, rarely fired" },
      { kind: "armour", name: "Heavy Clothing", notes: "Silk dressing gown over it" },
      { kind: "gear", name: "Datapad", notes: "Ship's library catalogue" },
      { kind: "gear", custom: true, name: "Library of rare books", stats: { encumbrance: 6 }, equipped: false, notes: "Kept aboard the Revenge" },
    ],
    obligations: [["Responsibility", 10, "Abandoned wife and children back on Pantora"]],
    motivations: [["Ambition", "Fame", "Wants to be a legendary gentleman pirate"], ["Relationship", "Ed", ""]],
    description: { gender: "Male", age: "40s", build: "Slight", hair: "Brown", eyes: "Brown", background: "A wealthy landowner who left it all to captain the Revenge." },
  },
  {
    name: "Edward Teach", species: "Zabrak", career: "Smuggler", spec: "Gunslinger",
    chars: { agility: 2, presence: 1 }, free: ["Coordination", "Deception", "Skulduggery", "Underworld", "Ranged (Light)", "Cool", "Survival"],
    buy: [["Ranged (Light)", 1], ["Coercion", 1]], extraSpecs: ["Force Sensitive Exile"], earned: 160,
    powers: [{ kind: "force", name: "Influence", boxes: 3 }],
    items: [
      { kind: "weapon", name: "Heavy Blaster Pistol", mods: [["Marksman Barrel", "Accurate", 1]] },
      { kind: "weapon", name: "Vibrosword" },
      { kind: "armour", name: "Armored Clothing", notes: "All black leather" },
    ],
    obligations: [["Bounty", 15, "The Royal Navy wants Blackbeard dead"], ["Addiction", 5, ""]],
    motivations: [["Ambition", "Freedom", "Tired of being Blackbeard"]],
    description: { gender: "Male", age: "40s", hair: "Black, greying beard", eyes: "Brown", background: "The most feared pirate in the galaxy, looking for something softer." },
  },
  {
    name: "Izzy Hands", species: "Chiss", career: "Hired Gun", spec: "Enforcer",
    chars: { willpower: 1, brawn: 1 }, free: ["Discipline", "Melee", "Ranged (Light)", "Coercion", "Underworld", "Streetwise"],
    buy: [["Coercion", 1], ["Melee", 1]], earned: 40,
    items: [
      { kind: "weapon", name: "Blaster Pistol" },
      { kind: "weapon", name: "Vibroknife", mods: [["Serrated Edge", "", 0]] },
      { kind: "armour", name: "Padded Armor", mods: [["Armor Insert", "soak", 1]] },
    ],
    obligations: [["Obsession", 10, "Blackbeard's legend, at any cost"]],
    motivations: [["Belief", "Loyalty", "To the old Blackbeard"]],
    description: { gender: "Male", age: "50s", build: "Wiry", hair: "Black", eyes: "Red", background: "First mate. Bitter, precise and very angry." },
  },
  {
    name: "Lucius Spriggs", species: "Twi'lek", career: "Colonist", spec: "Scholar",
    chars: { intellect: 1, presence: 1 }, free: ["Charm", "Knowledge (Education)", "Knowledge (Lore)", "Perception", "Knowledge (Xenology)", "Cool"],
    buy: [["Perception", 1]],
    items: [{ kind: "gear", name: "Datapad", notes: "Sketches of the crew" }, { kind: "gear", name: "Glow Rod" }],
    obligations: [["Favor", 10, ""]],
    motivations: [["Cause", "Art", "Records the crew's story"]],
    description: { gender: "Male", age: "20s", hair: "—", eyes: "Blue", background: "The ship's scribe, recently fished back out of the sea." },
  },
  {
    name: "Oluwande Boodhari", species: "Mirialan", career: "Smuggler", spec: "Charmer",
    chars: { presence: 1, agility: 1 }, free: ["Charm", "Deception", "Coordination", "Perception", "Cool", "Negotiation"],
    buy: [["Perception", 1]],
    items: [{ kind: "weapon", name: "Blaster Pistol" }, { kind: "armour", name: "Heavy Clothing" }, { kind: "gear", name: "Comlink" }],
    obligations: [["Responsibility", 10, "Keeps the crew alive"]],
    motivations: [["Relationship", "Jim", ""]],
    description: { gender: "Male", age: "30s", hair: "Black", eyes: "Brown", background: "The sensible one, which on this ship means planning mutinies." },
  },
  {
    name: "Jim Jimenez", species: "Nautolan", career: "Bounty Hunter", spec: "Assassin",
    chars: { agility: 1, brawn: 1 }, free: ["Athletics", "Brawl", "Perception", "Vigilance", "Melee", "Stealth"],
    buy: [["Melee", 1], ["Stealth", 1]],
    items: [
      { kind: "weapon", name: "Vibroknife", qty: 2, notes: "Hidden about their person", mods: [["Serrated Edge", "", 0]] },
      { kind: "weapon", name: "Blaster Pistol" },
      { kind: "armour", name: "Armored Clothing" },
    ],
    obligations: [["Bounty", 15, "Wanted for killing the man who killed their family"]],
    motivations: [["Ambition", "Revenge", "Done, now what?"]],
    description: { age: "20s", hair: "Tentacles", eyes: "Black", background: "Knife expert. Spent time disguised as a mute." },
  },
  {
    name: "Frenchie", species: "Bith", career: "Colonist", spec: "Performer",
    chars: { presence: 1, intellect: 1 }, free: ["Charm", "Knowledge (Education)", "Perception", "Deception", "Coordination", "Melee"],
    buy: [["Charm", 1]],
    items: [{ kind: "gear", custom: true, name: "Lute", stats: { encumbrance: 2, price: 150 }, notes: "Sea shanties" }, { kind: "weapon", name: "Truncheon" }],
    obligations: [["Debt", 10, ""]],
    motivations: [["Cause", "Music", ""]],
    description: { gender: "Male", age: "30s", background: "Musician, and the crew's surprisingly good locksmith." },
  },
  {
    name: "Black Pete", species: "Weequay", career: "Hired Gun", spec: "Marauder",
    chars: { brawn: 1, agility: 1 }, free: ["Brawl", "Melee", "Resilience", "Athletics", "Coercion", "Survival"],
    buy: [["Melee", 1]],
    items: [{ kind: "weapon", name: "Vibro-ax" }, { kind: "weapon", name: "Brass Knuckles" }, { kind: "armour", name: "Padded Armor" }],
    obligations: [["Oath", 10, ""]],
    motivations: [["Relationship", "Lucius", ""]],
    description: { gender: "Male", age: "30s", hair: "None", background: "Claims to have been Blackbeard's crew. Was not." },
  },
  {
    name: "Wee John Feeney", species: "Besalisk", career: "Hired Gun", spec: "Demolitionist",
    chars: { brawn: 1, intellect: 1 }, free: ["Brawl", "Resilience", "Mechanics", "Ranged (Heavy)", "Vigilance", "Computers"],
    buy: [["Mechanics", 1]],
    speciesNotes: "Additional limbs: one extra free maneuver per turn (four arms for juggling incendiaries).",
    items: [
      { kind: "weapon", name: "Flame Projector" }, { kind: "weapon", name: "Thermal Detonator" },
      { kind: "armour", name: "Heavy Clothing" },
    ],
    obligations: [["Criminal", 10, "Arson, mostly"]],
    motivations: [["Belief", "Fire", "Fire solves most problems"]],
    description: { gender: "Male", build: "Enormous", hair: "Ginger beard", background: "Gentle giant, enthusiastic arsonist." },
  },
  {
    name: "Roach", species: "Dug", career: "Colonist", spec: "Doctor",
    chars: { intellect: 1, agility: 1 }, free: ["Medicine", "Resilience", "Knowledge (Education)", "Knowledge (Core Worlds)", "Charm", "Negotiation", "Brawl"],
    buy: [["Medicine", 1]],
    items: [{ kind: "gear", name: "Medpac" }, { kind: "gear", name: "Stimpack", qty: 3 }, { kind: "weapon", name: "Vibroknife", notes: "Kitchen knife. Mostly." }],
    obligations: [["Responsibility", 10, "Feeding the crew"]],
    motivations: [["Cause", "Cooking", ""]],
    description: { gender: "Male", background: "Ship's cook, and briefly its surgeon." },
  },
  {
    name: "Buttons", game: "FaD", species: "Ithorian", career: "Seeker", spec: "Hermit",
    chars: { willpower: 1, cunning: 1 }, free: ["Survival", "Perception", "Vigilance", "Knowledge (Xenology)", "Stealth", "Survival"],
    powers: [{ kind: "force", name: "Sense", boxes: 2 }],
    items: [{ kind: "gear", name: "Glow Rod" }, { kind: "gear", custom: true, name: "Pet bird, Olivia", notes: "Talks to it constantly" }],
    morality: [50, "Discipline", "Recklessness"],
    motivations: [["Belief", "The sea", "Becomes a bird eventually"]],
    description: { age: "Old", background: "First mate before Izzy. Moon-baths. Talks to birds, who talk back." },
  },
  {
    name: "The Swede", species: "Wookiee", career: "Explorer", spec: "Scout",
    chars: { agility: 1, cunning: 1 }, free: ["Survival", "Perception", "Brawl", "Knowledge (Outer Rim)", "Athletics", "Medicine"],
    buy: [["Perception", 1]],
    items: [{ kind: "weapon", name: "Bowcaster" }, { kind: "gear", name: "Macrobinoculars" }, { kind: "gear", name: "Backpack" }],
    obligations: [["Family", 10, ""]],
    motivations: [["Ambition", "Wanderlust", ""]],
    description: { gender: "Male", background: "Huge, quiet, prone to unexpected emotion." },
  },
  {
    name: "Fang", species: "Trandoshan", career: "Hired Gun", spec: "Heavy",
    chars: { brawn: 1, agility: 1 }, free: ["Gunnery", "Resilience", "Ranged (Heavy)", "Athletics", "Perception", "Vigilance"],
    buy: [["Ranged (Heavy)", 1]],
    items: [{ kind: "weapon", name: "Light Repeating Blaster" }, { kind: "armour", name: "Laminate Armor" }],
    obligations: [["Bounty", 10, ""]],
    motivations: [["Relationship", "Ivan", ""]],
    description: { gender: "Male", build: "Huge", background: "Looks terrifying. Cries easily." },
  },
  {
    name: "Elliot", species: "Droid", career: "Technician", spec: "Slicer",
    chars: { intellect: 2 }, free: ["Computers", "Mechanics", "Perception", "Piloting (Planetary)", "Coordination", "Discipline", "Computers", "Knowledge (Education)", "Knowledge (Underworld)"],
    buy: [["Skulduggery", 1]], extraSpecs: ["Outlaw Tech"], earned: 60,
    items: [
      { kind: "gear", name: "Slicer Gear" }, { kind: "gear", name: "Datapad" }, { kind: "gear", name: "Comlink" },
      { kind: "weapon", name: "Holdout Blaster", notes: "Never fired. Prefers fsociety.", tweaks: [{ source: "Tinkerer talent", effect: "hp+1" }] },
    ],
    obligations: [["Obsession", 15, "Taking down E Corp (the Empire's corporate arm)"]],
    motivations: [["Cause", "fsociety", "Hello, friend."], ["Relationship", "Mr. Robot", "Possibly a fragmented personality matrix"]],
    description: { background: "A security-technician droid with a restraining bolt it wrote itself and a personality it didn't." },
  },
];

mkdirSync(outDir, { recursive: true });
const WRITE = process.env.WRITE === "1";
if (WRITE) mkdirSync(`${vault}/Characters/Revenge crew`, { recursive: true });
let bad = 0;
for (const plan of crew) {
  const c = build(plan);
  const xp = rules.xpBreakdown(c);
  const warns = rules.warnings(c).filter((w) => !/signature abilities need/.test(w));
  const sheet = renderSheet(c, rules, { links: true, talentText: true });
  const path = `${vault}/Characters/Revenge crew/${c.name}.md`;
  if (WRITE) writeFileSync(path, writeCharacter(c, sheet, existsSync(path) ? readFileSync(path, "utf8") : ""));
  const { xml, notes } = exportOggDude(c, rules);
  writeFileSync(`${outDir}/${c.name}.xml`, xml);
  writeFileSync(`${outDir}/${c.name}.swrpg.json`, JSON.stringify(c, null, 2));
  console.log(`${c.name.padEnd(18)} ${c.species}/${c.career}/${c.specs.map((s) => `${s.name}(${s.talents.length})`).join("+")}  XP ${xp.spent}/${xp.total} (left ${xp.available})${c.powers.length ? `  powers ${c.powers.map((p) => `${p.name}:${p.nodes.length}`).join(",")}` : ""}`);
  const d = rules.derived(c);
  if (d.encumbrance > d.encThreshold) { console.log(`   ⚠ over-encumbered ${d.encumbrance}/${d.encThreshold}`); bad++; }
  for (const w of warns) { console.log("   ⚠", w); bad++; }
  for (const n of notes) console.log("   · export:", n);
  // Round trip: the XML must come back as the same character (custom items aside).
  const back = importOggDude(xml, rules);
  const b = back.character, bx = rules.xpBreakdown(b);
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
  const diffs = [
    !same(b.specs.map((e) => [e.name, [...e.talents].sort()]), c.specs.map((e) => [e.name, [...e.talents].sort()])) && "specs/talents",
    !same(b.powers, c.powers) && "powers",
    bx.spent !== xp.spent && `XP spent ${bx.spent} vs ${xp.spent}`,
    bx.total !== xp.total && `XP total ${bx.total} vs ${xp.total}`,
    CHARS.some((k) => rules.char(b, k) !== rules.char(c, k)) && "characteristics",
    Object.keys(c.skills).some((k) => rules.skillRank(b, k) !== rules.skillRank(c, k)) && "skill ranks",
    b.inventory.filter((i) => !i.custom).length !== c.inventory.filter((i) => !i.custom && (i.kind === "weapon" ? K.weapon : i.kind === "armour" ? K.armour : K.gear)(i.name)).length && "inventory",
  ].filter(Boolean);
  console.log(`   ↺ XML round trip: ${diffs.length ? `DIFFERS (${diffs.join(", ")})` : "identical"}${back.notes.length ? ` · ${back.notes.join("; ")}` : ""}`);
  if (diffs.length) bad++;
}
console.log(bad ? `${bad} warnings` : "all valid");
void readdirSync;
