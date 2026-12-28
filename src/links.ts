// Where a sheet's links point: vault notes, the official FFG wiki on Fandom, a Quartz mirror of it, or nowhere.
// Pure (no Obsidian imports), so sheets render the same in tests.

export type LinkMode = "vault" | "fandom" | "mirror" | "none";

/** A note's vault path (for mirror URLs) and its wiki page (for Fandom URLs), when known. */
export interface NoteRef { path?: string; url?: string; }
export type Resolver = (target: string) => NoteRef | null;

export const FANDOM = "https://star-wars-rpg-ffg.fandom.com/wiki/";
export const DEFAULT_MIRROR = "https://doghouse-mike.github.io/swrpg-wiki/";

/** Quartz's slug for a vault path ("Adversaries & Creatures/X Y.md" -> "adversaries--and--creatures/x-y"). */
export function quartzSlug(path: string): string {
  return path.replace(/\.md$/, "").replace(/&/g, "-and-").replace(/ /g, "-").replace(/%/g, "-percent").replace(/[?#]/g, "").toLowerCase();
}

/** Heading anchor in the GitHub/Quartz style ("Boost (Blue)" -> "boost-blue"). */
function headingSlug(h: string): string {
  return h.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
}

/** Fandom page URL from a note name, for notes with no recorded source ("Category - X" -> "Category:X"). */
export function fandomUrl(target: string): string {
  const title = target.replace(/^Category - /, "Category:");
  return FANDOM + encodeURIComponent(title.replace(/ /g, "_")).replace(/%3A/g, ":").replace(/%2F/g, "/");
}

const escUrl = (u: string) => u.replace(/ /g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/"/g, "%22").replace(/</g, "%3C").replace(/>/g, "%3E");

export class Linker {
  constructor(readonly mode: LinkMode, private resolve: Resolver = () => null, private mirror = DEFAULT_MIRROR) {
    if (!this.mirror.endsWith("/")) this.mirror += "/";
  }

  get on() { return this.mode !== "none"; }
  get vault() { return this.mode === "vault"; }

  /** Web address for a link target ("Note" or "Note#Heading"), or null in vault/none mode. */
  url(target: string): string | null {
    const [path, heading] = target.split("#", 2);
    // Links may carry a vault folder ("Adversaries & Creatures/X"); online, only the page name counts.
    const note = path.split("/").pop()!;
    if (this.mode === "fandom") {
      const ref = this.resolve(note);
      const base = ref?.url ?? fandomUrl(note);
      return heading ? `${base}#${heading.trim().replace(/ /g, "_")}` : base;
    }
    if (this.mode === "mirror") {
      const ref = this.resolve(note);
      const page = ref?.path ? quartzSlug(ref.path) : null;
      // A note the index doesn't know: Fandom has every page, the mirror only the archived ones.
      if (!page) return heading ? `${fandomUrl(note)}#${heading.trim().replace(/ /g, "_")}` : fandomUrl(note);
      return this.mirror + page + (heading ? `#${headingSlug(heading)}` : "");
    }
    return null;
  }

  /** One link. `inTable` escapes the alias pipe so it doesn't split a table cell. */
  link(target: string, label = target, inTable = false): string {
    if (this.mode === "none") return label;
    if (this.mode === "vault") return `[[${target}${label !== target ? (inTable ? "\\|" : "|") + label : ""}]]`;
    return `[${label.replace(/([[\]])/g, "\\$1")}](${escUrl(this.url(target)!)})`;
  }

  /** Rewrite the wikilinks inside a piece of note text (embeds `![[...]]` are left alone). */
  text(s: string): string {
    if (this.mode === "vault") return s;
    return s.replace(/(!?)\[\[([^\]|]+)(?:\\?\|([^\]]*))?\]\]/g, (m, bang: string, target: string, label?: string) =>
      bang ? m : this.link(target.replace(/\\$/, "").trim(), (label || target.replace(/\\$/, "").split("#")[0]).trim()));
  }
}

/** Dice and result words -> the wiki's Narrative Dice heading. The stylesheet draws an icon before these links. */
const SYMBOLS: Record<string, [anchor: string, label: string]> = {
  boost: ["Boost (Blue)", "boost"], setback: ["Setback (Black)", "setback"],
  ability: ["Ability (Green)", "ability"], difficulty: ["Difficulty (Purple)", "difficulty"],
  proficiency: ["Proficiency (Yellow)", "proficiency"], challenge: ["Challenge (Red)", "challenge"],
  force: ["Force (White)", "Force die"], "force die": ["Force (White)", "Force die"],
  success: ["Success", "success"], advantage: ["Advantage", "advantage"], triumph: ["Triumph", "triumph"],
  failure: ["Failure", "failure"], threat: ["Threat", "threat"], despair: ["Despair", "despair"],
  lightside: ["Light Point", "light side point"], "light side": ["Light Point", "light side point"],
  darkside: ["Dark Point", "dark side point"], "dark side": ["Dark Point", "dark side point"],
  forcepip: ["Light Point", "Force point"], "force point": ["Light Point", "Force point"],
  simple: ["Standard Difficulties", "Simple (–)"], easy: ["Standard Difficulties", "Easy"], average: ["Standard Difficulties", "Average"],
  hard: ["Standard Difficulties", "Hard"], daunting: ["Standard Difficulties", "Daunting"], formidable: ["Standard Difficulties", "Formidable"],
};

/** A dice/result word as a wikilink to its Narrative Dice heading ("2 [[Narrative Dice#Boost (Blue)|boost]]"), or italics if unknown. */
export function symbolText(word: string, count = 1): string {
  const m = /^(.*?)(?:-(\d+))?$/.exec(word.toLowerCase().replace(/_/g, " "))!;
  const s = SYMBOLS[m[1]];
  const n = count > 1 ? `${count} ` : "";
  return s ? `${n}[[Narrative Dice#${s[0]}|${s[1]}${m[2] ? ` (${m[2]})` : ""}]]` : `${n}*${word.replace(/-/g, " ")}*`;
}
