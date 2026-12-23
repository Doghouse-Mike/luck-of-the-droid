// OggDude dataset ("DataCustom" folder or exported .zip) -> a pack the builder merges into the vault data.
// Packs live as JSON in the plugin's datasets/ folder. Merging is by name: a dataset entry that matches a
// vault note enriches it (tree connections, Force power trees); one that doesn't is added as dataset-only.
import { parseXml, SKILL_KEYS, XNode } from "./oggdude";
import { symbolText } from "./links";

/** One box of a Force power / signature ability tree (spans 1-4 columns). */
export interface AbilityNode {
  key: string; name: string; description: string;
  row: number; col: number; span: number; cost: number;
}
export interface AbilityTree {
  name: string; key: string; minForceRating: number;
  /** OggDude <Custom>AddedItem</Custom>: content the dataset author added (homebrew), not an official item. */
  added: boolean;
  nodes: AbilityNode[];
  /** Cell-level joins: down[r][c] joins (r,c)-(r+1,c); right[r][c] joins (r,c)-(r,c+1). */
  down: boolean[][]; right: boolean[][];
}
export interface PackTalent { key: string; name: string; description: string; ranked: boolean; activation: string; force: boolean; added: boolean; }
export interface PackSpec {
  key: string; name: string; universal: boolean; careerSkills: string[]; // vault skill notes
  added: boolean; source: string;
  talents: string[]; // 20 talent keys, row-major
  down: boolean[][]; right: boolean[][];
}
export interface PackCareer { key: string; name: string; skills: string[]; specs: string[] /* spec keys */; added: boolean; }
export interface DatasetPack {
  format: "swrpg-dataset"; version: 1;
  name: string; importedAt: string; files: number;
  talents: PackTalent[]; specs: PackSpec[]; careers: PackCareer[];
  forcePowers: AbilityTree[]; signatures: AbilityTree[];
}

// ---------- OggDude markup ----------
const DICE: Record<string, string> = {
  DI: "difficulty", AB: "ability", PR: "proficiency", CH: "challenge", BO: "boost", SE: "setback", FO: "Force die",
  SU: "success", AD: "advantage", TR: "triumph", FA: "failure", TH: "threat", DE: "despair", LI: "light side", DA: "dark side", FP: "Force point",
};
export function oggMarkdown(s: string): string {
  return s
    .replace(/\[H\d\](.*?)\[h\d\]/gi, "\n**$1**\n")
    .replace(/\[B\]([\s\S]*?)\[b\]/g, "**$1**").replace(/\[I\]([\s\S]*?)\[i\]/g, "*$1*")
    .replace(/\[P\]/gi, "\n\n").replace(/\[BR\]/gi, "\n")
    .replace(/\[(DI|AB|PR|CH|BO|SE|FO|SU|AD|TR|FA|TH|DE|LI|DA|FP)\]/g, (_m, k: string) => symbolText(DICE[k]))
    .replace(/\[[A-Za-z]+\]/g, "")
    .replace(/\n{3,}/g, "\n\n").trim();
}

// ---------- readers ----------
const kid = (n: XNode | undefined, tag: string) => n?.children.find((c) => c.tag === tag);
const kids = (n: XNode | undefined, tag: string) => n?.children.filter((c) => c.tag === tag) ?? [];
const txt = (n: XNode | undefined, tag: string) => kid(n, tag)?.text.trim() ?? "";
const yes = (n: XNode | undefined, tag: string) => txt(n, tag).toLowerCase() === "true";
const keys = (n: XNode | undefined) => kids(n, "Key").map((k) => k.text.trim());
const added = (n: XNode | undefined) => txt(n, "Custom") === "AddedItem";

/** Parse an AbilityRows block (Force powers and signature abilities share it). */
function abilityTree(root: XNode, names: Record<string, { name: string; description: string }>): AbilityTree {
  const rows = kids(kid(root, "AbilityRows"), "AbilityRow");
  const nodes: AbilityNode[] = [];
  const down: boolean[][] = [], right: boolean[][] = [];
  rows.forEach((row, r) => {
    const ks = keys(kid(row, "Abilities"));
    const spans = kids(kid(row, "AbilitySpan"), "Span").map((s) => Number(s.text) || 0);
    const costs = kids(kid(row, "Costs"), "Cost").map((s) => Number(s.text) || 0);
    const dirs = kids(kid(row, "Directions"), "Direction");
    down.push([0, 1, 2, 3].map((c) => yes(dirs[c], "Down")));
    right.push([0, 1, 2].map((c) => yes(dirs[c], "Right") || yes(dirs[c + 1], "Left")));
    for (let c = 0; c < 4; c++) {
      const span = spans[c] ?? 1;
      if (!span || !ks[c]) continue; // covered by a wider box to its left
      const meta = names[ks[c]];
      nodes.push({ key: ks[c], name: meta?.name ?? ks[c], description: meta ? oggMarkdown(meta.description) : "", row: r, col: c, span, cost: costs[c] ?? 0 });
    }
  });
  // An Up on the row below also joins.
  rows.forEach((row, r) => {
    if (r === 0) return;
    kids(kid(row, "Directions"), "Direction").forEach((d, c) => { if (yes(d, "Up") && down[r - 1]) down[r - 1][c] = true; });
  });
  return { name: txt(root, "Name"), key: txt(root, "Key"), added: added(root), minForceRating: Number(txt(root, "MinForceRating")) || 0, nodes, down, right };
}

export interface DatasetFile { path: string; text: string; }

export function parseDataset(name: string, files: DatasetFile[]): DatasetPack {
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/^.*?DataCustom\//i, "").replace(/^[^/]+\/(?=(Specializations|Careers|Force Powers|SigAbilities|Species)\/)/, "");
  const byPath = files.map((f) => ({ path: norm(f.path), text: f.text })).filter((f) => f.path.toLowerCase().endsWith(".xml"));
  const root = (f: { text: string }) => parseXml(f.text).children.find((c) => !c.tag.startsWith("?")) ;
  const one = (file: string) => byPath.find((f) => f.path.toLowerCase().split("/").pop() === file.toLowerCase());
  const dir = (d: string) => byPath.filter((f) => f.path.toLowerCase().includes(`${d.toLowerCase()}/`));

  const talents: PackTalent[] = [];
  const t = one("Talents.xml");
  if (t) for (const n of kids(root(t), "Talent")) {
    const desc = txt(n, "Description");
    talents.push({
      key: txt(n, "Key"), name: txt(n, "Name"), description: oggMarkdown(desc), ranked: yes(n, "Ranked"),
      activation: ({ taPassive: "Passive", taAction: "Active (Action)", taManeuver: "Active (Maneuver)", taIncidental: "Active (Incidental)", taIncidentalOOT: "Active (Incidental, Out of Turn)" } as Record<string, string>)[txt(n, "ActivationValue")] ?? "",
      force: /^\s*Force talent/i.test(desc) || yes(n, "ForceTalent"), added: added(n),
    });
  }

  const specs: PackSpec[] = [];
  for (const f of dir("Specializations")) {
    const n = root(f); if (!n || n.tag !== "Specialization") continue;
    const rows = kids(kid(n, "TalentRows"), "TalentRow");
    if (rows.length !== 5) continue;
    const tk = rows.flatMap((r) => keys(kid(r, "Talents")));
    if (tk.length !== 20) continue;
    const dirs = rows.map((r) => kids(kid(r, "Directions"), "Direction"));
    specs.push({
      key: txt(n, "Key"), name: txt(n, "Name"), universal: yes(n, "Universal"), added: added(n),
      source: txt(n, "Source") || kid(kid(n, "Sources"), "Source")?.text.trim() || "",
      careerSkills: keys(kid(n, "CareerSkills")).map((k) => SKILL_KEYS[k]).filter(Boolean),
      talents: tk,
      down: [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => yes(dirs[r][c], "Down") || yes(dirs[r + 1][c], "Up"))),
      right: [0, 1, 2, 3, 4].map((r) => [0, 1, 2].map((c) => yes(dirs[r][c], "Right") || yes(dirs[r][c + 1], "Left"))),
    });
  }

  const careers: PackCareer[] = [];
  for (const f of dir("Careers")) {
    const n = root(f); if (!n || n.tag !== "Career") continue;
    careers.push({ key: txt(n, "Key"), name: txt(n, "Name"), added: added(n), skills: keys(kid(n, "CareerSkills")).map((k) => SKILL_KEYS[k]).filter(Boolean), specs: keys(kid(n, "Specializations")) });
  }

  const metaOf = (file: string, tag: string) => {
    const m: Record<string, { name: string; description: string }> = {};
    const f = one(file);
    if (f) for (const n of kids(root(f), tag)) m[txt(n, "Key")] = { name: txt(n, "Name"), description: txt(n, "Description") };
    return m;
  };
  const fa = metaOf("Force Abilities.xml", "ForceAbility");
  const sn = metaOf("SigAbilityNodes.xml", "SigAbilityNode");
  const forcePowers = dir("Force Powers").map((f) => root(f)).filter((n): n is XNode => n?.tag === "ForcePower").map((n) => abilityTree(n, fa));
  const signatures = dir("SigAbilities").map((f) => root(f)).filter((n): n is XNode => n?.tag === "SigAbility").map((n) => abilityTree(n, sn));

  return { format: "swrpg-dataset", version: 1, name, importedAt: new Date().toISOString(), files: byPath.length, talents, specs, careers, forcePowers, signatures };
}

// ---------- .zip reading (OggDude's dataset export), no dependencies ----------
export async function unzip(buf: ArrayBuffer): Promise<DatasetFile[]> {
  const v = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("Not a zip file.");
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out: DatasetFile[] = [];
  const dec = new TextDecoder("utf-8");
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/") || !name.toLowerCase().endsWith(".xml")) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = new Uint8Array(buf, start, csize);
    let bytes: Uint8Array;
    if (method === 0) bytes = data;
    else if (method === 8) bytes = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    else continue;
    out.push({ path: name, text: dec.decode(bytes) });
  }
  return out;
}
