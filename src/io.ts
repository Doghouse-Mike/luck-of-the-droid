// Import/export: the builder's own JSON, and OggDude's Character Generator XML (which RPG Sessions also imports).
import { Character, normalise } from "./model";
import type { Rules } from "./rules";
import { importOggDude } from "./oggdude";

export function exportJson(c: Character) { return JSON.stringify(c, null, 2); }

export function importAny(text: string, rules: Rules): { character: Character; notes: string[] } {
  const t = text.trimStart();
  if (t.startsWith("<")) return importOggDude(t, rules);
  const raw = JSON.parse(t) as { format?: string };
  if (raw.format !== "swrpg-chargen") throw new Error("Not a SWRPG Character Builder file (no \"format\": \"swrpg-chargen\").");
  return { character: normalise(raw), notes: [] };
}
