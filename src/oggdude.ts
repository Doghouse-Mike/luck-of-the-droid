// OggDude's Character Generator character XML: import and export. RPG Sessions imports this format too.
// Structure learned from real exported characters (2015-2017) and open-source importers; there is no published schema.
import { CHARS, CharKey } from "./compendium";
import { Character, Item, newCharacter } from "./model";
import { Rules, specCostFor } from "./rules";
import KEYS from "./oggdude-keys.json";

type KeyMaps = {
  talents: Record<string, string>; specs: Record<string, string>; species: Record<string, string>; careers: Record<string, string>;
  forcePowers: Record<string, string>; signatures: Record<string, string>; weapons: Record<string, string>; armour: Record<string, string>;
  gear: Record<string, string>; attachments: Record<string, string>; specTrees: Record<string, string[]>;
  forceAbilityNames: Record<string, string>; sigNodeNames: Record<string, string>;
};
const K = KEYS as unknown as KeyMaps;
const reverse = (m: Record<string, string>) => { const r: Record<string, string> = {}; for (const [k, v] of Object.entries(m)) r[v] ??= k; return r; };

const CHAR_KEY: Record<string, CharKey> = { BR: "brawn", AG: "agility", INT: "intellect", CUN: "cunning", WIL: "willpower", PR: "presence" };
const CHAR_OGG: Record<CharKey, [string, string]> = {
  brawn: ["BR", "Brawn"], agility: ["AG", "Agility"], intellect: ["INT", "Intellect"],
  cunning: ["CUN", "Cunning"], willpower: ["WIL", "Willpower"], presence: ["PR", "Presence"],
};
/** OggDude skill key -> vault skill note. */
export const SKILL_KEYS: Record<string, string> = {
  ASTRO: "Astrogation (Int)", ATHL: "Athletics (Br)", BRAWL: "Brawl (Br)", CHARM: "Charm (Pr)", COERC: "Coercion (Will)",
  COMP: "Computers (Int)", COOL: "Cool (Pr)", COORD: "Coordination (Ag)", CORE: "Core Worlds (Int)", DECEP: "Deception (Cun)",
  DISC: "Discipline (Will)", EDU: "Education (Int)", GUNN: "Gunnery (Ag)", LEAD: "Leadership (Pr)", LORE: "Lore (Int)",
  LTSABER: "Lightsaber (Br)", MECH: "Mechanics (Int)", MED: "Medicine (Int)", MELEE: "Melee (Br)", NEG: "Negotiation (Pr)",
  OUT: "Outer Rim (Int)", PERC: "Perception (Cun)", PILOTPL: "Piloting - Planetary (Ag)", PILOTSP: "Piloting - Space (Ag)",
  RANGHVY: "Ranged - Heavy (Ag)", RANGLT: "Ranged - Light (Ag)", RESIL: "Resilience (Br)", SKUL: "Skulduggery (Cun)",
  STEAL: "Stealth (Ag)", SURV: "Survival (Cun)", SW: "Streetwise (Cun)", UND: "Underworld (Int)", VIGIL: "Vigilance (Will)",
  WARF: "Warfare (Int)", XEN: "Xenology (Int)",
};

// ---------- a very small XML reader (enough for OggDude's plain element files; works without a DOM) ----------
export interface XNode { tag: string; children: XNode[]; text: string; }
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
  e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m);
export function parseXml(src: string): XNode {
  const root: XNode = { tag: "#root", children: [], text: "" };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:.-]+)([^>]*?)(\/?)>|([^<]+)/g;
  for (const m of src.matchAll(re)) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[3]) {
      if (m[2]) { if (stack.length > 1) stack.pop(); }
      else {
        const n: XNode = { tag: m[3], children: [], text: "" };
        top.children.push(n);
        if (!m[5]) stack.push(n);
      }
    } else if (m[6]) top.text += decode(m[6]);
  }
  return root;
}
const kid = (n: XNode | undefined, tag: string) => n?.children.find((c) => c.tag === tag);
const kids = (n: XNode | undefined, tag: string) => n?.children.filter((c) => c.tag === tag) ?? [];
const txt = (n: XNode | undefined, tag: string) => kid(n, tag)?.text.trim() ?? "";
const int = (n: XNode | undefined, tag: string) => Number(txt(n, tag)) || 0;
const yes = (n: XNode | undefined, tag: string) => txt(n, tag).toLowerCase() === "true";
/** Sum of a Rank block's counters, skipping NonCareerRanks (a price flag, not extra ranks). */
const rankSum = (rank: XNode | undefined, only?: string[]) =>
  (rank?.children ?? []).filter((c) => c.tag !== "NonCareerRanks" && (!only || only.includes(c.tag))).reduce((a, c) => a + (Number(c.text) || 0), 0);

// ---------- import ----------
export function importOggDude(xml: string, rules: Rules): { character: Character; notes: string[] } {
  const doc = kid(parseXml(xml), "Character");
  if (!doc) throw new Error("Not an OggDude character file (no <Character> root).");
  const notes: string[] = [];
  const ix = rules.ix;
  const desc = kid(doc, "Description");
  const c = newCharacter(txt(desc, "CharName") || txt(doc, "Name") || "Imported character");
  c.player = txt(desc, "PlayerName");
  for (const [k, tag] of [["gender", "Gender"], ["age", "Age"], ["height", "Height"], ["build", "Build"], ["hair", "Hair"], ["eyes", "Eyes"], ["features", "OtherFeatures"]] as const)
    c.description[k] = txt(desc, tag);
  c.description.background = txt(doc, "Story");
  c.credits = int(doc, "Credits");

  const spKey = txt(kid(doc, "Species"), "SpeciesKey");
  c.species = K.species[spKey] ?? "";
  if (!c.species) notes.push(`Species ${spKey} isn't in the vault.`);
  const subKey = txt(kid(doc, "Species"), "SubSpeciesKey");
  const opts = kids(kid(kid(doc, "Species"), "SelectedOptions"), "CharOption").map((o) => txt(o, "OptionKey")).filter(Boolean);
  if (subKey || opts.length) c.speciesNotes = `OggDude species options: ${[subKey, ...opts].filter(Boolean).join(", ")}`;

  const careerKey = txt(kid(doc, "Career"), "CareerKey");
  c.career = K.careers[careerKey] ?? "";
  if (!c.career) notes.push(`Career ${careerKey} isn't in the vault.`);
  const sp = rules.species(c);

  // Characteristics: species base lives in SpeciesRanks; XP buys in PurchasedRanks; the rest are bonuses.
  for (const ch of kids(kid(doc, "Characteristics"), "CharCharacteristic")) {
    const k = CHAR_KEY[txt(ch, "Key")]; if (!k) continue;
    const rank = kid(ch, "Rank");
    c.charBuys[k] = int(rank, "PurchasedRanks");
    const other = int(rank, "CyberRanks") + int(rank, "ItemRanks") + int(rank, "AttachRanks") + int(rank, "GrantRanks");
    if (other) c.charBonus[k] = other;
    const base = int(rank, "SpeciesRanks") + int(rank, "StartingRanks");
    if (sp && base && base !== sp.chars[k]) notes.push(`${k}: OggDude species base ${base}, vault says ${sp.chars[k]}.`);
  }

  // Skills
  for (const s of kids(kid(doc, "Skills"), "CharSkill")) {
    const key = txt(s, "Key"), name = SKILL_KEYS[key];
    const rank = kid(s, "Rank");
    const free = int(rank, "CareerRanks") + int(rank, "SpeciesRanks") + int(rank, "StartingRanks") + int(rank, "TalentRanks") + int(rank, "GrantRanks");
    const bought = int(rank, "PurchasedRanks");
    if (!free && !bought) continue;
    if (!name) { notes.push(`Skill ${key} has no vault equivalent (ranks ${free + bought}).`); continue; }
    c.skills[name] = { free, bought };
  }
  c.speciesFreeRanks = sp?.freeRanks.length ?? 0;
  c.freeCareerRanks = kids(kid(kid(doc, "Career"), "CareerSkills"), "Key").length || 4;
  c.freeSpecRanks = kids(kid(kid(doc, "Career"), "CareerSpecSkills"), "Key").length || 2;

  // Specialisations, by tree position. Starting one first, then in file order.
  const specs = kids(kid(doc, "Specializations"), "CharSpecialization");
  specs.sort((a, b) => Number(yes(b, "isStartingSpec")) - Number(yes(a, "isStartingSpec")));
  specs.forEach((s, n) => {
    const key = txt(s, "Key"), name = K.specs[key];
    if (!name) { notes.push(`Specialisation ${txt(s, "Name") || key} isn't in the vault — its talents were skipped.`); return; }
    const talents: number[] = [];
    const choices: Record<number, string> = {};
    for (const t of kids(kid(s, "Talents"), "CharTalent")) {
      if (!yes(t, "Purchased")) continue;
      const i = int(t, "Row") * 4 + int(t, "Col");
      talents.push(i);
      const bc = kid(kid(t, "BonusChars"), "BonusChar");
      if (bc) choices[i] = CHAR_KEY[txt(bc, "CharKey")] ?? "";
    }
    c.specs.push({ name, cost: n === 0 ? 0 : specCostFor(c.specs.length + 1, yes(s, "isCareerSpec")), talents, ...(Object.keys(choices).length ? { choices } : {}) });
  });
  // Skills OggDude marks as career that our career/spec data doesn't: keep them as extra career skills.
  for (const s of kids(kid(doc, "Skills"), "CharSkill")) {
    const name = SKILL_KEYS[txt(s, "Key")];
    if (name && yes(s, "isCareer") && !rules.careerSkills(c).has(name)) c.extraCareerSkills.push(name);
  }

  // Force powers & signature abilities: one purchase per bought box.
  // With tree data the bought boxes map by (row, col); without it they become hand-priced purchases.
  const powerImport = (kind: "force" | "signature", group: string, tag: string, nodeGroup: string, nodeTag: string, keyMap: Record<string, string>, nodeNames: Record<string, string>) => {
    for (const p of kids(kid(doc, group), tag)) {
      const bought = kids(kid(p, nodeGroup), nodeTag).filter((a) => yes(a, "Purchased"));
      if (!bought.length) continue;
      const name = keyMap[txt(p, "Key")] ?? (kind === "force" ? ix.forcePower : ix.signature).get(txt(p, "Name"))?.name ?? (txt(p, "Name") || txt(p, "Key"));
      const tree = rules.powerTree(kind, name);
      if (tree) {
        const nodes = bought.map((a) => tree.nodes.find((n) => n.row === int(a, "Row") && int(a, "Col") >= n.col && int(a, "Col") < n.col + n.span)).filter((n) => !!n).map((n) => `${n.row},${n.col}`);
        c.powers.push({ kind, name, nodes: [...new Set(nodes)] });
      } else for (const a of bought) c.purchases.push({ kind, name, detail: nodeNames[txt(a, "Key")] ?? txt(a, "Key"), cost: int(a, "Cost") });
    }
  };
  powerImport("force", "ForcePowers", "CharForcePower", "ForceAbilities", "CharForceAbility", K.forcePowers, K.forceAbilityNames);
  powerImport("signature", "SigAbilities", "CharSigAbility", "SigAbilityNodes", "CharSigAbilityNode", K.signatures, K.sigNodeNames);

  // Experience: SpeciesRanks = species XP, StartingRanks = creation bonuses, PurchasedRanks = earned in play.
  const xr = kid(kid(doc, "Experience"), "ExperienceRanks");
  const speciesXp = int(xr, "SpeciesRanks");
  c.xpStart = sp && speciesXp === sp.xp ? null : speciesXp;
  const startBonus = rankSum(xr) - speciesXp - int(xr, "PurchasedRanks");
  if (startBonus) c.xpBonus.push({ label: "Starting bonus (from OggDude)", amount: startBonus });
  if (int(xr, "PurchasedRanks")) c.xpLog.push({ date: "", amount: int(xr, "PurchasedRanks"), note: "Earned XP (imported from OggDude)" });
  const used = int(kid(doc, "Experience"), "UsedExperience");

  // Obligation, Duty, Morality, Motivations
  for (const o of kids(kid(doc, "Obligations"), "CharObligation")) c.obligations.push({ type: txt(o, "Name") || txt(o, "ObKey"), value: int(o, "Size"), notes: txt(o, "Notes") });
  for (const o of kids(kid(doc, "Duties"), "CharDuty")) c.duties.push({ type: txt(o, "Name") || txt(o, "DutKey"), value: int(o, "Size"), notes: txt(o, "Notes") });
  const mor = kid(doc, "Morality");
  if (mor && (kids(kid(mor, "MoralityPairs"), "MoralityPair").length || txt(kid(mor, "Options"), "Option") !== "None" && txt(mor, "MoralityValue"))) {
    const pair = kid(kid(mor, "MoralityPairs"), "MoralityPair");
    c.morality = { value: int(mor, "MoralityValue") || 50, strength: txt(pair, "StrengthKey"), weakness: txt(pair, "WeaknessKey") };
  }
  for (const m of kids(kid(doc, "Motivations"), "CharMotivation")) {
    if (!txt(m, "Name") && !txt(m, "Notes") && !txt(m, "MotiveKey")) continue;
    c.motivations.push({ kind: txt(m, "Name") || txt(m, "MotiveKey"), name: txt(m, "SpecMotiveKey"), notes: txt(m, "Notes") });
  }

  // Equipment
  const items: [string, Item["kind"], string, Record<string, string>][] = [
    ["Weapons", "weapon", "CharWeapon", K.weapons], ["Armor", "armour", "CharArmor", K.armour], ["Gear", "gear", "CharGear", K.gear],
  ];
  for (const [group, kind, tag, map] of items) {
    for (const it of kids(kid(doc, group), tag)) {
      const key = txt(it, "ItemKey");
      if (!key) continue; // unarmed and similar innate entries
      const name = map[key];
      const attachments = kids(kid(it, "PurchasedAttachments"), "CharItemAttachment").map((a) => ({ name: K.attachments[txt(a, "AttachKey")] ?? txt(a, "AttachKey") }));
      const base = { qty: int(it, "Count") || 1, equipped: yes(it, "Equipped") || yes(it, "Held"), attachments, notes: txt(it, "Notes") };
      if (name) c.inventory.push({ kind, name, ...base });
      else { c.inventory.push({ kind, custom: true, name: txt(it, "Rename") || key, ...base, notes: [`OggDude item ${key}`, base.notes].filter(Boolean).join(" — ") }); notes.push(`Item ${key} isn't in the vault — added as a custom item.`); }
    }
  }

  c.creationDone = int(xr, "PurchasedRanks") > 0;
  const spent = rules.xpBreakdown(c).spent;
  if (used && used !== spent) notes.push(`OggDude says ${used} XP spent; the builder counts ${spent}. Check Force powers, signature abilities and specialisation costs.`);
  return { character: c, notes };
}

// ---------- export ----------
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const guid = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : "00000000-0000-4000-8000-000000000000");

export function exportOggDude(c: Character, rules: Rules): { xml: string; notes: string[] } {
  const notes: string[] = [];
  const ix = rules.ix;
  const out: string[] = [];
  const el = (depth: number, tag: string, value: string | number | boolean) => out.push(`${"  ".repeat(depth)}<${tag}>${esc(String(value))}</${tag}>`);
  const open = (depth: number, tag: string) => out.push(`${"  ".repeat(depth)}<${tag}>`);
  const close = (depth: number, tag: string) => out.push(`${"  ".repeat(depth)}</${tag}>`);
  const rank = (depth: number, r: Partial<Record<string, number>>) => {
    open(depth, "Rank");
    for (const k of ["StartingRanks", "SpeciesRanks", "CareerRanks", "TalentRanks", "PurchasedRanks", "CyberRanks", "NonCareerRanks"]) el(depth + 1, k, r[k] ?? 0);
    close(depth, "Rank");
  };
  const rev = { specs: reverse(K.specs), species: reverse(K.species), careers: reverse(K.careers), forcePowers: reverse(K.forcePowers), signatures: reverse(K.signatures), weapons: reverse(K.weapons), armour: reverse(K.armour), gear: reverse(K.gear), attachments: reverse(K.attachments) };
  const sp = rules.species(c);

  out.push(`<?xml version="1.0" encoding="utf-8"?>`);
  out.push(`<Character xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">`);
  el(1, "Name", c.name);
  el(1, "Key", guid());
  open(1, "Description");
  el(2, "CharName", c.name); el(2, "PlayerName", c.player);
  el(2, "Gender", c.description.gender); el(2, "Age", c.description.age); el(2, "Height", c.description.height);
  el(2, "Build", c.description.build); el(2, "Hair", c.description.hair); el(2, "Eyes", c.description.eyes);
  el(2, "OtherFeatures", c.description.features);
  close(1, "Description");

  open(1, "Characteristics");
  for (const k of CHARS) {
    const [key, name] = CHAR_OGG[k];
    open(2, "CharCharacteristic"); el(3, "Key", key); el(3, "Name", name);
    rank(3, { SpeciesRanks: rules.baseChar(c, k), PurchasedRanks: c.charBuys[k] ?? 0, TalentRanks: rules.dedication(c, k), CyberRanks: c.charBonus[k] ?? 0 });
    close(2, "CharCharacteristic");
  }
  close(1, "Characteristics");

  open(1, "Motivations");
  c.motivations.forEach((m, i) => { open(2, "CharMotivation"); el(3, "Key", i); el(3, "Name", m.kind); el(3, "Notes", [m.name, m.notes].filter(Boolean).join(" — ")); close(2, "CharMotivation"); });
  close(1, "Motivations");

  open(1, "Specializations");
  c.specs.forEach((e, n) => {
    const key = rev.specs[e.name];
    if (!key) { notes.push(`${e.name} has no OggDude equivalent (homebrew/reSpec) — left out.`); return; }
    const tree = K.specTrees[key] ?? [];
    open(2, "CharSpecialization");
    el(3, "Key", key); el(3, "Name", e.name);
    el(3, "isStartingSpec", n === 0);
    el(3, "isCareerSpec", !!ix.spec.get(e.name) && rules.isInCareer(c, ix.spec.get(e.name)!));
    open(3, "Talents");
    for (let i = 0; i < 20; i++) {
      open(4, "CharTalent");
      el(5, "Key", tree[i] ?? ""); el(5, "Col", i % 4); el(5, "Row", Math.floor(i / 4));
      el(5, "Purchased", e.talents.includes(i));
      const choice = e.choices?.[i] as CharKey | undefined;
      if (e.talents.includes(i) && choice && CHAR_OGG[choice]) {
        open(5, "BonusChars"); open(6, "BonusChar"); el(7, "CharKey", CHAR_OGG[choice][0]); el(7, "Bonus", 1); close(6, "BonusChar"); close(5, "BonusChars");
      }
      close(4, "CharTalent");
    }
    close(3, "Talents");
    close(2, "CharSpecialization");
  });
  close(1, "Specializations");

  // Force powers & signature abilities: every box of the tree, with the bought ones ticked (as OggDude writes them).
  const powerExport = (kind: "force" | "signature", group: string, tag: string, nodeGroup: string, nodeTag: string, rev: Record<string, string>) => {
    open(1, group);
    for (const p of c.powers.filter((x) => x.kind === kind)) {
      const t = rules.powerTree(kind, p.name);
      const key = t?.key || rev[p.name];
      if (!t || !key) { notes.push(`${p.name} has no OggDude key — left out.`); continue; }
      open(2, tag); el(3, "Key", key); el(3, "Name", p.name);
      open(3, nodeGroup);
      for (const n of t.nodes) {
        open(4, nodeTag); el(5, "Key", n.key); el(5, "Col", n.col); el(5, "Row", n.row); el(5, "Span", n.span); el(5, "Cost", n.cost);
        el(5, "Purchased", p.nodes.includes(`${n.row},${n.col}`)); close(4, nodeTag);
      }
      close(3, nodeGroup); close(2, tag);
    }
    close(1, group);
  };
  powerExport("force", "ForcePowers", "CharForcePower", "ForceAbilities", "CharForceAbility", rev.forcePowers);
  powerExport("signature", "SigAbilities", "CharSigAbility", "SigAbilityNodes", "CharSigAbilityNode", rev.signatures);
  for (const u of c.upgrades ?? []) notes.push(`Upgrade "${u.name}" (${u.cost} XP) and what it grants aren't exported — add them in OggDude/RPG Sessions.`);
  for (const t of c.extraTalents ?? []) notes.push(`${rules.ix.talent.get(t.name)?.display ?? t.name}${t.ranks > 1 ? ` ${t.ranks}` : ""} (from ${t.source || "outside the trees"}) isn't exported — add it in OggDude/RPG Sessions.`);
  for (const p of c.purchases.filter((x) => x.kind !== "other")) notes.push(`${p.name}${p.detail ? ` (${p.detail})` : ""} was priced by hand — add it in OggDude/RPG Sessions.`);

  const careerSkills = rules.careerSkills(c);
  open(1, "Skills");
  for (const [key, name] of Object.entries(SKILL_KEYS)) {
    const e = c.skills[name] ?? {};
    const career = careerSkills.has(name);
    open(2, "CharSkill"); el(3, "Key", key);
    rank(3, { CareerRanks: e.free ?? 0, PurchasedRanks: e.bought ?? 0, NonCareerRanks: career ? 0 : e.bought ?? 0 });
    el(3, "isCareer", career);
    close(2, "CharSkill");
  }
  close(1, "Skills");

  open(1, "Obligations");
  c.obligations.forEach((o, i) => { open(2, "CharObligation"); el(3, "Key", i); el(3, "Name", o.type); el(3, "Size", o.value); el(3, "Notes", o.notes); close(2, "CharObligation"); });
  close(1, "Obligations");
  open(1, "Duties");
  c.duties.forEach((o, i) => { open(2, "CharDuty"); el(3, "Key", i); el(3, "Name", o.type); el(3, "Size", o.value); el(3, "Notes", o.notes); close(2, "CharDuty"); });
  close(1, "Duties");

  const xp = rules.xpBreakdown(c);
  open(1, "Experience");
  open(2, "ExperienceRanks");
  el(3, "StartingRanks", c.xpBonus.reduce((a, b) => a + b.amount, 0) + (c.xpStart != null ? c.xpStart - (sp?.xp ?? 0) : 0));
  el(3, "SpeciesRanks", sp?.xp ?? c.xpStart ?? 0);
  el(3, "PurchasedRanks", c.xpLog.reduce((a, b) => a + b.amount, 0));
  close(2, "ExperienceRanks");
  el(2, "UsedExperience", xp.spent);
  close(1, "Experience");

  const speciesKey = rev.species[c.species];
  if (!speciesKey && c.species) notes.push(`Species ${c.species} has no OggDude key.`);
  open(1, "Species"); el(2, "SpeciesKey", speciesKey ?? ""); close(1, "Species");
  const careerKey = rev.careers[c.career];
  if (!careerKey && c.career) notes.push(`Career ${c.career} has no OggDude key.`);
  open(1, "Career"); el(2, "CareerKey", careerKey ?? ""); el(2, "StartingSpecKey", c.specs[0] ? rev.specs[c.specs[0].name] ?? "" : ""); close(1, "Career");

  for (const [group, tag, kind, map] of [["Weapons", "CharWeapon", "weapon", rev.weapons], ["Armor", "CharArmor", "armour", rev.armour], ["Gear", "CharGear", "gear", rev.gear]] as const) {
    open(1, group);
    for (const i of c.inventory.filter((x) => x.kind === kind)) {
      const key = map[i.name];
      if (!key) { notes.push(`${i.name} has no OggDude key — left out.`); continue; }
      open(2, tag); el(3, "ItemKey", key); el(3, "Key", guid()); el(3, "Equipped", i.equipped); el(3, "Count", i.qty);
      if (i.notes) el(3, "Notes", i.notes);
      if (i.custom) { notes.push(`Custom item "${i.name}" isn't exported.`); continue; }
      if (i.tweaks?.length) notes.push(`${i.name}: talent tweaks (${i.tweaks.map((t) => t.effect).join(", ")}) aren't exported — apply them in OggDude/RPG Sessions.`);
      const att = i.attachments.map((a) => rev.attachments[a.name]).filter(Boolean);
      if (i.attachments.some((a) => Object.values(a.mods ?? {}).some(Boolean))) notes.push(`${i.name}: attachment modifications aren't exported.`);
      if (att.length) { open(3, "PurchasedAttachments"); for (const a of att) { open(4, "CharItemAttachment"); el(5, "AttachKey", a); close(4, "CharItemAttachment"); } close(3, "PurchasedAttachments"); }
      close(2, tag);
    }
    close(1, group);
  }

  el(1, "Story", c.description.background);
  el(1, "Credits", c.credits);
  open(1, "Morality"); el(2, "MoralityValue", c.morality?.value ?? 50); close(1, "Morality");
  el(1, "AutoRecalc", true);
  out.push("</Character>");
  return { xml: out.join("\r\n"), notes };
}
