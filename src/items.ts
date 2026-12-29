// Effective stats of an owned item: vault stats (or custom ones), any manual overrides,
// then attachments' base modifiers and installed modification options.
import type { Index } from "./compendium";
import type { Item, ItemTweak, TweakEffect } from "./model";

export const TWEAK_LABEL: Record<TweakEffect, string> = {
  "damage+1": "damage +1", "crit-1": "crit −1 (min 1)", "enc-2": "encumbrance −2 (min 1)",
  "defense+1": "defence +1", "soak+1": "soak +1", "hp+1": "hard points +1",
};
/**
 * Talents that modify a piece of personal equipment. `uses`: how many items per rank ("ranks"), or unlimited.
 * `perItem`: how many times one item can take it.
 */
export const TALENT_TWEAKS: Record<string, { effects: Record<Item["kind"], TweakEffect[]>; uses: "ranks" | "unlimited"; perItem: number; note: string }> = {
  "Jury Rigged talent": {
    effects: { weapon: ["damage+1", "crit-1", "enc-2"], armour: ["defense+1", "enc-2"], gear: [] },
    uses: "ranks", perItem: 1, note: "One personal weapon or armour per rank; only while the character uses it.",
  },
  "Tinkerer talent": {
    effects: { weapon: ["hp+1"], armour: ["hp+1"], gear: ["hp+1"] },
    uses: "ranks", perItem: 1, note: "+1 hard point on one item per rank, once per item.",
  },
  "Intuitive Improvements talent": {
    effects: { weapon: ["hp+1"], armour: ["hp+1"], gear: ["hp+1"] },
    uses: "unlimited", perItem: 2, note: "Spend 2 Force points after a repair/craft check: +1 hard point, at most +2 per item.",
  },
};
export const OTHER_TWEAKS: TweakEffect[] = ["damage+1", "crit-1", "enc-2", "defense+1", "soak+1", "hp+1"];

export function applyTweak(st: ItemStats, t: ItemTweak) {
  switch (t.effect) {
    case "damage+1": st.damage += 1; break;
    case "crit-1": if (st.crit != null) st.crit = Math.max(1, st.crit - 1); break;
    case "enc-2": if (st.encumbrance != null) st.encumbrance = Math.max(1, st.encumbrance - 2); break;
    case "defense+1": st.defense += 1; break;
    case "soak+1": st.soak += 1; break;
    case "hp+1": st.hardPoints = (st.hardPoints ?? 0) + 1; break;
  }
}

export interface ItemStats {
  skill: string; damage: number; addsBrawn: boolean; crit: number | null; range: string;
  qualities: string[]; encumbrance: number | null; soak: number; defense: number; hardPoints: number | null;
  price: number | null;
  /** Hands needed: rule of thumb Ranged (Heavy) and Gunnery take two, everything else one; a Pistol Grip makes it one. */
  hands: number;
  /** Attachment effects the builder couldn't turn into numbers, to show next to the item. */
  notes: string[];
}

const unlink = (s: string) => s.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\*\*/g, "");

/** Merge a quality like "Pierce 2" into a list, adding to an existing rating. */
export function addQuality(list: string[], name: string, n: number | null) {
  const i = list.findIndex((q) => q.toLowerCase().replace(/\s+\d+$/, "") === name.toLowerCase());
  if (i < 0) { list.push(n == null ? name : `${name} ${n}`); return; }
  const m = /^(.*?)\s+(\d+)$/.exec(list[i]);
  if (m && n != null) list[i] = `${m[1]} ${Number(m[2]) + n}`;
}

/**
 * Apply one effect text (an attachment's base modifiers, or one modification option) to the stats.
 * Recognises the common forms; returns false when nothing could be applied so the text is shown instead.
 */
export function applyEffect(st: ItemStats, raw: string, times = 1): boolean {
  const text = unlink(raw);
  let hit = false;
  for (const clause of text.split(/[,;]|\.\s/)) {
    const c = clause.trim();
    if (!c || /\b(versus|against|when|while|if|personal scale|planetary scale)\b/i.test(c)) continue;
    let m: RegExpExecArray | null;
    if ((m = /^Damage\s*([+-]\d+)/i.exec(c)) || (m = /increases? (?:the weapon'?s? )?(?:base )?damage by \+?(\d+)/i.exec(c))) { st.damage += Number(m[1]) * times; hit = true; }
    else if ((m = /decreases? (?:the weapon'?s? )?(?:base )?damage by (\d+)/i.exec(c))) { st.damage -= Number(m[1]) * times; hit = true; }
    else if ((m = /^(?:Critical|Crit)(?: Rating)?\s*-(\d+)/i.exec(c)) || (m = /(?:decreases?|reduces?|lowers?) (?:the weapon'?s? )?crit(?:ical)?(?: rating)? by (\d+)/i.exec(c))) {
      if (st.crit != null) st.crit = Math.max(1, st.crit - Number(m[1]) * times); hit = true;
    }
    else if ((m = /^(?:Critical|Crit)(?: Rating)?\s*\+(\d+)/i.exec(c))) { if (st.crit != null) st.crit += Number(m[1]) * times; hit = true; }
    else if ((m = /^(?:Item|Weapon|Armou?r) Quality \(([A-Za-z' -]+?)\s*\+?(\d+)?\)/i.exec(c))) { for (let k = 0; k < times; k++) addQuality(st.qualities, m[1].trim(), m[2] ? Number(m[2]) : null); hit = true; }
    else if ((m = /^(?:Hard Points?|HP)\s*([+-]\d+)/i.exec(c))) { st.hardPoints = (st.hardPoints ?? 0) + Number(m[1]) * times; hit = true; }
    else if ((m = /^(?:Encumbrance|ENC)\s*([+-]\d+)/i.exec(c))) { st.encumbrance = (st.encumbrance ?? 0) + Number(m[1]) * times; hit = true; }
    else if ((m = /^Soak\s*\+(\d+)/i.exec(c)) || (m = /increases? (?:the armou?r'?s? )?soak(?: value)? by \+?(\d+)/i.exec(c))) { st.soak += Number(m[1]) * times; hit = true; }
    else if ((m = /^(?:Ranged |Melee )?Defen[cs]e\s*\+(\d+)/i.exec(c)) || (m = /increases? (?:the armou?r'?s? )?(?:ranged |melee )?defen[cs]e by \+?(\d+)/i.exec(c))) { st.defense += Number(m[1]) * times; hit = true; }
    else if ((m = /^(Accurate|Pierce|Vicious|Breach|Disorient|Stun|Ensnare|Knockdown|Defensive|Deflection|Blast|Burn|Concussive|Sunder|Superior|Cortosis|Inaccurate|Cumbersome|Unwieldy)\s*([+-]?\d+)?$/i.exec(c))) {
      for (let k = 0; k < times; k++) addQuality(st.qualities, m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(), m[2] ? Number(m[2]) : null); hit = true;
    }
    else if ((m = /(?:grants?|gains?|gives?) (?:the (?:weapon|armou?r) )?the ([A-Z][A-Za-z]+)(?: (\d+))? quality/i.exec(c))) { addQuality(st.qualities, m[1], m[2] ? Number(m[2]) : null); hit = true; }
  }
  return hit;
}

export function itemStats(i: Item, ix: Index): ItemStats {
  const w = i.kind === "weapon" ? ix.weapon.get(i.name) : undefined;
  const a = i.kind === "armour" ? ix.armour.get(i.name) : undefined;
  const g = i.kind === "gear" ? ix.gear.get(i.name) : undefined;
  const st: ItemStats = {
    skill: w?.skill ?? "", damage: w?.damage ?? 0, addsBrawn: w?.addsBrawn ?? false, crit: w?.crit ?? null,
    range: w?.range ?? "", qualities: [...(w?.special ?? [])], encumbrance: w?.encumbrance ?? a?.encumbrance ?? g?.encumbrance ?? null,
    soak: a?.soak ?? 0, defense: a?.defense ?? 0, hardPoints: w?.hardPoints ?? a?.hardPoints ?? null,
    price: w?.price ?? a?.price ?? g?.price ?? null, hands: 1, notes: [],
  };
  // Manual stats (custom items, or overrides on vault items).
  const s = i.stats ?? {};
  if (s.skill !== undefined) st.skill = s.skill;
  if (s.damage !== undefined) st.damage = s.damage;
  if (s.addsBrawn !== undefined) st.addsBrawn = s.addsBrawn;
  if (s.crit !== undefined) st.crit = s.crit;
  if (s.range !== undefined) st.range = s.range;
  if (s.special !== undefined) st.qualities = s.special.split(",").map((x) => x.trim()).filter(Boolean);
  if (s.encumbrance !== undefined) st.encumbrance = s.encumbrance;
  if (s.soak !== undefined) st.soak = s.soak;
  if (s.defense !== undefined) st.defense = s.defense;
  if (s.hardPoints !== undefined) st.hardPoints = s.hardPoints;
  if (s.price !== undefined) st.price = s.price;
  for (const t of i.tweaks ?? []) applyTweak(st, t);

  for (const att of i.attachments) {
    const def = ix.attachment.get(att.name);
    if (!def) continue;
    if (def.base && !applyEffect(st, def.base)) st.notes.push(`${att.name}: ${unlink(def.base)}`);
    for (const [opt, n] of Object.entries(att.mods ?? {})) {
      if (!n) continue;
      if (!applyEffect(st, opt, n)) st.notes.push(`${att.name} mod${n > 1 ? ` ×${n}` : ""}: ${unlink(opt)}`);
    }
  }
  if (i.kind === "weapon") {
    st.hands = s.hands ?? (i.attachments.some((x) => /pistol grip/i.test(x.name)) ? 1 : /ranged \(heavy\)|gunnery/i.test(st.skill) ? 2 : 1);
  }
  return st;
}

export function hardPointsUsed(i: Item, ix: Index) {
  return i.attachments.reduce((a, x) => a + (ix.attachment.get(x.name)?.hardPoints ?? 0), 0);
}
