// RPG Sessions has no export. Its character page embeds the character in the server-rendered payload;
// tools/rpgsessions-decode.cjs pulls that out as JSON, and this turns it into a builder character.
// Usage: node build-tests/rpgsessions.mjs <vault> <character.json> [outDir]   (WRITE=1 writes the note into <vault>/Characters)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { buildCompendium, CHARS, CharKey, Index } from "../src/compendium";
import { Character, Item, newCharacter } from "../src/model";
import { Rules } from "../src/rules";
import { renderSheet } from "../src/sheet";
import { writeCharacter } from "../src/store";
import { readVault } from "../tests/vaultfiles";
import { swaText } from "../src/swa";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const strip = (x: unknown) => (typeof x === "string" ? x.replace(/^\[[^\]]*\]\s*/, "") : "");
const norm = (s: string) => s.toLowerCase().replace(/[“”"'’]/g, "").replace(/\(improved\)/, "improved").replace(/[^a-z0-9]+/g, " ").trim();

export function fromRpgSessions(d: Any, rules: Rules): { character: Character; notes: string[] } {
  const ix = rules.ix;
  const notes: string[] = [];
  const c = newCharacter(d.name);
  const detail = (k: string) => (d.details as Any[]).find((x) => strip(x.detail) === k)?.value as string | undefined;

  // Species, career
  const spName = detail("species") ?? "";
  const sp = ix.c.species.find((s) => norm(s.name) === norm(spName));
  if (sp) { c.species = sp.name; c.speciesFreeRanks = sp.freeRanks.length; c.freeCareerRanks = sp.careerFreeRanks ?? 4; c.freeSpecRanks = sp.specFreeRanks ?? 2; }
  else notes.push(`Species "${spName}" isn't in the vault.`);
  const career = ix.c.careers.find((x) => norm(x.name) === norm(detail("career") ?? ""));
  if (career) c.career = career.name; else notes.push(`Career "${detail("career")}" isn't in the vault.`);
  const game = strip(d.configuration?.game_theme?.name ?? "");
  c.game = /rebellion/i.test(game) ? "AoR" : /force and destiny/i.test(game) ? "FaD" : "EotE";

  // Characteristics: what's above the species base was bought.
  for (const ch of d.characteristics as Any[]) {
    const k = strip(ch.characteristic) as CharKey;
    if (!CHARS.includes(k)) continue;
    const buy = ch.value - rules.baseChar(c, k);
    if (buy > 0) c.charBuys[k] = buy;
    if (buy < 0) notes.push(`${k} ${ch.value} is below the species base.`);
  }

  // Talent trees: vault specialisations by name, boxes by (row, column). Other groups become talents outside the trees.
  const talents = new Map((d.talents as Any[]).map((t) => [t.id as string, t]));
  const speciesFree = new Set((sp?.freeTalents ?? []).filter((t) => !t.includes("|")));
  for (const g of [...(d.talent_groups as Any[])].sort((a, b) => a.order_rank - b.order_rank)) {
    const spec = ix.c.specs.find((s) => norm(s.name) === norm(g.name));
    const owned = (g.talent_slots as Any[]).map((s) => ({ s, t: talents.get(s.talent_id) })).filter((x) => x.t?.purchased);
    if (spec) {
      const cost = c.specs.length ? rules.nextSpecCost(c, spec) : 0;
      const cells: number[] = [];
      for (const { s, t } of owned) {
        const i = s.slot_row * 4 + s.slot_column;
        const cell = spec.tree[i];
        if (!cell || norm(cell.label) !== norm(t!.name)) notes.push(`${spec.name} row ${s.slot_row + 1} col ${s.slot_column + 1}: RPG Sessions has "${t!.name}", the vault tree has "${cell?.label}".`);
        cells.push(i);
      }
      c.specs.push({ name: spec.name, cost, talents: cells.sort((a, b) => a - b) });
    } else {
      for (const { t } of owned) {
        const note = ix.c.talents.find((x) => norm(x.display) === norm(t!.name))?.name;
        if (note && speciesFree.has(note) && !t!.xp_cost) continue; // the species already grants it
        if (!note) notes.push(`Talent "${t!.name}" (${g.name}) isn't in the vault; kept as free text.`);
        (c.extraTalents ??= []).push({ name: note ?? t!.name, ranks: 1, cost: t!.xp_cost ?? 0, source: g.name });
      }
    }
  }

  // Skills: RPG Sessions' career flags; free ranks go species → career → specialisation.
  const careerSet = rules.careerSkills(c);
  const careerOwn = new Set(career?.skills ?? []);
  const specBonus = new Set(c.specs[0] ? ix.spec.get(c.specs[0].name)?.bonusSkills ?? [] : []);
  const speciesSkills = (sp?.freeRanks ?? []).map((x) => x.split("|").map((y) => y.trim()));
  let careerFree = c.freeCareerRanks, specFree = c.freeSpecRanks, speciesFreeLeft = speciesSkills.length;
  // Specialisation-skill free ranks first (they're the more restricted), then career-skill ones.
  const skills = (d.skills as Any[]).filter((s) => s.ranks > 0 || s.is_career)
    .sort((a, b) => Number(specBonus.has(ix.findSkill(b.name)?.name ?? "")) - Number(specBonus.has(ix.findSkill(a.name)?.name ?? "")));
  for (const s of skills) {
    const sk = ix.findSkill(s.name) ?? ix.findSkill(s.name.replace(/ - /, " (").replace(/$/, ")"));
    if (!sk) { if (s.ranks) notes.push(`Skill "${s.name}" isn't in the vault.`); continue; }
    if (s.is_career && !careerSet.has(sk.name)) c.extraCareerSkills.push(sk.name);
    if (!s.ranks) continue;
    let free = 0;
    const slot = speciesSkills.findIndex((opts) => opts.includes(sk.name));
    if (slot >= 0 && speciesFreeLeft) { free = 1; speciesSkills.splice(slot, 1); speciesFreeLeft--; }
    else if (specBonus.has(sk.name) && specFree) { free = 1; specFree--; }
    else if (careerOwn.has(sk.name) && careerFree) { free = 1; careerFree--; }
    c.skills[sk.name] = { ...(free ? { free } : {}), ...(s.ranks - free ? { bought: s.ranks - free } : {}) };
  }

  // XP, money, story
  const attr = (k: string) => (d.attributes as Any[]).find((a) => strip(a.attribute) === k)?.value as number | undefined;
  const total = attr("total xp") ?? 0;
  const start = sp?.xp ?? 0;
  if (total > start) c.xpLog.push({ date: "", amount: total - start, note: "Earned in play (from RPG Sessions)" });
  c.credits = attr("money") ?? 0;
  for (const o of d.obligation ?? []) c.obligations.push({ type: o.name, value: o.amount, notes: o.description ?? "" });
  for (const o of d.duty ?? []) c.duties.push({ type: o.name, value: o.amount, notes: o.description ?? "" });
  const mor = (d.morality ?? [])[0];
  if (mor && (mor.strength || mor.weakness || mor.value !== 50 || c.game === "FaD")) c.morality = { value: mor.value, strength: mor.strength ?? "", weakness: mor.weakness ?? "" };
  const motivation = detail("motivation");
  if (motivation) {
    const m = /^#+\s*(\w+)\s*\n+([\s\S]*)$/.exec(motivation.replace(/\r/g, "").trim());
    c.motivations.push({ kind: m?.[1] ?? "Motivation", name: "", notes: (m?.[2] ?? motivation).trim() });
  }
  c.description.background = (detail("background") ?? "").replace(/\r/g, "");
  c.description.features = (detail("notable features") ?? "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n");
  for (const k of ["gender", "age", "height", "build", "hair", "eyes"] as const) { const v = detail(k); if (v) c.description[k] = v; }
  if (typeof d.image_url === "string" && /^https?:/.test(d.image_url)) c.portrait = d.image_url;

  // Gear: vault items by name; the rest become custom items with RPG Sessions' stats.
  const skillName = new Map((d.skills as Any[]).map((s) => [s.id as string, s.name as string]));
  const desc = (x: Any) => {
    let t = String(x.description ?? "").replace(/\r/g, "").replace(/^#+.*\n+/, "").replace(/Please see page[\s\S]*$/i, "").trim();
    if (t.split("\n")[0].trim().toLowerCase() === String(x.name).trim().toLowerCase()) t = t.split("\n").slice(1).join("\n").trim();
    return swaText(t);
  };
  const find = <T extends { name: string }>(list: T[], name: string) => list.find((x) => norm(x.name) === norm(name));
  const add = (item: Item) => {
    const same = c.inventory.find((x) => x.kind === item.kind && x.name === item.name && !x.custom === !item.custom && x.notes === item.notes);
    if (same) same.qty += item.qty; else c.inventory.push(item);
  };
  const carried = (x: Any) => ["equipped", "carrying"].includes(strip(x.carry_state));
  const worn = (x: Any) => strip(x.carry_state) === "equipped";
  for (const w of d.weapons as Any[]) {
    const v = find(ix.c.weapons, w.name.trim());
    const base = { qty: 1, equipped: carried(w), attachments: [], notes: desc(w) };
    if (v) { add({ ...base, kind: "weapon", name: v.name }); continue; }
    add({ ...base, kind: "weapon", custom: true, name: w.name.trim(), stats: {
      skill: skillName.get(w.skill_id)?.replace(/ - (.*)$/, " ($1)") ?? "", damage: w.damage ?? 0, addsBrawn: !!w.damage_adds_brawn, crit: w.crit_rating ?? undefined,
      range: strip(w.range).replace(/^./, (x) => x.toUpperCase()), encumbrance: w.encumbrance ?? 0, hardPoints: w.hard_points ?? 0, price: w.cost ?? undefined } });
  }
  for (const a of d.armor as Any[]) {
    const v = find(ix.c.armour, a.name.trim());
    const base = { qty: 1, equipped: worn(a), attachments: [], notes: desc(a) };
    if (v) { add({ ...base, kind: "armour", name: v.name }); continue; }
    add({ ...base, kind: "armour", custom: true, name: a.name.trim(), stats: { soak: a.soak ?? 0, defense: a.defense ?? 0, encumbrance: a.encumbrance ?? 0, hardPoints: a.hard_points ?? 0 } });
  }
  for (const e of d.equipment as Any[]) {
    const v = find(ix.c.gear, e.name.trim());
    const base = { qty: e.quantity ?? 1, equipped: carried(e), attachments: [], notes: desc(e) };
    // Armour kept as equipment ("+2 Soak, +1 Defence" in its text): one set worn, any others stowed.
    const soak = /\+(\d+)\s*soak/i.exec(base.notes), def = /\+(\d+)\s*defen[cs]e/i.exec(base.notes);
    if (!v && (soak || def)) {
      const stats = { soak: Number(soak?.[1] ?? 0), defense: Number(def?.[1] ?? 0), encumbrance: e.encumbrance ?? 0, hardPoints: 0 };
      base.notes = base.notes.replace(/\+\d+\s*soak,?\s*/i, "").replace(/\+\d+\s*defen[cs]e,?\s*/i, "").trim();
      add({ ...base, qty: 1, equipped: worn(e), kind: "armour", custom: true, name: e.name.trim(), stats });
      if (base.qty > 1) add({ ...base, qty: base.qty - 1, equipped: false, kind: "armour", custom: true, name: e.name.trim(), stats, notes: `${base.notes} (spare)` });
      continue;
    }
    if (v) add({ ...base, kind: "gear", name: v.name });
    else add({ ...base, kind: "gear", custom: true, name: e.name.trim(), stats: { encumbrance: e.encumbrance ?? 0 } });
  }

  // Outside-the-tree talents whose effect is plain from the name.
  for (const t of c.extraTalents ?? []) if (/^extra ranged def/i.test(t.name)) c.bonuses.defRanged += t.ranks;
  for (const t of c.extraTalents ?? []) if (/^extra melee def/i.test(t.name)) c.bonuses.defMelee += t.ranks;
  c.creationDone = true;
  // Compare with RPG Sessions' own sums; keep its unspent XP with a labelled adjustment.
  const xp = rules.xpBreakdown(c);
  const avail = attr("available xp");
  if (avail != null && avail !== xp.available) {
    notes.push(`XP: RPG Sessions has ${avail} unspent of ${total}; at rulebook prices the builder counts ${xp.available} (spent ${xp.spent}: characteristics ${xp.characteristics}, skills ${xp.skills}, specialisations ${xp.specializations}, talents ${xp.talents}). Added an adjustment of ${avail - xp.available}.`);
    c.xpLog.push({ date: "", amount: avail - xp.available, note: "Adjustment: RPG Sessions' unspent XP vs rulebook prices (see import notes)" });
  }
  const dv = rules.derived(c);
  const cmp: [string, number | undefined, number][] = [["wounds threshold", attr("wounds threshold"), dv.wounds], ["strain threshold", attr("strain threshold"), dv.strain], ["soak", attr("soak"), dv.soak], ["defense melee", attr("defense melee"), dv.defMelee], ["defense ranged", attr("defense ranged"), dv.defRanged]];
  for (const [k, theirs, ours] of cmp) if (theirs != null && theirs !== ours) notes.push(`${k}: RPG Sessions ${theirs}, builder ${ours}.`);
  return { character: c, notes };
}

// CLI
const [vault, file] = process.argv.slice(2);
if (vault && file) {
  const rules = new Rules(new Index(buildCompendium(readVault(vault))));
  const { character, notes } = fromRpgSessions(JSON.parse(readFileSync(file, "utf8")) as Any, rules);
  console.log(`${character.name}: ${character.species} ${character.career} — ${character.specs.map((s) => `${s.name} (${s.talents.length})`).join(", ")}`);
  for (const n of notes) console.log("  ! " + n);
  if (process.env.DEBUG) for (const [k, e] of Object.entries(character.skills)) console.log(`    ${k} free ${e.free ?? 0} bought ${e.bought ?? 0} xp ${rules.skillXp(character, k)} ${rules.careerSkills(character).has(k) ? "career" : ""}`);
  if (process.env.DEBUG) console.log("    species free ranks:", rules.species(character)?.freeRanks, "free talents:", rules.species(character)?.freeTalents, "extra career:", character.extraCareerSkills);
  for (const w of rules.warnings(character)) console.log("  ? " + w);
  if (process.env.WRITE === "1") {
    const dir = `${vault}/Characters`;
    mkdirSync(dir, { recursive: true });
    const path = `${dir}/${character.name.replace(/[\\/:*?"<>|#^[\]]/g, "")}.md`;
    writeFileSync(path, writeCharacter(character, renderSheet(character, rules, { links: true, talentText: true }), existsSync(path) ? readFileSync(path, "utf8") : ""));
    console.log("  wrote " + path);
  }
}
