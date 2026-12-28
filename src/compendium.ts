// Builds a game-data compendium from the SWRPG wiki vault's Markdown notes.
// Pure: takes file paths + text, so it runs both inside Obsidian and under node tests.
import { parse as parseYaml } from "yaml";
import type { AbilityTree } from "./dataset";

export const CHARS = ["brawn", "agility", "intellect", "cunning", "willpower", "presence"] as const;
export type CharKey = (typeof CHARS)[number];
export const CHAR_ABBR: Record<CharKey, string> = {
  brawn: "Br", agility: "Ag", intellect: "Int", cunning: "Cun", willpower: "Will", presence: "Pr",
};
const ABBR_TO_CHAR: Record<string, CharKey> = {
  br: "brawn", ag: "agility", int: "intellect", cun: "cunning", will: "willpower", pr: "presence",
};

export interface Skill { name: string; display: string; char: CharKey; type: "General" | "Combat" | "Knowledge"; }
export interface Species {
  name: string; chars: Record<CharKey, number>; wound: number; strain: number; xp: number;
  abilities: string; homebrew: boolean;
  /** Character-builder properties on the species note (see README): */
  freeRanks: string[];          // chargen_free_ranks — one entry per free rank; "A | B" = choose one
  careerFreeRanks: number | null; // chargen_career_free_ranks (droids: 6)
  specFreeRanks: number | null;   // chargen_spec_free_ranks (droids: 3)
  freeTalents: string[];        // chargen_free_talents — talent notes; "A | B" = choose one
  rules: string[];              // chargen_notes — anything else the builder should remind you of
}
/** Set on entries that came only from an imported OggDude dataset (no vault note to link to). */
export interface FromDataset { fromDataset?: string; }
export interface Career extends FromDataset {
  name: string; note: string; skills: string[]; specs: string[]; signatures: string[]; books: string[];
  /** Force and Destiny careers: "begins play with a Force rating of 1". */
  grantsForce?: boolean;
}
export interface TreeCell { talent: string; label: string; }
export interface Spec extends FromDataset {
  name: string; careers: string[]; universal: boolean; bonusSkills: string[];
  tree: TreeCell[]; // 20 cells, row-major, 4 per row
  /**
   * Which boxes are joined, from the note's `tree_links_down` (4 strings of 4 digits: row r to r+1, per column)
   * and `tree_links_right` (5 strings of 3 digits: column c to c+1, per row). Absent = unknown.
   */
  links?: { down: boolean[][]; right: boolean[][] };
  homebrew: boolean;
  respec: boolean;
  /** Buying it grants Force rating 1 (Force-sensitive universal specialisations). */
  grantsForce?: boolean;
}
export interface Talent extends FromDataset { name: string; display: string; activation: string; ranked: boolean; force: boolean; description: string; homebrew: boolean; }
export interface ForcePower extends FromDataset { name: string; upgrades: string[]; homebrew: boolean; respec?: boolean; tree?: AbilityTree; }
export interface Signature extends FromDataset { name: string; careers: string[]; homebrew: boolean; respec?: boolean; tree?: AbilityTree; }
export interface Weapon {
  name: string; skill: string; damage: number; addsBrawn: boolean; crit: number | null; range: string;
  encumbrance: number | null; hardPoints: number | null; price: number | null; rarity: number | null;
  restricted: boolean; special: string[]; homebrew: boolean;
}
export interface Armour {
  name: string; defense: number; soak: number; encumbrance: number | null; hardPoints: number | null;
  price: number | null; rarity: number | null; restricted: boolean; homebrew: boolean;
}
export interface Gear { name: string; encumbrance: number | null; price: number | null; rarity: number | null; restricted: boolean; homebrew: boolean; }
export interface ModOption { count: number; text: string; }
export interface Attachment {
  name: string; hardPoints: number | null; price: number | null; rarity: number | null; restricted: boolean; homebrew: boolean;
  /** What it fits, from the wiki's categories ("" = unknown, offered everywhere). */
  fits: "weapon" | "armour" | "vehicle" | "";
  /** "Base Modifiers" text (wikilinks kept). */
  base: string;
  /** "Modification Options": how many times each can be installed, and what it does. */
  options: ModOption[];
}

/** Split "1 Damage +1 Mod, 5 Item Quality ([[Blast]] +1) Mods." into options, ignoring commas inside () and [[ ]]. */
export function parseModOptions(text: string): ModOption[] {
  const t = text.trim().replace(/\.$/, "");
  if (!t || /^none\b/i.test(t)) return [];
  const parts: string[] = [];
  let depth = 0, cur = "";
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) { parts.push(cur); cur = ""; } else cur += ch;
  }
  parts.push(cur);
  return parts.map((p) => p.trim().replace(/^"|"$/g, "")).filter(Boolean).map((p) => {
    const m = /^(\d+)\s*x?\s+(.*?)(?:\s+Mods?)?\.?$/i.exec(p);
    const text = (m ? m[2] : p).replace(/^"|"$/g, "").replace(/\s+Mods?(\s*\()/i, "$1").trim();
    return { count: m ? Number(m[1]) : 1, text };
  });
}

export interface Compendium {
  version: 1;
  builtAt: string;
  skills: Skill[];
  species: Species[];
  careers: Career[];
  specs: Spec[];
  talents: Talent[];
  forcePowers: ForcePower[];
  signatures: Signature[];
  weapons: Weapon[];
  armour: Armour[];
  gear: Gear[];
  attachments: Attachment[];
}

export interface FolderSettings {
  skills: string; species: string; careers: string; specs: string; talents: string;
  forcePowers: string; signatures: string; weapons: string; armour: string; gear: string; attachments: string;
}
export const DEFAULT_FOLDERS: FolderSettings = {
  skills: "Skills",
  species: "Species",
  careers: "Categories",
  specs: "Careers & Specializations",
  talents: "Talents",
  forcePowers: "Force Powers",
  signatures: "Signature Abilities",
  weapons: "Equipment/Weapons",
  armour: "Equipment/Armour",
  gear: "Equipment/Gear",
  attachments: "Equipment/Attachments",
};

export interface SourceFile { path: string; text: string; }

// ---------- parsing helpers ----------
const FM_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
export function splitNote(text: string): { fm: Record<string, unknown>; body: string } {
  const m = FM_RE.exec(text);
  if (!m) return { fm: {}, body: text };
  let fm: Record<string, unknown> = {};
  try { fm = (parseYaml(m[1]) as Record<string, unknown>) ?? {}; } catch { fm = {}; }
  return { fm, body: text.slice(m[0].length) };
}

export interface WikiLink { target: string; label: string; }
const LINK_RE = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g;
export function links(s: string): WikiLink[] {
  const out: WikiLink[] = [];
  for (const m of s.matchAll(LINK_RE)) out.push({ target: m[1].trim(), label: (m[2] ?? m[1]).trim() });
  return out;
}
const num = (v: unknown): number | null => {
  if (typeof v === "number") return v;
  if (typeof v === "string" && /^-?\d+$/.test(v.trim())) return Number(v);
  return null;
};
const str = (v: unknown): string =>
  v == null ? "" : typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? `${v}` : JSON.stringify(v);
const bool = (v: unknown): boolean => v === true || v === "true";
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map(str) : v ? [str(v)] : []);
const basename = (p: string) => p.replace(/^.*\//, "").replace(/\.md$/, "");
const categoryNames = (fm: Record<string, unknown>) =>
  strList(fm.categories).flatMap((c) => links(c).map((l) => l.target.replace(/^Category - /, "")));

/** "Piloting - Space (Ag)" -> "Piloting (Space)"; knowledge skills -> "Knowledge (Lore)". */
export function skillDisplay(note: string, type: Skill["type"]): string {
  const base = note.replace(/\s*\([^)]*\)\s*$/, "");
  const dash = /^(.*?) - (.*)$/.exec(base);
  if (dash) return `${dash[1]} (${dash[2]})`;
  if (type === "Knowledge") return `Knowledge (${base})`;
  return base;
}

/** Strip wiki boilerplate from a talent/ability body so it reads as a description. */
function cleanDescription(body: string): string {
  // The wiki appends community homebrew expansions after a fenced notice; keep only the official text.
  // (A wholly homebrew talent has the notice before any text: then drop just the notice.)
  const NOTICE = /^```\s*\n[^\n]*homebrew[^\n]*\n```\s*$/im;
  const cut = body.search(NOTICE);
  if (cut >= 0) {
    const before = body.slice(0, cut).split("\n").filter((l) => l.trim() && !/^(##\s|Source:|- \*\*)/.test(l));
    body = before.length ? body.slice(0, cut) : body.replace(NOTICE, "");
  }
  return body
    .split("\n")
    .filter((l) => !/^- \*\*Items:\*\*/.test(l))
    .filter((l) => !/^##\s/.test(l) && !/^Source:/.test(l) && !/^\[\^[^\]]+\]:/.test(l))
    .filter((l) => !/^- \*\*(Activation|Ranked|Trees|Force Talent)/.test(l))
    .join("\n")
    .replace(/\[\^[^\]]+\]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function inFolder(path: string, folder: string) {
  return path.startsWith(folder.replace(/\/$/, "") + "/") && path.endsWith(".md") &&
    !path.slice(folder.length + 1).includes("/");
}

// ---------- builder ----------
export function buildCompendium(files: SourceFile[], folders: FolderSettings = DEFAULT_FOLDERS): Compendium {
  const pick = (folder: string) => files.filter((f) => inFolder(f.path, folder)).map((f) => ({ name: basename(f.path), ...splitNote(f.text) }));

  const skills: Skill[] = [];
  for (const n of pick(folders.skills)) {
    const m = /\((Br|Ag|Int|Cun|Will|Pr)\)\s*$/i.exec(n.name);
    if (!m) continue;
    const cats = categoryNames(n.fm);
    const type: Skill["type"] = cats.includes("Combat Skills") ? "Combat" : cats.includes("Knowledge Skills") ? "Knowledge" : "General";
    skills.push({ name: n.name, display: skillDisplay(n.name, type), char: ABBR_TO_CHAR[m[1].toLowerCase()], type });
  }

  const species: Species[] = pick(folders.species)
    .filter((n) => num(n.fm.brawn) != null)
    .map((n) => {
      const chars = Object.fromEntries(CHARS.map((c) => [c, num(n.fm[c]) ?? 2])) as Record<CharKey, number>;
      // Ability text: the body's "Special Abilities" bullet and everything after it in that list.
      const lines = n.body.split("\n");
      const i = lines.findIndex((l) => /^- \*\*Special Abilities/.test(l));
      let abilities = str(n.fm.special_abilities);
      if (i >= 0) {
        const block: string[] = [];
        for (let j = i; j < lines.length && (lines[j].startsWith("- ") || lines[j].startsWith("  ")); j++) block.push(lines[j]);
        abilities = block.join("\n").replace(/\[\^[^\]]+\]/g, "");
      }
      return {
        name: n.name, chars, wound: num(n.fm.wound_threshold) ?? 10, strain: num(n.fm.strain_threshold) ?? 10,
        xp: num(n.fm.starting_xp) ?? 100, abilities, homebrew: bool(n.fm.homebrew),
        freeRanks: strList(n.fm.chargen_free_ranks), careerFreeRanks: num(n.fm.chargen_career_free_ranks),
        specFreeRanks: num(n.fm.chargen_spec_free_ranks), freeTalents: strList(n.fm.chargen_free_talents), rules: strList(n.fm.chargen_notes),
      };
    });

  const careers: Career[] = pick(folders.careers)
    .filter((n) => n.fm.career_skills && categoryNames(n.fm).includes("Careers"))
    .map((n) => {
      const specBlock = /\*\*Specializations\*\*([\s\S]*?)(?:\*\*Signature Abilities\*\*|\n## |\n> |$)/.exec(n.body)?.[1] ?? "";
      const sigBlock = /\*\*Signature Abilities\*\*([\s\S]*?)(?:\n## |\n> |$)/.exec(n.body)?.[1] ?? "";
      return {
        name: n.name.replace(/^Category - /, ""),
        note: n.name,
        skills: strList(n.fm.career_skills).flatMap((s) => links(s).map((l) => l.target)),
        specs: links(specBlock).map((l) => l.target),
        signatures: links(sigBlock).map((l) => l.target),
        books: categoryNames(n.fm).filter((c) => c !== "Careers"),
        grantsForce: /begins? play with a Force rating of 1/i.test(n.body) || undefined,
      };
    });
  const careerByName = new Map(careers.map((c) => [c.name, c]));

  const specs: Spec[] = pick(folders.specs).flatMap((n) => {
    const rows = [...n.body.matchAll(/^#### (\d+) XP\s*\n+(.*)$/gm)];
    if (rows.length !== 5) return [];
    const tree = rows.flatMap((r) => links(r[2]).slice(0, 4).map((l) => ({ talent: l.target, label: l.label })));
    if (tree.length !== 20) return [];
    const cats = categoryNames(n.fm);
    const bonus = /\*\*[^*\n]*Bonus Career Skills:\*\*(.*)$/m.exec(n.body)?.[1] ?? "";
    const careersOf = new Set(cats.filter((c) => careerByName.has(c)));
    for (const c of careers) if (c.specs.includes(n.name)) careersOf.add(c.name);
    const down = strList(n.fm.tree_links_down), right = strList(n.fm.tree_links_right);
    const ok = down.length === 4 && right.length === 5 && down.every((r) => /^[01]{4}$/.test(r)) && right.every((r) => /^[01]{3}$/.test(r));
    const bits = (r: string) => [...r].map((ch) => ch === "1");
    return [{
      name: n.name, careers: [...careersOf], universal: cats.includes("Universal"),
      bonusSkills: links(bonus).map((l) => l.target), tree,
      links: ok ? { down: down.map(bits), right: right.map(bits) } : undefined,
      homebrew: bool(n.fm.homebrew), respec: /\(reSpec\)$/.test(n.name),
      grantsForce: /gains? (?:a )?Force rating (?:of )?1/i.test(n.body),
    }];
  });

  const talents: Talent[] = pick(folders.talents).map((n) => ({
    name: n.name,
    display: str(n.fm.title || n.name).replace(/ talent$/, ""),
    activation: str(n.fm.activation),
    ranked: bool(n.fm.ranked),
    force: /\*Force talent\.\*/.test(n.body),
    description: cleanDescription(n.body),
    homebrew: bool(n.fm.homebrew),
  }));

  const forcePowers: ForcePower[] = pick(folders.forcePowers).map((n) => ({
    name: n.name,
    upgrades: [...n.body.matchAll(/^\*\*([^*\n]*Upgrade[^*\n]*):\*\*\s*(.*)$/gm)].map((m) => `${m[1]}: ${m[2].replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (_s: string, a: string, b: string) => b || a)}`),
    homebrew: bool(n.fm.homebrew),
  }));

  const signatures: Signature[] = pick(folders.signatures).map((n) => ({
    name: n.name,
    careers: categoryNames(n.fm).filter((c) => careerByName.has(c)),
    homebrew: bool(n.fm.homebrew),
  }));

  const weapons: Weapon[] = pick(folders.weapons).map((n) => ({
    name: n.name, skill: str(n.fm.skill), damage: num(n.fm.damage) ?? 0, addsBrawn: bool(n.fm.damage_adds_brawn),
    crit: num(n.fm.crit), range: str(n.fm.range), encumbrance: num(n.fm.encumbrance), hardPoints: num(n.fm.hard_points),
    price: num(n.fm.price), rarity: num(n.fm.rarity), restricted: bool(n.fm.restricted), special: strList(n.fm.special),
    homebrew: bool(n.fm.homebrew),
  }));
  const armour: Armour[] = pick(folders.armour).map((n) => ({
    name: n.name, defense: num(n.fm.defense) ?? 0, soak: num(n.fm.soak) ?? 0, encumbrance: num(n.fm.encumbrance),
    hardPoints: num(n.fm.hard_points), price: num(n.fm.price), rarity: num(n.fm.rarity), restricted: bool(n.fm.restricted),
    homebrew: bool(n.fm.homebrew),
  }));
  const gear: Gear[] = pick(folders.gear).map((n) => ({
    name: n.name, encumbrance: num(n.fm.encumbrance), price: num(n.fm.price), rarity: num(n.fm.rarity),
    restricted: bool(n.fm.restricted), homebrew: bool(n.fm.homebrew),
  }));
  const attachments: Attachment[] = pick(folders.attachments).map((n) => ({
    name: n.name, hardPoints: num(n.fm.hard_points_required), price: num(n.fm.price), rarity: num(n.fm.rarity),
    restricted: bool(n.fm.restricted), homebrew: bool(n.fm.homebrew),
    fits: ((cats: string[]) => cats.includes("Weapon Mod") ? "weapon" : cats.includes("Armor Mod") ? "armour" : cats.includes("Transportation Mod") ? "vehicle" : "")(categoryNames(n.fm)),
    base: (/^\*\*Base Modifiers:\*\*\s*(.*?)\\?$/m.exec(n.body)?.[1] ?? "").replace(/\[\^[^\]]+\]/g, "").trim(),
    options: parseModOptions((/^\*\*Modification Options:\*\*\s*(.*?)\\?$/m.exec(n.body)?.[1] ?? "").replace(/\[\^[^\]]+\]/g, "")),
  }));

  const byName = <T extends { name: string }>(a: T[]) => a.sort((x, y) => x.name.localeCompare(y.name));
  return {
    version: 1, builtAt: new Date().toISOString(),
    skills: byName(skills), species: byName(species), careers: byName(careers), specs: byName(specs),
    talents: byName(talents), forcePowers: byName(forcePowers), signatures: byName(signatures),
    weapons: byName(weapons), armour: byName(armour), gear: byName(gear), attachments: byName(attachments),
  };
}

/** Index helpers so lookups by note name (and by the vault's display aliases) are O(1). */
export class Index {
  readonly skill = new Map<string, Skill>();
  readonly species: Map<string, Species>;
  readonly career: Map<string, Career>;
  readonly spec: Map<string, Spec>;
  readonly talent: Map<string, Talent>;
  readonly forcePower: Map<string, ForcePower>;
  readonly signature: Map<string, Signature>;
  readonly weapon: Map<string, Weapon>;
  readonly armour: Map<string, Armour>;
  readonly gear: Map<string, Gear>;
  readonly attachment: Map<string, Attachment>;
  constructor(readonly c: Compendium) {
    const m = <T extends { name: string }>(a: T[]) => new Map(a.map((x) => [x.name, x]));
    for (const s of c.skills) {
      this.skill.set(s.name, s);
      this.skill.set(s.display.toLowerCase(), s);
    }
    this.species = m(c.species); this.career = m(c.careers); this.spec = m(c.specs); this.talent = m(c.talents);
    this.forcePower = m(c.forcePowers); this.signature = m(c.signatures); this.weapon = m(c.weapons);
    this.armour = m(c.armour); this.gear = m(c.gear); this.attachment = m(c.attachments);
  }
  /** Resolve a skill from a note name ("Ranged - Heavy (Ag)") or a display name ("Ranged (Heavy)"). */
  findSkill(nameOrDisplay: string): Skill | undefined {
    const direct = this.skill.get(nameOrDisplay) ?? this.skill.get(nameOrDisplay.toLowerCase()) ??
      this.skill.get(`knowledge (${nameOrDisplay.toLowerCase()})`);
    if (direct) return direct;
    // Tolerate wiki typos like "Ranged [Heavy" or "Ranged Heavy", and "Melee/Ranged (Light)" (first wins).
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, " ").trim();
    for (const part of nameOrDisplay.split("/")) {
      const hit = this.c.skills.find((s) => norm(s.display) === norm(part));
      if (hit) return hit;
    }
    return undefined;
  }
}
