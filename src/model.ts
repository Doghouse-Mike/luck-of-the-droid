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
export interface Purchase { kind: "force" | "signature" | "other"; name: string; detail: string; cost: number; }
export interface XpAward { date: string; amount: number; note: string; }
export interface Tracked { type: string; value: number; notes: string; }
export interface Motivation { kind: string; name: string; notes: string; }
export interface Item {
  kind: "weapon" | "armour" | "gear" | "custom";
  name: string; qty: number; equipped: boolean; attachments: string[]; notes: string;
}

export interface Character {
  format: "swrpg-chargen";
  version: 1;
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
  purchases: Purchase[];
  /** null = the species' starting XP. */
  xpStart: number | null;
  xpBonus: { label: string; amount: number }[];
  xpLog: XpAward[];
  credits: number;
  obligations: Tracked[];
  duties: Tracked[];
  morality: { value: number; strength: string; weakness: string } | null;
  motivations: Motivation[];
  inventory: Item[];
  bonuses: { wounds: number; strain: number; soak: number; defMelee: number; defRanged: number };
  description: Record<"gender" | "age" | "height" | "build" | "hair" | "eyes" | "features" | "background", string>;
}

export function newCharacter(name = "New Character"): Character {
  return {
    format: "swrpg-chargen", version: 1, name, player: "", game: "EotE",
    species: "", speciesNotes: "", career: "", specs: [], creationDone: false,
    charBuys: {}, charBonus: {}, skills: {}, extraCareerSkills: [],
    freeCareerRanks: 4, freeSpecRanks: 2, speciesFreeRanks: 0, forceRatingBase: 0,
    purchases: [], xpStart: null, xpBonus: [], xpLog: [], credits: 500,
    obligations: [], duties: [], morality: null, motivations: [], inventory: [],
    bonuses: { wounds: 0, strain: 0, soak: 0, defMelee: 0, defRanged: 0 },
    description: { gender: "", age: "", height: "", build: "", hair: "", eyes: "", features: "", background: "" },
  };
}

/** Fill in anything missing from an older/partial file so the rest of the code can trust the shape. */
export function normalise(raw: unknown): Character {
  const base = newCharacter();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Partial<Character>;
  return {
    ...base, ...r,
    bonuses: { ...base.bonuses, ...(r.bonuses ?? {}) },
    description: { ...base.description, ...(r.description ?? {}) },
    format: "swrpg-chargen", version: 1,
  };
}
