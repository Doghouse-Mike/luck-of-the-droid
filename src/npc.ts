// Non-player characters (adversaries): a stat block in the vault's own adversary format,
// built from a copy of an existing adversary note, from a player character, or from scratch.
import { CHARS, CHAR_ABBR, CharKey, Index } from "./compendium";
import { ADVERSARY_TYPES, AdversaryType, Character, Item, NpcData, isNpc, newNpc } from "./model";
import { TWEAK_LABEL, itemStats } from "./items";
import type { Rules } from "./rules";
import { SheetOptions, dice, portraitMd, unlink } from "./sheet";

const CHAR_NAME: Record<CharKey, string> = { brawn: "Brawn", agility: "Agility", intellect: "Intellect", cunning: "Cunning", willpower: "Willpower", presence: "Presence" };

/** Split "a (b, c), d" on commas outside brackets. */
export function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = "";
  for (const ch of s) {
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) { out.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** "Name (details)" -> ["Name", "details"]; the details are the last top-level bracket group. */
export function nameAndDetails(s: string): [string, string] {
  const t = s.trim();
  if (!t.endsWith(")")) return [t, ""];
  let depth = 0;
  for (let i = t.length - 1; i >= 0; i--) {
    if (t[i] === ")") depth++;
    if (t[i] === "(") { depth--; if (depth === 0) return [t.slice(0, i).trim(), t.slice(i + 1, -1).trim()]; }
  }
  return [t, ""];
}

/** Plain text from a stat-block line: wikilinks to their labels, escapes and footnotes removed. */
const plain = (s: string) => unlink(s).replace(/\[\^[^\]]+\]/g, "").replace(/\\([[\]])/g, "$1").replace(/\*\*/g, "").trim();
const sentenceCase = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** The first sentence or so of a talent's rules text, for a stat block. */
export function shortText(description: string, max = 220): string {
  // Skip the property list (Activation, Ranked, Species, Trees…), headings and source lines.
  const paras = description.split(/\n\s*\n/).filter((p) => p.trim() && !p.split("\n").every((l) => /^\s*(- |#|Source:|```|\[\^)/.test(l) || !l.trim()));
  const para = plain(paras[0] ?? "").replace(/\s+/g, " ");
  if (para.length <= max) return para;
  const cut = para.slice(0, max);
  const stop = cut.lastIndexOf(". ");
  return stop > 60 ? cut.slice(0, stop + 1) : `${cut.replace(/\s+\S*$/, "")}…`;
}

/** "Parry (Improved)" / "Improved Parry" -> the "Improved" section of the Parry note. */
export function talentSection(ix: Index, label: string): string | undefined {
  const m = /^(.*?)\s*\((Improved|Supreme)\)$/i.exec(label) ?? /^(Improved|Supreme)\s+(.*)$/i.exec(label);
  if (!m) return undefined;
  const [base, tier] = /^(Improved|Supreme)$/i.test(m[1]) ? [m[2], m[1]] : [m[1], m[2]];
  const note = findTalent(ix, base);
  return note ? `${note}#${tier[0].toUpperCase()}${tier.slice(1).toLowerCase()}` : undefined;
}

export function findTalent(ix: Index, name: string) {
  const n = name.trim();
  if (ix.talent.has(n)) return n;
  if (ix.talent.has(`${n} talent`)) return `${n} talent`;
  const lower = n.toLowerCase();
  return ix.c.talents.find((t) => t.display.toLowerCase() === lower || t.name.toLowerCase() === `${lower} talent`)?.name;
}

const ciFind = <T extends { name: string }>(list: T[], name: string) => {
  const l = name.toLowerCase().replace(/^built-in\s+/, "");
  return list.find((x) => x.name.toLowerCase() === l);
};

/** One "Equipment:" entry from a stat block as an inventory item: a vault item when the name matches, else custom. */
export function itemFromText(entry: string, ix: Index): Item {
  const [rawName, rawDetails] = nameAndDetails(plain(entry));
  const name = sentenceCase(rawName.replace(/\.$/, ""));
  const details = rawDetails;
  const base = { qty: 1, equipped: true, attachments: [], notes: "" };
  const w = ciFind(ix.c.weapons, name);
  if (w) return { ...base, kind: "weapon", name: w.name };
  const a = ciFind(ix.c.armour, name);
  if (a) return { ...base, kind: "armour", name: a.name };
  const g = ciFind(ix.c.gear, name);
  if (g) return { ...base, kind: "gear", name: g.name, equipped: true };
  const dmg = /Damage\s*\+?(\d+)/i.exec(details);
  if (dmg) {
    const parts = details.split(";").map((p) => p.trim());
    const range = /Range\s*\[?([A-Za-z]+)\]?/i.exec(details)?.[1] ?? "Engaged";
    const crit = /Crit(?:ical)?\s*(\d+)/i.exec(details);
    const special = parts.filter((p) => !/^(Damage|Crit|Range)/i.test(p) && p !== parts[0]).join(", ");
    return {
      ...base, kind: "weapon", custom: true, name,
      stats: { skill: parts[0] ?? "", damage: Number(dmg[1]), addsBrawn: /Damage\s*\+/i.test(details), crit: crit ? Number(crit[1]) : undefined, range, special, encumbrance: 0, hardPoints: 0 },
    };
  }
  const soak = /\+(\d+)\s*soak/i.exec(details), def = /\+(\d+)\s*defen[cs]e/i.exec(details);
  if (soak || def) {
    const rest = details.split(",").map((x) => x.trim()).filter((x) => x && !/^\+\d+\s*(soak|defen[cs]e)$/i.test(x)).join(", ");
    return { ...base, kind: "armour", custom: true, name, notes: rest, stats: { soak: Number(soak?.[1] ?? 0), defense: Number(def?.[1] ?? 0), encumbrance: 0, hardPoints: 0 } };
  }
  return { ...base, kind: "gear", custom: true, name, notes: details, stats: { encumbrance: 0 } };
}

/** The bold "**Label:** …" line of a stat block body. */
function bodyLine(body: string, label: RegExp): string {
  const m = new RegExp(`^\\*\\*${label.source}:\\*\\*\\s*(.*)$`, "mi").exec(body);
  return m ? m[1].replace(/\\$/, "").replace(/\.$/, "").trim() : "";
}

export interface AdversaryNote { name: string; path: string; fm: Record<string, unknown>; body: string; }

/** Copy an adversary note (frontmatter + stat block text) into a new NPC. */
export function npcFromAdversary(src: AdversaryNote, ix: Index): Character {
  const fm = src.fm;
  const type = ADVERSARY_TYPES.find((t) => t.toLowerCase() === (typeof fm.adversary_type === "string" ? fm.adversary_type : "").toLowerCase()) ?? "Rival";
  const c = newNpc(src.name, type);
  const n = c.npc!;
  n.template = src.path.replace(/\.md$/, "");
  for (const k of CHARS) if (typeof fm[k] === "number") n.chars[k] = fm[k];
  const num = (k: string) => (typeof fm[k] === "number" ? fm[k] : null);
  n.soak = num("soak"); n.wounds = num("wound_threshold"); n.strain = type === "Nemesis" ? num("strain_threshold") : null;
  n.defMelee = num("melee_defense"); n.defRanged = num("ranged_defense");
  const list = (k: string) => (Array.isArray(fm[k]) ? (fm[k] as unknown[]).map(String) : []);
  const notes: string[] = [];
  for (const s of list("skills")) {
    const m = /^(.*?)\s+(\d+)$/.exec(s.trim());
    const skill = ix.findSkill(m ? m[1] : s);
    if (skill) n.skills[skill.name] = m ? Number(m[2]) : 0;
    else notes.push(`Skill "${s}" isn't in the vault.`);
  }
  // Talent wording from the stat block, keyed by its label.
  const talentText = new Map<string, string>();
  for (const e of splitTop(bodyLine(src.body, /Talents/))) {
    const [head, text] = nameAndDetails(plain(e));
    talentText.set(head.replace(/\s+\d+$/, "").toLowerCase(), text);
  }
  for (const t of list("talents")) {
    const m = /^(.*?)\s+(\d+)$/.exec(t.trim());
    const label = m ? m[1] : t.trim();
    const note = findTalent(ix, label);
    const link = note ? undefined : talentSection(ix, label);
    n.talents.push({ name: note ?? label, ranks: m ? Number(m[2]) : 1, text: talentText.get(label.toLowerCase()) || undefined, ...(link ? { link } : {}) });
  }
  const abilityText = new Map<string, string>();
  for (const e of splitTop(bodyLine(src.body, /Abilities/))) {
    const [head, text] = nameAndDetails(plain(e));
    abilityText.set(head.toLowerCase(), text);
  }
  const abilities = list("abilities").length ? list("abilities") : [...abilityText.keys()].map(sentenceCase);
  for (const a of abilities) n.abilities.push({ name: a, text: abilityText.get(a.toLowerCase()) ?? "" });
  const eq = splitTop(bodyLine(src.body, /Equipment/));
  for (const e of eq.length ? eq : list("equipment")) c.inventory.push(itemFromText(e, ix));
  if (notes.length) c.speciesNotes = notes.join(" ");
  return c;
}

/** Turn a player character into an NPC with the same numbers (a nemesis by default). */
export function npcFromCharacter(pc: Character, rules: Rules, type: AdversaryType = "Nemesis"): Character {
  const c = newNpc(pc.name, type);
  const n = c.npc!;
  const d = rules.derived(pc);
  for (const k of CHARS) n.chars[k] = rules.char(pc, k);
  for (const s of rules.ix.c.skills) { const r = rules.skillRank(pc, s.name); if (r) n.skills[s.name] = r; }
  for (const [note, t] of rules.talentRanks(pc)) n.talents.push({ name: note, ranks: t.ranks });
  n.wounds = d.wounds; n.strain = d.strain; n.soak = d.soak; n.defMelee = d.defMelee; n.defRanged = d.defRanged;
  c.species = pc.species;
  c.forceRatingBase = d.forceRating - rules.ranksOf(pc, "Force Rating talent");
  c.inventory = structuredClone(pc.inventory);
  c.credits = pc.credits;
  c.description = { ...pc.description };
  c.motivations = structuredClone(pc.motivations);
  return c;
}

/** Stat block lines for the note's frontmatter, in the vault's adversary property names (so Bases can list NPCs). */
export function npcFrontmatter(c: Character, rules: Rules): string[] {
  if (!isNpc(c)) return [];
  const q = (s: string) => JSON.stringify(s);
  const n = c.npc, d = rules.derived(c);
  const arr = (k: string, xs: string[]) => (xs.length ? [`${k}:`, ...xs.map((x) => `  - ${q(x)}`)] : [`${k}: []`]);
  const skill = (s: string) => rules.ix.findSkill(s)?.display ?? s;
  return [
    `adversary_type: ${q(n.type)}`,
    `species: ${q(c.species ? `[[${c.species}]]` : "")}`,
    ...CHARS.map((k) => `${k}: ${rules.char(c, k)}`),
    `soak: ${d.soak}`,
    `wound_threshold: ${d.wounds}`,
    ...(n.type === "Nemesis" ? [`strain_threshold: ${d.strain}`] : []),
    `melee_defense: ${d.defMelee}`,
    `ranged_defense: ${d.defRanged}`,
    ...arr("skills", Object.entries(n.skills).map(([s, r]) => (n.type === "Minion" ? skill(s) : `${skill(s)} ${r}`))),
    ...arr("talents", n.talents.map((t) => `${rules.ix.talent.get(t.name)?.display ?? t.name.replace(/ talent$/, "")}${t.ranks > 1 || rules.ix.talent.get(t.name)?.ranked ? ` ${t.ranks}` : ""}`)),
    ...arr("abilities", n.abilities.map((a) => a.name)),
    ...arr("equipment", c.inventory.map((i) => i.name)),
  ];
}
export const NPC_MANAGED = ["adversary_type", "species", ...CHARS, "soak", "wound_threshold", "strain_threshold", "melee_defense", "ranged_defense", "skills", "talents", "abilities", "equipment"];

/** The NPC's stat block: characteristics and stats, then skills, talents, abilities, weapons and gear as tables and lists. */
export function renderNpcSheet(c: Character, rules: Rules, opt: SheetOptions): string {
  if (!isNpc(c)) return "";
  const ix = rules.ix, n: NpcData = c.npc;
  const L = (target: string, label = target, inTable = false) => (opt.links ? `[[${target}${label !== target ? (inTable ? "\\|" : "|") + label : ""}]]` : label);
  const d = rules.derived(c);
  const out: string[] = [];
  const minion = n.type === "Minion";

  const id = [`**${n.type}**`, c.species ? (ix.species.has(c.species) ? L(c.species) : c.species) : "",
    minion ? `group of ${n.groupSize}` : "", n.template ? `based on ${opt.links && !n.template.startsWith("Star Wars Adversaries:") ? `[[${n.template}|${n.template.split("/").pop()}]]` : n.template.split("/").pop()}` : ""].filter(Boolean);
  out.push(...portraitMd(c));
  out.push(`> [!abstract] ${id.join(" · ")}`, "");

  out.push(`| ${CHARS.map((k) => L(CHAR_NAME[k], CHAR_NAME[k], true)).join(" | ")} |`, `|${CHARS.map(() => ":-:").join("|")}|`);
  out.push(`| ${CHARS.map((k) => `**${rules.char(c, k)}**`).join(" | ")} |`, "");
  const statHead = ["Soak", minion ? "Wounds (each)" : "Wound threshold", ...(n.type === "Nemesis" ? ["Strain threshold"] : []), "Defence (M / R)", ...(d.forceRating ? ["Force rating"] : [])];
  const statVals = [d.soak, minion ? `${d.wounds} (group ${d.wounds * n.groupSize})` : d.wounds, ...(n.type === "Nemesis" ? [d.strain] : []), `${d.defMelee} / ${d.defRanged}`, ...(d.forceRating ? [d.forceRating] : [])];
  out.push(`| ${statHead.join(" | ")} |`, `|${statHead.map(() => ":-:").join("|")}|`, `| ${statVals.join(" | ")} |`, "");

  const cell = (x: string) => x.replace(/\|/g, "\\|").replace(/\n+/g, " ");
  const LT = (target: string, label = target) => L(target, label, true);

  // Skills: a table with the pool each rolls, two skills per row when there are many.
  const skills = Object.keys(n.skills).map((name) => ix.findSkill(name)).filter((s): s is NonNullable<typeof s> => !!s).sort((a, b) => a.display.localeCompare(b.display));
  out.push(minion ? `### Skills (group of ${n.groupSize})` : "### Skills", "");
  if (!skills.length) out.push("None.", "");
  else {
    if (minion) out.push(`Group skills roll at rank ${Math.min(5, n.groupSize - 1)}; each minion lost lowers it by 1.`, "");
    const cellsOf = (sk: (typeof skills)[number]) => {
      const p = rules.skillPool(c, sk);
      return [`${LT(sk.name, sk.display)} (${CHAR_ABBR[sk.char]})`, String(rules.skillRank(c, sk.name)), dice(p.proficiency, p.ability)];
    };
    const pairs = skills.length > 6;
    out.push(pairs ? "| Skill | Rank | Dice | Skill | Rank | Dice |" : "| Skill | Rank | Dice |", pairs ? "|:--|:-:|:--|:--|:-:|:--|" : "|:--|:-:|:--|");
    const half = Math.ceil(skills.length / 2);
    if (pairs) for (let i = 0; i < half; i++) out.push(`| ${[...cellsOf(skills[i]), ...(skills[i + half] ? cellsOf(skills[i + half]) : ["", "", ""])].join(" | ")} |`);
    else for (const sk of skills) out.push(`| ${cellsOf(sk).join(" | ")} |`);
    out.push("");
  }

  // Talents and abilities: one per line, name first.
  if (n.talents.length) {
    out.push("### Talents", "");
    for (const t of n.talents) {
      const tal = ix.talent.get(t.name);
      const label = tal?.display ?? t.name.replace(/ talent$/, "");
      const head = `**${tal && !tal.fromDataset ? L(t.name, label) : t.link ? L(t.link, label) : label}${t.ranks > 1 || tal?.ranked ? ` ${t.ranks}` : ""}**`;
      const text = t.text || (opt.talentText && tal?.description ? shortText(tal.description) : "");
      out.push(`- ${head}${text ? ` — ${sentenceCase(text)}` : ""}`);
    }
    out.push("");
  }
  if (n.abilities.length) {
    out.push("### Abilities", "");
    for (const a of n.abilities) out.push(`- **${a.name}**${a.text ? ` — ${sentenceCase(a.text)}` : ""}`);
    out.push("");
  }

  // Weapons: a table like the player-character sheet's.
  const known = (i: Item) => !i.custom && (i.kind === "weapon" ? ix.weapon.has(i.name) : i.kind === "armour" ? ix.armour.has(i.name) : ix.gear.has(i.name));
  const extrasOf = (i: Item, inTable: boolean) => [...i.attachments.map((a) => (ix.attachment.has(a.name) ? L(a.name, a.name, inTable) : a.name)), ...(i.tweaks ?? []).map((t) => TWEAK_LABEL[t.effect]), i.notes.replace(/\s*\n+\s*/g, " ").trim()].filter(Boolean);
  const weapons = c.inventory.filter((i) => i.kind === "weapon");
  if (weapons.length) {
    out.push("### Weapons", "", "| Weapon | Skill | Damage | Crit | Range | Qualities | Dice |", "|:--|:--|:-:|:-:|:--|:--|:--|");
    for (const i of weapons) {
      const st = itemStats(i, ix);
      const sk = ix.findSkill(st.skill);
      const dmg = st.addsBrawn ? rules.char(c, "brawn") + st.damage : st.damage;
      const p = sk ? rules.skillPool(c, sk) : null;
      const name = `${known(i) ? LT(i.name) : cell(i.name)}${i.qty > 1 ? ` ×${i.qty}` : ""}`;
      out.push(`| ${name} | ${sk ? LT(sk.name, sk.display) : cell(st.skill)} | ${dmg} | ${st.crit ?? "—"} | ${cell(st.range)} | ${cell([...st.qualities, ...st.notes.map(unlink), ...extrasOf(i, true)].join(", "))} | ${p ? dice(p.proficiency, p.ability) : ""} |`);
    }
    out.push("");
  }
  const rest = c.inventory.filter((i) => i.kind !== "weapon");
  if (rest.length) {
    out.push("### Armour & gear", "");
    for (const i of rest) {
      const st = itemStats(i, ix);
      const name = `**${known(i) ? L(i.name) : i.name}**${i.qty > 1 ? ` ×${i.qty}` : ""}`;
      const bits = [...(i.kind === "armour" ? [`+${st.soak} soak, +${st.defense} defence`] : []), ...extrasOf(i, false)];
      out.push(`- ${name}${bits.length ? ` — ${bits.join("; ")}` : ""}`);
    }
    out.push("");
  }

  if (n.tactics) out.push("## Tactics", "", n.tactics, "");
  for (const m of c.motivations) out.push(`- **${m.kind}:** ${m.name}${m.notes ? ` — ${m.notes}` : ""}`);
  if (c.motivations.length) out.push("");
  const sp = rules.species(c);
  if (sp?.abilities && opt.talentText) out.push(`## Species abilities (${L(c.species)})`, "", opt.links ? sp.abilities : unlink(sp.abilities), "");
  const desc = c.description;
  const looks = (["gender", "age", "height", "build", "hair", "eyes"] as const).filter((k) => desc[k]).map((k) => `**${k[0].toUpperCase() + k.slice(1)}:** ${desc[k]}`);
  if (looks.length || desc.features || desc.background) {
    out.push("## Description", "");
    if (looks.length) out.push(looks.join(" · "), "");
    if (desc.features) out.push(desc.features, "");
    if (desc.background) out.push(desc.background, "");
  }
  return out.join("\n");
}
