// Renders a Character as a Markdown character sheet with wikilinks into the rules vault.
import { CHARS, CHAR_ABBR, Skill } from "./compendium";
import { Linker } from "./links";
import type { Character, Item } from "./model";
import { TWEAK_LABEL, itemStats } from "./items";
import { nodeId, treeCost } from "./powers";
import { Rules, talentCost } from "./rules";

export interface SheetOptions {
  /** Link names to their vault notes. Off = plain text (for sheets shared outside the vault). */
  links: boolean;
  /** Where links point (overrides `links`): vault notes, the online wiki, or none. */
  linker?: Linker;
  /** Include each talent's full rules text under its name. */
  talentText: boolean;
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n+/g, " ");
const CHAR_NAME: Record<string, string> = {
  brawn: "Brawn", agility: "Agility", intellect: "Intellect", cunning: "Cunning", willpower: "Willpower", presence: "Presence",
};

export const unlink = (s: string) => s.replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (_m, a: string, b: string) => b || a);

export const linkerFor = (opt: SheetOptions) => opt.linker ?? new Linker(opt.links ? "vault" : "none");

export function dice(proficiency: number, ability: number) {
  return "🟡".repeat(proficiency) + "🟢".repeat(ability) || "—";
}

/** The portrait line at the top of a sheet (vault image or URL), or nothing. */
export function portraitMd(c: Character, width = 260): string[] {
  const p = c.portrait?.trim();
  if (!p) return [];
  return [/^https?:\/\//i.test(p) ? `![${c.name}|${width}](${p})` : `![[${p}|${width}]]`, ""];
}

export function renderSheet(c: Character, rules: Rules, opt: SheetOptions): string {
  const ix = rules.ix;
  // In a table cell the alias pipe must be escaped, or it splits the cell.
  const lk = linkerFor(opt);
  const L = (target: string, label = target, inTable = false) => lk.link(target, label, inTable);
  const LT = (target: string, label = target) => L(target, label, true);
  const out: string[] = [];
  const d = rules.derived(c);
  const xp = rules.xpBreakdown(c);
  const career = rules.career(c);
  const careerSkills = rules.careerSkills(c);

  // No H1: Obsidian shows the note title (the character's name) already.
  const idLine = [
    c.species ? L(c.species) : "—",
    career ? L(career.note, career.name) : c.career || "—",
    c.specs.map((s) => (ix.spec.get(s.name)?.fromDataset ? s.name : L(s.name))).join(", ") || "—",
  ].join(" · ");
  out.push(...portraitMd(c));
  out.push(`> [!abstract] ${idLine}`);
  const meta = [c.player && `**Player:** ${c.player}`, `**Setting:** ${c.game}`, c.mcam && "**Homebrew:** Memory Cores and Motivators", `**XP:** ${xp.total} earned · ${xp.available} unspent`, `**Credits:** ${c.credits.toLocaleString("en-GB")}`].filter(Boolean);
  out.push(`> ${meta.join(" · ")}`, "");

  // Characteristics
  out.push("## Characteristics", "");
  out.push(`| ${CHARS.map((k) => L(CHAR_NAME[k], CHAR_NAME[k], true)).join(" | ")} |`);
  out.push(`|${CHARS.map(() => ":-:").join("|")}|`);
  out.push(`| ${CHARS.map((k) => `**${rules.char(c, k)}**`).join(" | ")} |`, "");

  out.push(`| Wounds | Strain | Soak | Defence (M / R) | Encumbrance | Force rating |`);
  out.push(`|:-:|:-:|:-:|:-:|:-:|:-:|`);
  out.push(`| ${d.wounds} | ${d.strain} | ${d.soak} | ${d.defMelee} / ${d.defRanged} | ${d.encumbrance} / ${d.encThreshold} | ${d.forceRating || "—"} |`, "");

  // Skills
  out.push("## Skills", "");
  for (const type of ["General", "Combat", "Knowledge"] as const) {
    const list = ix.c.skills.filter((s) => s.type === type);
    out.push(`| ${type} skill | Career | Rank | Dice |`, "|:--|:-:|:-:|:--|");
    for (const s of list) out.push(skillRow(s));
    out.push("");
  }
  function skillRow(s: Skill) {
    const rank = rules.skillRank(c, s.name);
    const p = rules.skillPool(c, s);
    const label = `${LT(s.name, s.display)} (${CHAR_ABBR[s.char]})`;
    const name = rank ? `**${label}**` : label;
    return `| ${name} | ${careerSkills.has(s.name) ? "●" : ""} | ${rank || ""} | ${dice(p.proficiency, p.ability)} |`;
  }

  // Weapons (stats include attachments and installed mods)
  const nameOf = (i: Item, inTable: boolean) => {
    const known = !i.custom && (i.kind === "weapon" ? ix.weapon.has(i.name) : i.kind === "armour" ? ix.armour.has(i.name) : ix.gear.has(i.name));
    return known ? L(i.name, i.name, inTable) : inTable ? cell(i.name) : i.name;
  };
  const attText = (i: Item, inTable: boolean) => i.attachments.map((a) => {
    const mods = Object.entries(a.mods ?? {}).filter(([, n]) => n).map(([t, n]) => `${unlink(t)}${n > 1 ? ` ×${n}` : ""}`);
    const nm = ix.attachment.has(a.name) ? L(a.name, a.name, inTable) : a.name;
    return mods.length ? `${nm} [${mods.join("; ")}]` : nm;
  });
  const oneLine = (x: string) => x.replace(/\s*\n+\s*/g, " ").trim();
  const tweakText = (i: Item) => (i.tweaks ?? []).map((t) => `${t.source === "Other" ? "Other" : ix.talent.get(t.source)?.display ?? t.source.replace(/ talent$/, "")}: ${TWEAK_LABEL[t.effect]}`);
  const weapons = c.inventory.filter((i) => i.kind === "weapon");
  if (weapons.length) {
    out.push("## Weapons", "");
    out.push("| Weapon | Skill | Damage | Crit | Range | Special | Dice |", "|:--|:--|:-:|:-:|:--|:--|:--|");
    for (const i of weapons) {
      const st = itemStats(i, ix);
      const s = ix.findSkill(st.skill);
      const dmg = st.addsBrawn ? rules.char(c, "brawn") + st.damage : st.damage;
      const p = s ? rules.skillPool(c, s) : null;
      const special = [...st.qualities, ...attText(i, true).map((x) => `+${x}`), ...tweakText(i), ...st.notes.map(unlink), oneLine(i.notes)].filter(Boolean).join(", ");
      out.push(`| ${nameOf(i, true)}${i.qty > 1 ? ` ×${i.qty}` : ""} | ${s ? LT(s.name, s.display) : cell(st.skill)} | ${dmg}${st.addsBrawn ? ` (Br+${st.damage})` : ""} | ${st.crit ?? "—"} | ${cell(st.range)} | ${cell(special)} | ${p ? dice(p.proficiency, p.ability) : ""} |`);
    }
    out.push("");
  }

  // Armour & gear
  const armour = c.inventory.filter((i) => i.kind === "armour");
  const gear = c.inventory.filter((i) => i.kind === "gear");
  if (armour.length || gear.length) {
    out.push("## Armour & gear", "");
    for (const i of armour) {
      const st = itemStats(i, ix);
      const extra = [...st.qualities, ...attText(i, false), ...tweakText(i), ...st.notes.map(unlink), oneLine(i.notes)].filter(Boolean);
      out.push(`- ${i.equipped ? "**Worn:** " : ""}${nameOf(i, false)} — soak ${st.soak}, defence ${st.defense}${extra.length ? `; ${extra.join("; ")}` : ""}`);
    }
    for (const i of gear) {
      const extra = [...attText(i, false), ...tweakText(i), oneLine(i.notes)].filter(Boolean);
      out.push(`- ${nameOf(i, false)}${i.qty > 1 ? ` ×${i.qty}` : ""}${extra.length ? ` — ${extra.join("; ")}` : ""}`);
    }
    out.push("");
  }

  // Talents
  const ranks = rules.talentRanks(c);
  if (ranks.size) {
    out.push("## Talents", "");
    for (const [note, r] of [...ranks].sort((a, b) => a[1].label.localeCompare(b[1].label))) {
      const t = ix.talent.get(note);
      const from = [...(c.extraTalents ?? []).filter((x) => x.name === note && x.source).map((x) => x.source), ...(c.upgrades ?? []).filter((u) => u.talents.includes(note)).map((u) => u.name)];
      const head = `- **${t && !t.fromDataset ? L(note, r.label) : r.label}**${r.ranks > 1 || t?.ranked ? ` ${r.ranks}` : ""}${t?.activation ? ` · *${t.activation}*` : ""}${from.length ? ` · from ${from.join(", ")}` : ""}`;
      out.push(head);
      if (opt.talentText && t?.description) {
        out.push("");
        for (const para of t.description.split(/\n\s*\n/)) out.push(...para.split("\n").map((l) => `  ${lk.text(l)}`), "");
      }
    }
    out.push("");
  }

  // Specialisation trees, as bought
  if (c.specs.length) {
    out.push("## Specialisations", "");
    for (const e of c.specs) {
      const sp = ix.spec.get(e.name);
      const spx = ix.spec.get(e.name);
      out.push(`### ${spx && !spx.fromDataset ? L(e.name) : e.name}${e.cost ? ` (${e.cost} XP)` : " (starting)"}`, "");
      if (!sp) continue;
      out.push("| XP | | | | |", "|:-:|:--|:--|:--|:--|");
      for (let row = 0; row < 5; row++) {
        const cells = [0, 1, 2, 3].map((col) => {
          const i = row * 4 + col;
          const t = sp.tree[i];
          const linked = ix.talent.has(t.talent) && !ix.talent.get(t.talent)!.fromDataset ? LT(t.talent, t.label) : cell(t.label);
          return e.talents.includes(i) ? `✅ **${linked}**` : `<span style="opacity:.55">${linked}</span>`;
        });
        out.push(`| ${talentCost(row * 4)} | ${cells.join(" | ")} |`);
      }
      out.push("");
    }
  }

  // Force powers, signature abilities, other XP
  for (const [kind, title] of [["force", "Force powers"], ["signature", "Signature abilities"], ["other", "Other advancements"]] as const) {
    const ps = c.purchases.filter((p) => p.kind === kind);
    const trees = kind === "other" ? [] : c.powers.filter((p) => p.kind === kind && p.nodes.length);
    if (!ps.length && !trees.length) continue;
    out.push(`## ${title}`, "");
    const entryOf = (n: string) => (kind === "force" ? ix.forcePower.get(n) : kind === "signature" ? ix.signature.get(n) : undefined);
    const known = (n: string) => { const e = entryOf(n); return !!e && !e.fromDataset; };
    for (const p of trees) {
      const t = rules.powerTree(p.kind, p.name);
      const bought = (t?.nodes ?? []).filter((n) => p.nodes.includes(nodeId(n))).sort((a, b) => a.row - b.row || a.col - b.col);
      out.push(`### ${known(p.name) ? L(p.name) : p.name} *(${treeCost(t, p.nodes)} XP)*`, "");
      for (const n of bought) {
        out.push(`- **${n.name}** *(${n.cost} XP)*`);
        if (opt.talentText && n.description) out.push("", ...n.description.split("\n").map((l) => `  ${l}`), "");
      }
      out.push("");
    }
    for (const p of ps) out.push(`- **${known(p.name) ? L(p.name) : p.name}**${p.detail ? ` — ${p.detail}` : ""} *(${p.cost} XP)*`);
    out.push("");
  }

  // Upgrades (droid hardware, programming, cybernetics)
  if (c.upgrades?.length) {
    out.push("## Upgrades", "");
    for (const u of c.upgrades) {
      const bits = [
        ...CHARS.filter((k) => u.chars[k]).map((k) => `${CHAR_NAME[k]} ${u.chars[k]! > 0 ? "+" : ""}${u.chars[k]}`),
        ...u.skills.map((sk) => `${L(sk, ix.findSkill(sk)?.display ?? sk)} +1`),
        ...u.talents.map((t) => (ix.talent.has(t) && !ix.talent.get(t)!.fromDataset ? L(t, ix.talent.get(t)!.display) : t)),
        u.notes.replace(/\s*\n+\s*/g, " ").trim(),
      ].filter(Boolean);
      out.push(`- **${u.name || "Upgrade"}** *(${u.cost} XP)*${bits.length ? ` — ${bits.join("; ")}` : ""}`);
    }
    out.push("");
  }

  // Story
  const story: string[] = [];
  for (const o of c.obligations) story.push(`- **Obligation (${o.type}):** ${o.value}${o.notes ? ` — ${o.notes}` : ""}`);
  for (const o of c.duties) story.push(`- **Duty (${o.type}):** ${o.value}${o.notes ? ` — ${o.notes}` : ""}`);
  if (c.morality) story.push(`- **Morality:** ${c.morality.value} (${c.morality.strength || "?"} / ${c.morality.weakness || "?"})`);
  for (const m of c.motivations) story.push(`- **${m.kind}:** ${m.name}${m.notes ? ` — ${m.notes}` : ""}`);
  if (story.length) out.push("## Motivations & obligations", "", ...story, "");

  const sp = rules.species(c);
  if (sp?.abilities || c.speciesNotes) {
    out.push(`## Species abilities (${L(c.species)})`, "");
    if (sp?.abilities) out.push(lk.text(sp.abilities));
    if (c.speciesNotes) out.push("", c.speciesNotes);
    out.push("");
  }

  const desc = c.description;
  const looks = (["gender", "age", "height", "build", "hair", "eyes"] as const).filter((k) => desc[k]).map((k) => `**${k[0].toUpperCase() + k.slice(1)}:** ${desc[k]}`);
  if (looks.length || desc.features || desc.background) {
    out.push("## Description", "");
    if (looks.length) out.push(looks.join(" · "), "");
    if (desc.features) out.push(desc.features, "");
    if (desc.background) out.push(desc.background, "");
  }

  // XP ledger
  out.push("## Experience", "");
  out.push(`| Source | XP |`, `|:--|--:|`);
  out.push(`| Starting (${c.xpStart == null ? "species" : "set"}) | ${c.xpStart ?? sp?.xp ?? 0} |`);
  for (const b of c.xpBonus) out.push(`| ${cell(b.label)} | ${b.amount} |`);
  for (const a of c.xpLog) out.push(`| ${cell([a.date, a.note].filter(Boolean).join(" — ") || "Award")} | ${a.amount} |`);
  out.push(`| **Total earned** | **${xp.total}** |`, "");
  out.push(`Spent ${xp.spent}: characteristics ${xp.characteristics}, skills ${xp.skills}, specialisations ${xp.specializations}, talents ${xp.talents}${(c.extraTalents ?? []).some((t) => t.cost) ? ` (${(c.extraTalents ?? []).reduce((a, t) => a + t.cost, 0)} outside the trees)` : ""}` +
    `${xp.force ? `, Force ${xp.force}` : ""}${xp.signature ? `, signature ${xp.signature}` : ""}${xp.upgrades ? `, upgrades ${xp.upgrades}` : ""}${xp.other ? `, other ${xp.other}` : ""}. **Unspent: ${xp.available}.**`, "");

  return lk.text(out.join("\n"));
}
