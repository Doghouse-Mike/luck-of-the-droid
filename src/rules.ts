// FFG Star Wars RPG (EotE / AoR / FaD core rules) cost and derived-stat calculations.
// Numbers here are the core rulebooks' character creation & advancement rules.
import { CHARS, CharKey, Index, Skill, Spec } from "./compendium";
import { Character, isNpc } from "./model";
import { TALENT_TWEAKS, hardPointsUsed, itemStats } from "./items";
import { connected, treeCost } from "./powers";

export const CREATION_SKILL_CAP = 2;
export const SKILL_CAP = 5;
export const CREATION_CHAR_CAP = 5;
export const CHAR_CAP = 6;
/** Core rules: melee and ranged defence never exceed 4. */
export const DEFENCE_CAP = 4;

export const talentRow = (cell: number) => Math.floor(cell / 4);
export const talentCost = (cell: number) => 5 * (talentRow(cell) + 1);

/** Buying a characteristic to rank n costs 10 × n (creation only). */
export function charStepCost(newRank: number) { return 10 * newRank; }
/** Buying a skill to rank n costs 5 × n, +5 if it is not a career skill. */
export function skillStepCost(newRank: number, career: boolean) { return 5 * newRank + (career ? 0 : 5); }
/** The k-th specialisation (k ≥ 2) costs 10 × k, +10 if it is outside the character's career. */
export function specCostFor(k: number, inCareer: boolean) { return 10 * k + (inCareer ? 0 : 10); }

export class Rules {
  constructor(readonly ix: Index) {}

  species(c: Character) { return this.ix.species.get(c.species); }
  /** Hands: two, four for species with Additional Limbs, plus any added (cybernetic arms). */
  handsAvailable(c: Character) { return (/additional limbs/i.test(this.species(c)?.abilities ?? "") ? 4 : 2) + (c.extraHands ?? 0); }
  handsInUse(c: Character) { return c.inventory.filter((i) => i.kind === "weapon" && i.inHand && i.equipped).reduce((a, i) => a + itemStats(i, this.ix).hands, 0); }
  career(c: Character) { return this.ix.career.get(c.career); }

  baseChar(c: Character, k: CharKey) { return this.species(c)?.chars[k] ?? 2; }
  char(c: Character, k: CharKey) { if (isNpc(c)) return c.npc.chars[k] ?? 1; return this.baseChar(c, k) + (c.charBuys[k] ?? 0) + (c.charBonus[k] ?? 0) + this.dedication(c, k) + this.upgradeChar(c, k); }

  /** Characteristic increases from upgrades (droid hardware, cybernetics…). */
  upgradeChar(c: Character, k: CharKey) { return (c.upgrades ?? []).reduce((a, u) => a + (u.chars[k] ?? 0), 0); }
  /** Rank cap for one skill: 5 after creation; 2 during it, or 3 when an upgrade grants ranks in it
   *  (Memory Cores and Motivators: programming ranks stack with career/specialisation ranks to a maximum of 3). */
  skillCap(c: Character, skill: string) { return c.creationDone ? SKILL_CAP : c.mcam && this.grantedRanks(c, skill) ? CREATION_SKILL_CAP + 1 : CREATION_SKILL_CAP; }
  /** Skill ranks granted by upgrades. */
  grantedRanks(c: Character, skill: string) { return (c.upgrades ?? []).reduce((a, u) => a + u.skills.filter((s) => s === skill).length, 0); }

  /** Dedication ranks whose chosen characteristic is k. */
  dedication(c: Character, k: CharKey) {
    let n = 0;
    for (const e of c.specs) {
      const sp = this.ix.spec.get(e.name); if (!sp) continue;
      for (const i of e.talents) if (sp.tree[i]?.talent === "Dedication talent" && e.choices?.[i] === k) n++;
    }
    return n;
  }

  careerSkills(c: Character): Set<string> {
    const s = new Set<string>(this.career(c)?.skills ?? []);
    for (const e of c.specs) for (const k of this.ix.spec.get(e.name)?.bonusSkills ?? []) s.add(k);
    for (const k of c.extraCareerSkills) s.add(k);
    return s;
  }

  isInCareer(c: Character, spec: Spec) {
    return spec.universal || (!!c.career && spec.careers.includes(c.career));
  }
  nextSpecCost(c: Character, spec: Spec) { return specCostFor(c.specs.length + 1, this.isInCareer(c, spec)); }

  skillRank(c: Character, name: string) {
    if (isNpc(c)) {
      if (!(name in c.npc.skills)) return 0;
      // Minion groups: a group skill's rank is one less than the number of minions (max 5).
      return c.npc.type === "Minion" ? Math.max(0, Math.min(SKILL_CAP, c.npc.groupSize - 1)) : c.npc.skills[name];
    }
    const e = c.skills[name]; return (e?.free ?? 0) + (e?.bought ?? 0) + this.grantedRanks(c, name); }

  skillXp(c: Character, name: string, career = this.careerSkills(c).has(name)) {
    const e = c.skills[name]; if (!e) return 0;
    let xp = 0;
    const start = (e.free ?? 0) + this.grantedRanks(c, name); // bought ranks sit on top of free and granted ones
    for (let r = start + 1; r <= start + (e.bought ?? 0); r++) xp += skillStepCost(r, career);
    return xp;
  }

  /** Ranks per talent note across every tree (ranked talents stack). */
  talentRanks(c: Character): Map<string, { ranks: number; label: string }> {
    const m = new Map<string, { ranks: number; label: string }>();
    if (isNpc(c)) {
      for (const t of c.npc.talents) {
        const cur = m.get(t.name);
        m.set(t.name, { ranks: (cur?.ranks ?? 0) + Math.max(1, t.ranks), label: this.ix.talent.get(t.name)?.display ?? t.name.replace(/ talent$/, "") });
      }
      return m;
    }
    // Species-granted talents (only fixed ones; "A | B" choices go in the species notes).
    for (const t of this.species(c)?.freeTalents ?? []) {
      if (t.includes("|")) continue;
      const cur = m.get(t);
      m.set(t, { ranks: (cur?.ranks ?? 0) + 1, label: this.ix.talent.get(t)?.display ?? t.replace(/ talent$/, "") });
    }
    for (const u of c.upgrades ?? []) for (const t of u.talents) {
      const cur = m.get(t);
      m.set(t, { ranks: (cur?.ranks ?? 0) + 1, label: cur?.label ?? this.ix.talent.get(t)?.display ?? t.replace(/ talent$/, "") });
    }
    for (const t of c.extraTalents ?? []) {
      const cur = m.get(t.name);
      m.set(t.name, { ranks: (cur?.ranks ?? 0) + Math.max(1, t.ranks), label: cur?.label ?? this.ix.talent.get(t.name)?.display ?? t.name.replace(/ talent$/, "") });
    }
    for (const e of c.specs) {
      const sp = this.ix.spec.get(e.name); if (!sp) continue;
      for (const i of [...e.talents].sort((a, b) => a - b)) {
        const cell = sp.tree[i]; if (!cell) continue;
        const cur = m.get(cell.talent);
        m.set(cell.talent, { ranks: (cur?.ranks ?? 0) + 1, label: cur?.label ?? this.ix.talent.get(cell.talent)?.display ?? cell.label });
      }
    }
    return m;
  }
  ranksOf(c: Character, talentNote: string) { return this.talentRanks(c).get(talentNote)?.ranks ?? 0; }

  /** Neighbours of a cell that are joined to it: from the spec's link data, or every neighbour if unknown. */
  neighbours(spec: Spec | undefined, i: number): number[] {
    const row = Math.floor(i / 4), col = i % 4;
    const L = spec?.links;
    const out: number[] = [];
    if (row > 0 && (!L || L.down[row - 1][col])) out.push(i - 4);
    if (row < 4 && (!L || L.down[row][col])) out.push(i + 4);
    if (col > 0 && (!L || L.right[row][col - 1])) out.push(i - 1);
    if (col < 3 && (!L || L.right[row][col])) out.push(i + 1);
    return out;
  }

  /**
   * Can this tree cell be bought? Row 1 always; otherwise it must join (through bought boxes) to row 1.
   * Without link data in the note this assumes every neighbour is joined, so it can allow a buy
   * a real tree's gaps would forbid, never the reverse.
   */
  reachable(spec: Spec | undefined, owned: number[], cell: number) {
    return cell < 4 || this.connectedToTop(spec, [...owned, cell], cell);
  }

  /** Flood-fill from the top row over bought, joined boxes. */
  connectedToTop(spec: Spec | undefined, owned: number[], cell: number): boolean {
    const set = new Set(owned);
    const seen = new Set<number>();
    const stack = owned.filter((i) => i < 4);
    while (stack.length) {
      const i = stack.pop()!;
      if (seen.has(i)) continue;
      seen.add(i);
      for (const n of this.neighbours(spec, i)) if (set.has(n) && !seen.has(n)) stack.push(n);
    }
    return seen.has(cell);
  }

  xpAvailableTotal(c: Character) {
    const start = c.xpStart ?? this.species(c)?.xp ?? 0;
    return start + c.xpBonus.reduce((a, b) => a + b.amount, 0) + c.xpLog.reduce((a, b) => a + b.amount, 0);
  }

  xpBreakdown(c: Character) {
    let characteristics = 0;
    for (const k of CHARS) {
      const base = this.baseChar(c, k);
      for (let r = base + 1; r <= base + (c.charBuys[k] ?? 0); r++) characteristics += charStepCost(r);
    }
    const career = this.careerSkills(c);
    let skills = 0;
    for (const name of Object.keys(c.skills)) skills += this.skillXp(c, name, career.has(name));
    const specializations = c.specs.reduce((a, s) => a + s.cost, 0);
    const talents = c.specs.reduce((a, s) => a + s.talents.reduce((b, i) => b + talentCost(i), 0), 0) + (c.extraTalents ?? []).reduce((a, t) => a + t.cost, 0);
    const treeXp = (kind: "force" | "signature") => c.powers.filter((p) => p.kind === kind).reduce((a, p) => a + treeCost(this.powerTree(p.kind, p.name), p.nodes), 0);
    const force = treeXp("force") + c.purchases.filter((p) => p.kind === "force").reduce((a, p) => a + p.cost, 0);
    const signature = treeXp("signature") + c.purchases.filter((p) => p.kind === "signature").reduce((a, p) => a + p.cost, 0);
    const other = c.purchases.filter((p) => p.kind === "other").reduce((a, p) => a + p.cost, 0);
    const upgrades = (c.upgrades ?? []).reduce((a, u) => a + u.cost, 0);
    const spent = characteristics + skills + specializations + talents + force + signature + other + upgrades;
    const total = this.xpAvailableTotal(c);
    return { characteristics, skills, specializations, talents, force, signature, other, upgrades, spent, total, available: total - spent };
  }

  powerTree(kind: "force" | "signature", name: string) {
    return (kind === "force" ? this.ix.forcePower.get(name) : this.ix.signature.get(name))?.tree;
  }

  derived(c: Character) {
    const br = this.char(c, "brawn"), wil = this.char(c, "willpower");
    const sp = this.species(c);
    const r = (t: string) => this.ranksOf(c, t);
    // Carried armour counts as worn. The rules allow only one suit at a time; warnings() flags more than one.
    const worn = c.inventory.filter((i) => i.kind === "armour" && i.equipped).map((i) => itemStats(i, this.ix));
    const armourSoak = worn.reduce((a, x) => a + x.soak, 0);
    const armourDef = worn.reduce((m, x) => Math.max(m, x.defense), 0);
    let enc = 0;
    // Only carried items count (unticked = stowed, e.g. on the ship).
    for (const i of c.inventory.filter((x) => x.equipped)) {
      const e = itemStats(i, this.ix).encumbrance ?? 0;
      // Worn armour counts 3 less encumbrance than its listed value.
      enc += Math.max(0, e - (i.kind === "armour" && i.equipped ? 3 : 0)) * (i.qty || 1);
    }
    if (isNpc(c)) {
      const n = c.npc;
      // Worked-out values follow the player-character formulas; adversary stat blocks often differ, so each can be set.
      return {
        wounds: n.wounds ?? (n.type === "Minion" ? br + 3 : (sp?.wound ?? 10) + br + 2 * r("Toughened talent")),
        strain: n.type === "Nemesis" ? n.strain ?? (sp?.strain ?? 10) + wil + r("Grit talent") : 0,
        soak: n.soak ?? br + armourSoak + r("Enduring talent"),
        defMelee: n.defMelee ?? armourDef + r("Defensive talent"),
        defRanged: n.defRanged ?? armourDef + r("Defensive talent"),
        encumbrance: enc, encThreshold: 5 + br,
        forceRating: r("Force Rating talent") + c.forceRatingBase,
        obligation: 0, duty: 0,
      };
    }
    return {
      wounds: (sp?.wound ?? 10) + br + 2 * r("Toughened talent") + c.bonuses.wounds,
      strain: (sp?.strain ?? 10) + wil + r("Grit talent") + c.bonuses.strain,
      soak: br + armourSoak + r("Enduring talent") + c.bonuses.soak,
      defMelee: Math.min(DEFENCE_CAP, armourDef + r("Defensive talent") + c.bonuses.defMelee),
      defRanged: Math.min(DEFENCE_CAP, armourDef + r("Defensive talent") + c.bonuses.defRanged),
      encumbrance: enc,
      encThreshold: 5 + br,
      forceRating: Math.max(c.forceRatingBase, this.career(c)?.grantsForce || c.specs.some((e) => this.ix.spec.get(e.name)?.grantsForce) ? 1 : 0) + r("Force Rating talent"),
      obligation: c.obligations.reduce((a, o) => a + o.value, 0),
      duty: c.duties.reduce((a, o) => a + o.value, 0),
    };
  }

  /** Ability (green) and proficiency (yellow) dice for a characteristic + skill rank. */
  pool(charVal: number, rank: number) {
    return { proficiency: Math.min(charVal, rank), ability: Math.max(charVal, rank) - Math.min(charVal, rank) };
  }
  skillPool(c: Character, s: Skill) { return this.pool(this.char(c, s.char), this.skillRank(c, s.name)); }

  /** NPCs: only the checks that still apply without XP. */
  npcWarnings(c: Character & { npc: NonNullable<Character["npc"]> }): string[] {
    const w: string[] = [];
    const n = c.npc;
    if (c.species && !this.species(c)) w.push(`Species "${c.species}" isn't in the vault.`);
    for (const k of CHARS) if ((n.chars[k] ?? 0) < 1 || (n.chars[k] ?? 0) > 7) w.push(`${k} is ${n.chars[k]}; adversaries run 1–7.`);
    if (n.type === "Minion" && n.talents.some((t) => t.name === "Adversary talent")) w.push("Minions don't usually get Adversary.");
    for (const t of n.talents) if (!this.ix.talent.has(t.name) && / talent$/.test(t.name)) w.push(`Talent "${t.name}" isn't in the vault.`);
    for (const i of c.inventory) {
      const st = itemStats(i, this.ix);
      if (st.hardPoints != null && hardPointsUsed(i, this.ix) > st.hardPoints) w.push(`${i.name}: attachments use more hard points than it has.`);
    }
    return w;
  }

  warnings(c: Character): string[] {
    if (isNpc(c)) return this.npcWarnings(c);
    const w: string[] = [];
    const xp = this.xpBreakdown(c);
    if (!c.species) w.push("No species chosen.");
    else if (!this.species(c)) w.push(`Species "${c.species}" isn't in the vault.`);
    if (!c.career) w.push("No career chosen.");
    if (!c.specs.length) w.push("No starting specialisation.");
    if (xp.available < 0) w.push(`Overspent by ${-xp.available} XP.`);
    for (const k of CHARS) {
      const bought = this.baseChar(c, k) + (c.charBuys[k] ?? 0);
      if (bought > CREATION_CHAR_CAP) w.push(`${k} is ${bought} — characteristics can't exceed ${CREATION_CHAR_CAP} at creation.`);
      if (this.char(c, k) > CHAR_CAP) w.push(`${k} exceeds ${CHAR_CAP}.`);
    }
    const cap = c.creationDone ? SKILL_CAP : CREATION_SKILL_CAP;
    let free = 0;
    for (const [name, e] of Object.entries(c.skills)) {
      free += e.free ?? 0;
      const rank = this.skillRank(c, name);
      const capHere = Math.max(cap, this.skillCap(c, name));
      if (rank > capHere) w.push(`${this.ix.findSkill(name)?.display ?? name} is rank ${rank}; the cap ${c.creationDone ? "" : "at creation "}is ${capHere}.`);
      if ((e.free ?? 0) > 2) w.push(`${this.ix.findSkill(name)?.display ?? name} has ${e.free} free ranks (more than 2 is unusual).`);
    }
    const budget = c.freeCareerRanks + c.freeSpecRanks + c.speciesFreeRanks;
    const careerSet = this.careerSkills(c);
    const offCareer = Object.entries(c.skills).filter(([n, e]) => (e.free ?? 0) && !careerSet.has(n)).reduce((a, [, e]) => a + (e.free ?? 0), 0);
    if (offCareer > c.speciesFreeRanks) w.push(`${offCareer} free rank${offCareer > 1 ? "s are" : " is"} in non-career skills, but only species ranks (${c.speciesFreeRanks}) can go there.`);
    if (free > budget) w.push(`${free} free skill ranks assigned, budget is ${budget} (career ${c.freeCareerRanks} + specialisation ${c.freeSpecRanks} + species ${c.speciesFreeRanks}).`);
    for (const e of c.specs) {
      const sp = this.ix.spec.get(e.name);
      if (!sp) { w.push(`Specialisation "${e.name}" isn't in the vault.`); continue; }
      for (const i of e.talents) {
        const cell = sp.tree[i];
        if (!this.connectedToTop(sp, e.talents, i)) w.push(`${sp.name}: "${cell?.label}" isn't joined to a bought talent path from the top row.`);
        if (cell?.talent === "Dedication talent" && !e.choices?.[i]) w.push(`${sp.name}: choose a characteristic for Dedication.`);
        if (this.ix.talent.get(cell?.talent ?? "")?.force && this.derived(c).forceRating < 1) w.push(`${sp.name}: "${cell?.label}" is a Force talent, but the character's Force rating is 0.`);
      }
    }
    // Talent tweaks on gear: owned, within ranks, within the per-item limit.
    const ranks = this.talentRanks(c);
    for (const [talent, rule] of Object.entries(TALENT_TWEAKS)) {
      const label = this.ix.talent.get(talent)?.display ?? talent.replace(/ talent$/, "");
      const users = c.inventory.filter((i) => i.tweaks?.some((t) => t.source === talent));
      if (!users.length) continue;
      const have = ranks.get(talent)?.ranks ?? 0;
      if (!have) w.push(`${label} is applied to gear, but the character doesn't have the talent.`);
      else if (rule.uses === "ranks" && users.length > have) w.push(`${label} is on ${users.length} items; ${have} rank${have > 1 ? "s" : ""} allow${have > 1 ? "" : "s"} ${have}.`);
      for (const i of users) {
        const n = i.tweaks!.filter((t) => t.source === talent).length;
        if (n > rule.perItem) w.push(`${i.name}: ${label} applied ${n} times; the limit is ${rule.perItem} per item.`);
      }
    }
    for (const i of c.inventory) {
      const used = hardPointsUsed(i, this.ix), cap = itemStats(i, this.ix).hardPoints ?? 0;
      if (used > cap) w.push(`${i.name}: attachments use ${used} hard points, it has ${cap}.`);
    }
    const fr = this.derived(c).forceRating;
    const armour = c.inventory.filter((i) => i.kind === "armour" && i.equipped);
    if (armour.length > 1) w.push(`${armour.length} suits of armour are worn; the rules allow only one at a time, but the soak shown adds them all up (defence uses the best).`);
    const hu = this.handsInUse(c), ha = this.handsAvailable(c);
    if (hu > ha) w.push(`The weapons in hand need ${hu} hands; the character has ${ha}.`);
    if (/droid/i.test(c.species) && (fr > 0 || c.powers.length)) w.push("Droids can't become Force-sensitive or have a Force rating (Mechanical Being).");
    for (const p of c.powers) {
      const t = this.powerTree(p.kind, p.name);
      if (!t) { w.push(`${p.name}: no tree data any more (dataset removed?).`); continue; }
      if (p.kind === "force" && p.nodes.length && fr < Math.max(1, t.minForceRating)) w.push(`${p.name} needs Force rating ${Math.max(1, t.minForceRating)}; the character has ${fr}.`);
      const ok = connected(t, p.nodes);
      for (const id of p.nodes) if (!ok.has(id)) w.push(`${p.name}: “${t.nodes.find((n) => `${n.row},${n.col}` === id)?.name ?? id}” isn't joined to the base ability.`);
      if (p.kind === "signature" && p.nodes.length) w.push(`${p.name}: signature abilities need the bottom-row talents of an in-career specialisation that connect to it — check against the tree.`);
    }
    return w;
  }
}
