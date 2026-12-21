// Upgrade presets from vault notes written like the wiki's Droid Hardware page:
//   ### ADAPTIVE OPTICS / **Modifiers:** … Cunning +1 / **XP Cost:** 25
import { CHARS, CharKey, Index } from "./compendium";
import type { Upgrade } from "./model";
import { findTalent } from "./npc";

const CHAR_WORD: Record<string, CharKey> = { brawn: "brawn", agility: "agility", intellect: "intellect", cunning: "cunning", willpower: "willpower", presence: "presence" };
const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (m) => m.toUpperCase());

export interface UpgradePreset { source: string; upgrade: Upgrade; }

export function parseUpgradeNote(text: string, ix: Index, source: string): UpgradePreset[] {
  const out: UpgradePreset[] = [];
  const parts = text.split(/^###\s+/m).slice(1);
  for (const part of parts) {
    const name = titleCase(part.split("\n")[0].trim());
    const mods = /\*\*Modifiers:\*\*\s*([^\n]*)/.exec(part)?.[1].replace(/\\\s*$/, "").trim();
    const cost = /\*\*XP (?:Cost|Change):\*\*\s*(?:Gain\s+)?(-?\d+)/i.exec(part);
    if (!mods || !cost) continue;
    const u: Upgrade = { name, cost: /Gain/i.test(cost[0]) ? -Number(cost[1]) : Number(cost[1]), chars: {}, skills: [], talents: [], notes: "" };
    let rest = mods;
    for (const m of mods.matchAll(/\b(Brawn|Agility|Intellect|Cunning|Willpower|Presence)\s*\+(\d)/gi)) {
      const k = CHAR_WORD[m[1].toLowerCase()];
      u.chars[k] = (u.chars[k] ?? 0) + Number(m[2]);
      rest = rest.replace(m[0], "");
    }
    // "Rank in [[A]] and [[B]]." / "1 rank each in A, B, and C." → skills or talents, by name.
    for (const m of mods.matchAll(/\b(?:\d+\s+)?ranks?\s+(?:each\s+)?in\s+([^.]*)\.?/gi)) {
      const names = [...m[1].matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)].map((x) => x[1]);
      const plain = names.length ? names : m[1].split(/,\s*(?:and\s+)?|\s+and\s+/).map((x) => x.trim()).filter(Boolean);
      let all = true;
      for (const n of plain) {
        const sk = ix.findSkill(n);
        if (sk) { u.skills.push(sk.name); continue; }
        const t = ix.talent.has(n) ? n : findTalent(ix, n.replace(/ talent$/i, ""));
        if (t) u.talents.push(t); else all = false;
      }
      // Keep the wording when something is left to choose ("3 Knowledge skills of your choice").
      if (all) rest = rest.replace(m[0], "");
    }
    u.notes = rest.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2").replace(/\[\[([^\]]+)\]\]/g, "$1").replace(/\s*\.\s*\./g, ".").replace(/^[\s.;,]+|[\s;,]+$/g, "").trim();
    out.push({ source, upgrade: u });
  }
  return out;
}
export { CHARS };
