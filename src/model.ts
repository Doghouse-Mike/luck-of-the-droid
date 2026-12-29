import type { CharKey } from "./compendium";

export type Game = "EotE" | "AoR" | "FaD" | "Mixed";

export interface SpecEntry {
  name: string;
  /** XP paid for the specialisation itself (0 for the starting one). Stored, so reordering never reprices. */
  cost: number;
  /** Purchased tree cells, 0-19 row-major (row = floor(i/4), cost = 5 × (row+1)). */
  talents: number[];
  /** Per-cell choices, e.g. Dedication's characteristic ("brawn") or a talent's chosen skill. */
  choices?: Record<number, string>;
}
export interface SkillEntry { free?: number; bought?: number; }
/** A Force power or signature ability bought from its tree: owned boxes as "row,col". */
export interface PowerEntry { kind: "force" | "signature"; name: string; nodes: string[]; }
/** An XP-bought package outside the trees: droid hardware or programming (e.g. MCAM), cybernetics…
 *  Each can raise characteristics, grant skill ranks (+1 each, no XP) and grant talent ranks. */
export interface Upgrade {
  name: string; cost: number;
  chars: Partial<Record<CharKey, number>>;
  /** Skill note names; each entry is +1 rank. */
  skills: string[];
  /** Talent note names (or free text); each entry is +1 rank. */
  talents: string[];
  notes: string;
}
/** A talent from outside the specialisation trees: droid hardware, cybernetics, a GM award… */
export interface ExtraTalent { name: string; ranks: number; cost: number; source: string; }
export interface Purchase { kind: "force" | "signature" | "other"; name: string; detail: string; cost: number; }
export interface XpAward { date: string; amount: number; note: string; }
export interface Tracked { type: string; value: number; notes: string; }
export interface Motivation { kind: string; name: string; notes: string; }
export interface ItemStatsOverride {
  skill?: string; damage?: number; addsBrawn?: boolean; crit?: number; range?: string; special?: string;
  encumbrance?: number; soak?: number; defense?: number; hardPoints?: number; price?: number;
  /** Hands needed to use a weapon (some can be used one- or two-handed). */
  hands?: number;
}
export interface OwnedAttachment {
  name: string;
  /** Installed modification options: option text -> times installed. */
  mods?: Record<string, number>;
}
export type TweakEffect = "damage+1" | "crit-1" | "enc-2" | "defense+1" | "soak+1" | "hp+1";
/** A talent (or GM ruling) applied to one item, e.g. Jury Rigged: damage +1. `source` is a talent note, or "Other". */
export interface ItemTweak { source: string; effect: TweakEffect; }
export interface Item {
  kind: "weapon" | "armour" | "gear";
  /** Not a vault item: the name is free text and the stats come only from `stats`. */
  custom?: boolean;
  name: string; qty: number; equipped: boolean; attachments: OwnedAttachment[]; notes: string;
  /** Weapons: held ready, so it counts against the character's hands. */
  inHand?: boolean;
  /** Custom item stats, or overrides on a vault item. */
  stats?: ItemStatsOverride;
  /** Talent tweaks (Jury Rigged, Tinkerer, …), applied after overrides and before attachments. */
  tweaks?: ItemTweak[];
}

export type AdversaryType = "Minion" | "Rival" | "Nemesis";
export const ADVERSARY_TYPES: AdversaryType[] = ["Minion", "Rival", "Nemesis"];
/** A talent an NPC has: a talent note name (or free text for one not in the vault), with ranks. */
export interface NpcTalent { name: string; ranks: number; /** Link target when `name` is free text, e.g. "Parry talent#Improved". */ link?: string; /** Short stat-block wording; empty = the talent note's first sentence. */ text?: string; }
export interface NpcAbility { name: string; text: string; }
/** Adversary data: no XP, everything set directly. Stats left null are worked out. */
export interface NpcData {
  type: AdversaryType;
  chars: Record<CharKey, number>;
  /** Skill note name -> rank. Minions: listed skills are group skills (rank = group size - 1). */
  skills: Record<string, number>;
  talents: NpcTalent[];
  abilities: NpcAbility[];
  soak: number | null; wounds: number | null; strain: number | null; defMelee: number | null; defRanged: number | null;
  /** Minions: how many in a group, for the group skill rank and pooled wounds on the sheet. */
  groupSize: number;
  /** Adversary note this one was copied from. */
  template: string;
  tactics: string;
}

export interface Character {
  format: "swrpg-chargen";
  version: 1;
  /** "npc" = an adversary built from `npc`; the XP fields are then unused. Absent = player character. */
  kind?: "pc" | "npc";
  npc?: NpcData;
  name: string;
  player: string;
  game: Game;
  species: string;
  speciesNotes: string;
  career: string;
  specs: SpecEntry[];
  /** Once creation is finished, characteristics can no longer be bought and skills may exceed rank 2. */
  creationDone: boolean;
  charBuys: Partial<Record<CharKey, number>>;
  /** Characteristic increases outside XP-at-creation (Dedication, cybernetics...). */
  charBonus: Partial<Record<CharKey, number>>;
  /** Keyed by skill note name, e.g. "Ranged - Heavy (Ag)". */
  skills: Record<string, SkillEntry>;
  extraCareerSkills: string[];
  freeCareerRanks: number;
  freeSpecRanks: number;
  speciesFreeRanks: number;
  forceRatingBase: number;
  powers: PowerEntry[];
  /** Talents gained outside the trees; they count for ranks and stats like tree talents. */
  extraTalents?: ExtraTalent[];
  /** Upgrades: droid hardware/programming, cybernetics… with their characteristic, skill and talent grants. */
  upgrades?: Upgrade[];
  /** Droids: use the Memory Cores and Motivators homebrew (upgrade presets, rank-3 programming rule). */
  mcam?: boolean;
  /** Hand-priced XP spends: Force powers/signatures without tree data, and anything else. */
  purchases: Purchase[];
  /** null = the species' starting XP. */
  xpStart: number | null;
  xpBonus: { label: string; amount: number }[];
  /** Hands beyond the species' own (cybernetic arms and the like). */
  extraHands?: number;
  xpLog: XpAward[];
  credits: number;
  obligations: Tracked[];
  duties: Tracked[];
  morality: { value: number; strength: string; weakness: string } | null;
  motivations: Motivation[];
  inventory: Item[];
  bonuses: { wounds: number; strain: number; soak: number; defMelee: number; defRanged: number };
  /** Portrait: a vault path ("Characters/portraits/Jim.png") or an image URL. Shown at the top of the sheet. */
  portrait?: string;
  /** Hash of the sheet as last generated, to detect hand edits before overwriting. */
  sheetHash?: string;
  description: Record<"gender" | "age" | "height" | "build" | "hair" | "eyes" | "features" | "background", string>;
}

export function newCharacter(name = "New Character"): Character {
  return {
    format: "swrpg-chargen", version: 1, name, player: "", game: "EotE",
    species: "", speciesNotes: "", career: "", specs: [], creationDone: false,
    charBuys: {}, charBonus: {}, skills: {}, extraCareerSkills: [],
    freeCareerRanks: 4, freeSpecRanks: 2, speciesFreeRanks: 0, forceRatingBase: 0,
    powers: [], purchases: [], xpStart: null, xpBonus: [], xpLog: [], credits: 500,
    obligations: [], duties: [], morality: null, motivations: [], inventory: [],
    bonuses: { wounds: 0, strain: 0, soak: 0, defMelee: 0, defRanged: 0 },
    description: { gender: "", age: "", height: "", build: "", hair: "", eyes: "", features: "", background: "" },
  };
}

export function newNpcData(): NpcData {
  return {
    type: "Rival", chars: { brawn: 2, agility: 2, intellect: 2, cunning: 2, willpower: 2, presence: 2 },
    skills: {}, talents: [], abilities: [], soak: null, wounds: null, strain: null, defMelee: null, defRanged: null,
    groupSize: 3, template: "", tactics: "",
  };
}
export function newNpc(name = "New NPC", type: AdversaryType = "Rival"): Character {
  const c = newCharacter(name);
  c.kind = "npc";
  c.credits = 0;
  c.npc = { ...newNpcData(), type };
  return c;
}
export const isNpc = (c: Character): c is Character & { npc: NpcData } => c.kind === "npc" && !!c.npc;

/** Fill in anything missing from an older/partial file so the rest of the code can trust the shape. */
export function normalise(raw: unknown): Character {
  const base = newCharacter();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Partial<Character>;
  // Drop empty skill entries (older versions created one per skill just by viewing the tab).
  const skills = Object.fromEntries(Object.entries(r.skills ?? {}).filter(([, e]) => (e?.free ?? 0) || (e?.bought ?? 0)));
  // Older files: attachments were plain names, and custom items had kind "custom".
  const inventory = (r.inventory ?? []).map((i) => {
    const raw = i as unknown as Omit<Item, "kind" | "attachments"> & { kind: string; attachments: (string | OwnedAttachment)[] };
    const legacyCustom = raw.kind === "custom";
    const item: Item = {
      ...raw,
      kind: (legacyCustom ? "gear" : raw.kind) as Item["kind"],
      attachments: (raw.attachments ?? []).map((a) => (typeof a === "string" ? { name: a } : a)),
    };
    if (legacyCustom) item.custom = true;
    return item;
  });
  const npc = r.kind === "npc" ? { ...newNpcData(), ...(r.npc ?? {}), chars: { ...newNpcData().chars, ...(r.npc?.chars ?? {}) } } : undefined;
  return {
    ...base, ...r,
    ...(npc ? { npc } : {}),
    inventory,
    bonuses: { ...base.bonuses, ...(r.bonuses ?? {}) },
    description: { ...base.description, ...(r.description ?? {}) },
    skills,
    format: "swrpg-chargen", version: 1,
  };
}
