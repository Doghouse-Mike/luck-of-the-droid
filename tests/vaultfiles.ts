import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { test as nodeTest } from "node:test";
import { join, relative } from "node:path";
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
