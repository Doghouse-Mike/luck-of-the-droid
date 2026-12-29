import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { test as nodeTest } from "node:test";
import { join, relative } from "node:path";
import type { DatasetPack } from "../src/dataset";
import type { SourceFile } from "../src/compendium";
export const VAULT = process.env.SWRPG_VAULT ?? `${process.env.HOME}/Documents/Star Wars RPG (FFG) Wiki`;
/** The FFG wiki vault is only on the developer's machine; without it (CI), tests that need it are skipped. */
export const HAVE_VAULT = existsSync(VAULT);
export const vaultTest = HAVE_VAULT ? nodeTest : nodeTest.skip;
export function readVault(root = VAULT): SourceFile[] {
  const out: SourceFile[] = [];
  if (!existsSync(root)) return out;
  const walk = (d: string) => {
    for (const e of readdirSync(d)) {
      if (e.startsWith(".")) continue;
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p);
      else if (e.endsWith(".md")) out.push({ path: relative(root, p), text: readFileSync(p, "utf8") });
    }
  };
  walk(root);
  return out;
}

/** swrpgchargen-vault: example characters plus the imported OggDude datasets as notes. */
export const CHARGEN_VAULT = process.env.SWRPG_CHARGEN_VAULT ?? `${process.env.HOME}/Work/swrpgchargen-vault`;
/** The datasets imported in the chargen vault, in its settings' order (official, reSpec, Fires of Resistance). */
export function chargenPacks(root = CHARGEN_VAULT): DatasetPack[] {
  const cfg = join(root, ".obsidian/plugins/luck-of-the-droid/data.json");
  if (!existsSync(cfg)) return [];
  const { datasets } = JSON.parse(readFileSync(cfg, "utf8")) as { datasets: string[] };
  return datasets.flatMap((name) => {
    const m = /```swrpg-dataset\n([\s\S]*?)\n```/.exec(readFileSync(join(root, "SWRPG datasets", `${name}.md`), "utf8"));
    return m ? [JSON.parse(m[1]) as DatasetPack] : [];
  });
}
