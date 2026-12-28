// Merge imported OggDude dataset packs into the vault-built compendium.
// Rules: the vault always wins for text and links. A dataset entry that matches a vault entry (same name and,
// for specialisations, the same talents box for box) only fills gaps: tree connections, Force power trees.
// A dataset entry that differs becomes a separately named variant; one the vault lacks is added as dataset-only.
import type { Career, Compendium, Spec, Talent } from "./compendium";
import type { AbilityTree, DatasetPack, PackSpec } from "./dataset";

const norm = (s: string) => {
  let t = s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+talent$/, "").replace(/\*+$/, "").replace(/&/g, " and ").trim();
  const m = /^(.*)\((improved|supreme)\)\s*$/.exec(t);
  if (m) t = `${m[2]} ${m[1]}`;
  return t.replace(/armour/g, "armor").replace(/[^a-z0-9]/g, "");
};
/** "Advocate (reSpecialized) 1.12" -> { base: "Advocate", respec: true, version: 1.12 } */
export function splitName(name: string) {
  let base = name.trim();
  let version = 0;
  const v = /\s+v?(\d+(?:\.\d+)*)$/i.exec(base);
  if (v) { version = parseFloat(v[1]); base = base.slice(0, v.index).trim(); }
  const respec = /\((?:reSpecialized|reSpec|Respec)\)/i.test(base);
  base = base.replace(/\s*\((?:reSpecialized|reSpec|Respec)\)/i, "").trim();
  return { base, respec, version };
}

/** Keep the highest version of each (base name, reSpec?) — datasets keep superseded versions side by side. */
function newest<T extends { name: string }>(items: T[]): T[] {
  const best = new Map<string, { item: T; version: number }>();
  for (const it of items) {
    const n = splitName(it.name);
    const k = `${norm(n.base)}|${n.respec}`;
    const cur = best.get(k);
    if (!cur || n.version >= cur.version) best.set(k, { item: it, version: n.version });
  }
  return [...best.values()].map((x) => x.item);
}

export function mergePacks(base: Compendium, packs: DatasetPack[]): { comp: Compendium; report: string[] } {
  const comp: Compendium = {
    ...base, specs: [...base.specs], talents: [...base.talents], careers: base.careers.map((c) => ({ ...c, specs: [...c.specs] })),
    forcePowers: base.forcePowers.map((p) => ({ ...p })), signatures: base.signatures.map((p) => ({ ...p })),
  };
  const report: string[] = [];
  const talentByNorm = new Map<string, Talent>();
  for (const t of comp.talents) { talentByNorm.set(norm(t.name), t); talentByNorm.set(norm(t.display), t); }
  const careerByNorm = new Map<string, Career>(comp.careers.map((c) => [norm(c.name), c]));

  // Talent keys resolve across every pack: add-on datasets refer to official talents only by key.
  const tByKey = new Map<string, DatasetPack["talents"][number]>();
  for (const pack of packs) {
    let enriched = 0, variants = 0, added = 0, powers = 0;
    for (const t of pack.talents) tByKey.set(t.key, t);
    /** Dataset talent key -> vault talent note (Improved/Supreme live in the base talent's note), else a dataset talent. */
    const resolve = (key: string) => {
      const t = tByKey.get(key);
      const name = (t?.name ?? key).replace(/\s*\*+$/, ""); // reSpec marks reworked talents with *
      const baseOf = (n: string) => n.replace(/\s*\((improved|supreme)\)\s*$/i, "").replace(/^(improved|supreme)\s+/i, "");
      const hit = talentByNorm.get(norm(name)) ?? talentByNorm.get(norm(baseOf(name)));
      const label = name.replace(/^(.*?)\s*\((Improved|Supreme)\)\s*$/i, "$2 $1");
      if (hit) return { talent: hit.name, label };
      const note = `${name} talent`;
      if (!talentByNorm.has(norm(note))) {
        const nt: Talent = { name: note, display: name, activation: t?.activation ?? "", ranked: t?.ranked ?? false, force: t?.force ?? false, description: t?.description ?? "", homebrew: t?.added ?? true, fromDataset: pack.name };
        comp.talents.push(nt); talentByNorm.set(norm(note), nt);
      }
      return { talent: note, label };
    };
    const careerOfSpec = new Map<string, string[]>();
    for (const c of pack.careers) for (const k of c.specs) careerOfSpec.set(k, [...(careerOfSpec.get(k) ?? []), c.name]);

    for (const ps of newest(pack.specs)) {
      const { base: baseName, respec, version } = splitName(ps.name);
      const wanted = respec ? `${baseName} (reSpec)` : baseName;
      const tree = ps.talents.map(resolve);
      const existing = comp.specs.find((s) => norm(s.name) === norm(wanted));
      const diffs = existing ? existing.tree.filter((cell, i) => cell.talent !== tree[i].talent).length : -1;
      const links = { down: ps.down, right: ps.right };
      if (existing && diffs === 0) {
        if (!existing.links) { existing.links = links; enriched++; }
        continue;
      }
      // One or two boxes differ (usually a renamed talent): same tree shape, so take its connections and say which boxes differ.
      if (existing && diffs <= 2 && !existing.links) {
        existing.links = links; enriched++;
        const which = existing.tree.map((cell, i) => (cell.talent !== tree[i].talent ? `row ${Math.floor(i / 4) + 1} “${cell.label}” vs “${tree[i].label}”` : "")).filter(Boolean);
        report.push(`${pack.name}: ${existing.name} connections taken from “${ps.name}”, which differs in ${which.join(", ")}.`);
        continue;
      }
      if (existing && !ps.added && existing.links) continue; // official content the vault already has, worded differently
      const careers = (careerOfSpec.get(ps.key) ?? []).map((n) => careerByNorm.get(norm(n))?.name ?? n);
      const name = existing ? `${baseName} (${respec ? "reSpec " : ""}${version ? `v${version}` : pack.name})` : wanted;
      if (comp.specs.some((s) => s.name === name)) continue;
      const spec: Spec = {
        name, careers, universal: ps.universal, bonusSkills: ps.careerSkills, tree, links,
        homebrew: ps.added || respec, respec, fromDataset: pack.name,
      };
      comp.specs.push(spec);
      if (existing) { variants++; report.push(`${pack.name}: “${ps.name}” differs from the vault's ${existing.name} in ${diffs} boxes — added as “${name}”.`); }
      else added++;
      for (const c of careers) { const k = careerByNorm.get(norm(c)); if (k && !k.specs.includes(name)) k.specs.push(name); }
    }

    for (const pc of pack.careers) {
      if (careerByNorm.has(norm(pc.name))) continue;
      const c: Career = { name: pc.name, note: pc.name, skills: pc.skills, specs: [], signatures: [], books: [pack.name], fromDataset: pack.name };
      c.specs = comp.specs.filter((s) => s.careers.includes(pc.name)).map((s) => s.name);
      comp.careers.push(c); careerByNorm.set(norm(c.name), c);
    }

    const attach = <T extends { name: string; tree?: AbilityTree; homebrew: boolean; respec?: boolean; fromDataset?: string }>(list: T[], trees: AbilityTree[], make: (name: string, t: AbilityTree, respec: boolean) => T) => {
      for (const t of newest(trees)) {
        const { base: baseName, respec } = splitName(t.name);
        const wanted = respec ? `${baseName} (reSpec)` : baseName;
        const hit = list.find((x) => norm(x.name) === norm(wanted));
        if (hit) { if (!hit.tree) { hit.tree = t; powers++; } continue; }
        list.push(make(wanted, t, respec)); powers++;
      }
    };
    attach(comp.forcePowers, pack.forcePowers, (name, t, respec) => ({ name, upgrades: [], homebrew: t.added || respec, respec, tree: t, fromDataset: pack.name }));
    attach(comp.signatures, pack.signatures, (name, t, respec) => ({ name, careers: [], homebrew: t.added || respec, respec, tree: t, fromDataset: pack.name }));
    report.unshift(`${pack.name}: ${enriched} specialisation trees joined up, ${added} specialisations added, ${variants} variants, ${powers} Force power / signature trees.`);
  }
  const byName = <T extends { name: string }>(a: T[]) => a.sort((x, y) => x.name.localeCompare(y.name));
  byName(comp.specs); byName(comp.talents); byName(comp.careers); byName(comp.forcePowers); byName(comp.signatures);
  return { comp, report };
}

export type { PackSpec };

/**
 * Fill what a vault's rules notes lack from the built-in data: tree connections (`tree_links_*`) and the species
 * chargen properties only exist in the builder's own vault, so a copy of the plain wiki or GM vault has none.
 * Only fills gaps; anything the vault states wins. Returns how many entries were filled.
 */
export function fillFromBundle(comp: Compendium, bundled: Compendium): number {
  let n = 0;
  const specs = new Map(bundled.specs.map((s) => [s.name, s]));
  for (const s of comp.specs) {
    const b = specs.get(s.name);
    if (!s.links && b?.links && b.tree.map((c) => c.talent).join() === s.tree.map((c) => c.talent).join()) { s.links = b.links; n++; }
  }
  const species = new Map(bundled.species.map((s) => [s.name, s]));
  for (const s of comp.species) {
    const b = species.get(s.name);
    const bare = !s.freeRanks.length && !s.freeTalents.length && !s.rules.length && s.careerFreeRanks == null && s.specFreeRanks == null;
    if (b && bare && (b.freeRanks.length || b.freeTalents.length || b.rules.length || b.careerFreeRanks != null || b.specFreeRanks != null)) {
      Object.assign(s, { freeRanks: b.freeRanks, freeTalents: b.freeTalents, rules: b.rules, careerFreeRanks: b.careerFreeRanks, specFreeRanks: b.specFreeRanks });
      n++;
    }
  }
  return n;
}

/**
 * Hide homebrew and/or reSpec content from pickers. reSpec specialisations are flagged homebrew in the wiki,
 * so they get their own switch. Talents are never filtered: an imported or older character may own them.
 */
export function filterContent(c: Compendium, homebrew: boolean, respec: boolean): Compendium {
  const f = <T extends { homebrew: boolean }>(a: T[]) => (homebrew ? a : a.filter((x) => !x.homebrew));
  return {
    ...c, species: f(c.species),
    forcePowers: c.forcePowers.filter((p) => (p.respec ? respec : homebrew || !p.homebrew)),
    signatures: c.signatures.filter((p) => (p.respec ? respec : homebrew || !p.homebrew)),
    weapons: f(c.weapons), armour: f(c.armour), gear: f(c.gear), attachments: f(c.attachments),
    specs: c.specs.filter((s) => (s.respec ? respec : homebrew || !s.homebrew)),
  };
}
