// Star Wars Adversaries (swa.stoogoff.com) JSON: its database and its "Export" file share one shape,
// a list of adversaries. Used to copy NPCs from it and to export NPCs back to it.
import { CHARS, CharKey, Index } from "./compendium";
import { symbolText } from "./links";
import { ADVERSARY_TYPES, Character, isNpc, newNpc } from "./model";
import { itemStats } from "./items";
import type { Rules } from "./rules";
import { findTalent, itemFromText, splitTop, talentSection } from "./npc";

/** Close a bracket the data left open: "A (x, B (y)" -> "A (x), B (y)". */
export function repairParens(s: string) {
  let out = "", depth = 0, lastComma = -1;
  for (const ch of s) {
    if (ch === "(") {
      if (depth > 0 && lastComma >= 0) { out = `${out.slice(0, lastComma)})${out.slice(lastComma)}`; depth--; }
      depth++; lastComma = -1;
    } else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth > 0) lastComma = out.length;
    out += ch;
  }
  return depth > 0 ? out + ")".repeat(depth) : out;
}

export interface SwaWeapon { name: string; skill?: string; damage?: number; "plus-damage"?: number; critical?: number; range?: string; qualities?: string[]; notes?: string; }
export interface SwaAbility { name: string; description: string; }
export interface SwaAdversary {
  name: string;
  type: string;
  characteristics: Record<string, number>;
  derived: { soak?: number; wounds?: number; strain?: number; defence?: [number, number] | number[] };
  /** Rival/nemesis: skill -> rank. Minion: a list of group skills. */
  skills?: Record<string, number> | string[];
  talents?: (string | SwaAbility)[];
  abilities?: (string | SwaAbility)[];
  weapons?: (string | SwaWeapon)[];
  gear?: string;
  tags?: string[];
  notes?: string;
  description?: string;
  id?: string;
  modified?: number;
}

const CAP: Record<CharKey, string> = { brawn: "Brawn", agility: "Agility", intellect: "Intellect", cunning: "Cunning", willpower: "Willpower", presence: "Presence" };
/** SWA dice/symbol codes (":average:", ":triumph:") as links to the wiki's Narrative Dice note. */
export const swaText = (s: string) => s.replace(/(?::[a-z0-9-]+:)+/g, (run) => {
  // ":advantage::advantage::threat:" -> "2 *advantage*, *threat*"
  const words = run.match(/[a-z0-9-]+/g) ?? [];
  const groups: [string, number][] = [];
  for (const w of words) { const last = groups[groups.length - 1]; if (last?.[0] === w) last[1]++; else groups.push([w, 1]); }
  return groups.map(([w, k]) => symbolText(w, k)).join(", ");
});
/** "Ranged: Light" -> "Ranged (Light)". */
const fromSwaSkill = (s: string) => s.replace(/^(.*?):\s*(.+)$/, "$1 ($2)");
/** "Ranged (Light)" -> "Ranged: Light". */
const toSwaSkill = (s: string) => s.replace(/^(.*?)\s*\((.+)\)$/, "$1: $2");

function edits(a: string, b: string) {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length];
}
const CHAR_WORD = /\s*\((Brawn|Agility|Intellect|Cunning|Willpower|Presence)\)$/i;
const ALIAS: Record<string, string> = { negotiate: "Negotiation", "pilot: space": "Piloting: Space", "pilot: planetary": "Piloting: Planetary", surveillance: "Perception" };

/** SWA skill name to a vault skill: "Ranged: Light", "Lightsaber (Agility)" (lightsaber on another characteristic), and its typos. */
export function findSwaSkill(ix: Index, raw: string) {
  const base = raw.replace(CHAR_WORD, "").trim();
  const name = ALIAS[base.toLowerCase()] ?? base;
  const hit = ix.findSkill(fromSwaSkill(name));
  if (hit) return hit;
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z]+/g, "");
  const want = norm(fromSwaSkill(name).replace(/^knowledge \((.*)\)$/i, "$1"));
  let best: { s: (typeof ix.c.skills)[number]; d: number } | null = null;
  for (const s of ix.c.skills) {
    const dist = Math.min(edits(want, norm(s.display)), edits(want, norm(s.display.replace(/^knowledge \((.*)\)$/i, "$1"))));
    if (dist <= 2 && (!best || dist < best.d)) best = { s, d: dist };
  }
  return best?.s;
}

export function isSwaList(x: unknown): x is SwaAdversary[] {
  return Array.isArray(x) && x.length > 0 && x.every((a) => !!a && typeof a === "object" && "name" in a && "characteristics" in a);
}

export function npcFromSwa(a: SwaAdversary, ix: Index): { character: Character; notes: string[] } {
  const type = ADVERSARY_TYPES.find((t) => t.toLowerCase() === String(a.type).toLowerCase()) ?? "Rival";
  const c = newNpc(a.name, type);
  const n = c.npc!;
  const notes: string[] = [];
  for (const k of CHARS) { const v = a.characteristics?.[CAP[k]]; if (typeof v === "number") n.chars[k] = v; }
  const d = a.derived ?? {};
  n.soak = d.soak ?? null; n.wounds = d.wounds ?? null; n.strain = type === "Nemesis" ? d.strain ?? null : null;
  n.defMelee = d.defence?.[0] ?? null; n.defRanged = d.defence?.[1] ?? null;
  const skills: [string, number][] = Array.isArray(a.skills) ? a.skills.map((s) => [s, 0]) : Object.entries(a.skills ?? {});
  for (const [s, r] of skills) {
    const sk = findSwaSkill(ix, s);
    if (sk) n.skills[sk.name] = r; else notes.push(`Skill "${s}" isn't in the vault.`);
  }
  for (const raw of a.talents ?? []) {
    const t = typeof raw === "string" ? raw : raw.name;
    const m = /^(.*?)\s+(\d+)$/.exec(t.trim());
    const label = (m ? m[1] : t).trim();
    const note = findTalent(ix, label);
    const link = note ? undefined : talentSection(ix, label);
    n.talents.push({ name: note ?? label, ranks: m ? Number(m[2]) : 1, ...(link ? { link } : {}), ...(typeof raw === "string" ? {} : { text: swaText(raw.description ?? "") }) });
  }
  for (const ab of a.abilities ?? []) n.abilities.push(typeof ab === "string" ? { name: ab, text: "" } : { name: ab.name, text: swaText(ab.description ?? "") });
  for (const w of a.weapons ?? []) {
    if (typeof w === "string") { c.inventory.push(itemFromText(w, ix)); continue; }
    const vault = ix.c.weapons.find((x) => x.name.toLowerCase() === w.name.toLowerCase());
    if (vault) { c.inventory.push({ kind: "weapon", name: vault.name, qty: 1, equipped: true, attachments: [], notes: w.notes ?? "" }); continue; }
    c.inventory.push({
      kind: "weapon", custom: true, name: w.name, qty: 1, equipped: true, attachments: [], notes: w.notes ? swaText(w.notes) : "",
      stats: {
        skill: w.skill ? fromSwaSkill(w.skill) : "", damage: w["plus-damage"] ?? w.damage ?? 0, addsBrawn: w["plus-damage"] != null,
        crit: w.critical, range: w.range ?? "Engaged", special: (w.qualities ?? []).join(", "), encumbrance: 0, hardPoints: 0,
      },
    });
  }
  for (const g of splitTop(repairParens(swaText(a.gear ?? "")))) c.inventory.push(itemFromText(g, ix));
  const tags = (a.tags ?? []).filter((t) => !t.startsWith("source:"));
  const species = tags.find((t) => t.startsWith("species:"))?.slice(8);
  if (species && ix.species.has(species)) c.species = species;
  n.tactics = [a.description, a.notes].filter(Boolean).map((s) => swaText(s!)).join("\n\n");
  n.template = `Star Wars Adversaries: ${a.name}`;
  return { character: c, notes };
}

/** One NPC in SWA's format (the shape its Import accepts). */
export function npcToSwa(c: Character, rules: Rules): SwaAdversary {
  if (!isNpc(c)) throw new Error(`${c.name} isn't an NPC.`);
  const n = c.npc, ix = rules.ix, d = rules.derived(c);
  const disp = (s: string) => toSwaSkill(ix.findSkill(s)?.display ?? s);
  const weapons: SwaWeapon[] = c.inventory.filter((i) => i.kind === "weapon").map((i) => {
    const st = itemStats(i, ix);
    const w: SwaWeapon = { name: i.name, skill: toSwaSkill(ix.findSkill(st.skill)?.display ?? st.skill), range: st.range, qualities: st.qualities };
    if (st.addsBrawn) w["plus-damage"] = st.damage; else w.damage = st.damage;
    if (st.crit != null) w.critical = st.crit;
    if (i.notes) w.notes = i.notes;
    return w;
  });
  const gear = c.inventory.filter((i) => i.kind !== "weapon").map((i) => {
    if (i.kind !== "armour") return i.qty > 1 ? `${i.name} ×${i.qty}` : i.name;
    const st = itemStats(i, ix);
    const parts = [st.soak ? `+${st.soak} Soak` : "", st.defense ? `+${st.defense} Defence` : ""].filter(Boolean);
    return parts.length ? `${i.name} (${parts.join(", ")})` : i.name;
  });
  const out: SwaAdversary = {
    name: c.name, type: n.type,
    characteristics: Object.fromEntries(CHARS.map((k) => [CAP[k], rules.char(c, k)])),
    derived: { soak: d.soak, wounds: d.wounds, ...(n.type === "Nemesis" ? { strain: d.strain } : {}), defence: [d.defMelee, d.defRanged] },
    skills: n.type === "Minion" ? Object.keys(n.skills).map(disp) : Object.fromEntries(Object.entries(n.skills).map(([s, r]) => [disp(s), r])),
    talents: n.talents.map((t) => (t.text && !ix.talent.has(t.name) ? { name: t.name, description: t.text } : `${ix.talent.get(t.name)?.display ?? t.name.replace(/ talent$/, "")}${t.ranks > 1 || ix.talent.get(t.name)?.ranked ? ` ${t.ranks}` : ""}`)),
    abilities: n.abilities.map((a) => (a.text ? { name: a.name, description: a.text } : a.name)),
    weapons,
    gear: gear.join(", "),
    tags: ["source:Luck of the Droid", ...(c.species ? [`species:${c.species}`] : [])],
  };
  if (n.tactics) out.notes = n.tactics;
  return out;
}
