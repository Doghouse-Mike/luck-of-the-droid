// Every example character in the chargen vault, re-rendered two ways, must match the sheet saved in its note:
//  1. from the vault's rules notes plus its OggDude datasets (what the plugin does in that vault);
//  2. from the plugin's built-in data (what it does in a vault with no rules notes).
// A difference means the rules engine changed behaviour, or the built-in data drifted from the vault.
// Needs the chargen vault: $SWRPG_CHARGEN_VAULT or ~/Work/swrpgchargen-vault (skipped if absent).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { buildCompendium, Index } from "../src/compendium";
import type { Compendium } from "../src/compendium";
import type { DatasetPack } from "../src/dataset";
import { BUNDLE_GZ_B64 } from "../src/bundled-data";
import { mergePacks } from "../src/merge";
import { isNpc } from "../src/model";
import { renderNpcSheet } from "../src/npc";
import { Rules } from "../src/rules";
import { renderSheet } from "../src/sheet";
import { readCharacter, sheetEdited } from "../src/store";
import { readVault } from "./vaultfiles";

const VAULT = process.env.SWRPG_CHARGEN_VAULT ?? `${process.env.HOME}/Work/swrpgchargen-vault`;
const skip = !existsSync(join(VAULT, "Characters")) && "chargen vault not found";

function characterFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? characterFiles(p) : n.endsWith(".md") ? [p] : [];
  });
}
const savedSheet = (text: string) => /```swrpg-edit\n[^\n]*\n```\n([\s\S]*?)\n```swrpg-end/.exec(text)?.[1].trim() ?? "";

function vaultRules(): Rules {
  const packs: DatasetPack[] = [];
  const settings = JSON.parse(readFileSync(join(VAULT, ".obsidian/plugins/luck-of-the-droid/data.json"), "utf8")) as { datasets: string[] };
  for (const name of settings.datasets) {
    const m = /```swrpg-dataset\n([\s\S]*?)\n```/.exec(readFileSync(join(VAULT, "SWRPG datasets", `${name}.md`), "utf8"));
    if (m) packs.push(JSON.parse(m[1]) as DatasetPack);
  }
  return new Rules(new Index(mergePacks(buildCompendium(readVault(VAULT)), packs).comp));
}
function bundleRules(): Rules {
  const b = JSON.parse(gunzipSync(Buffer.from(BUNDLE_GZ_B64, "base64")).toString("utf8")) as { comp: Compendium };
  return new Rules(new Index(b.comp));
}

function diffLines(a: string, b: string): string {
  const x = a.split("\n"), y = b.split("\n");
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return `line ${i + 1}:\n  saved:    ${x[i]}\n  rendered: ${y[i]}`;
  return "";
}

for (const [label, make] of [["vault notes + datasets", vaultRules], ["built-in data", bundleRules]] as const) {
  test(`example sheets re-render identically from ${label}`, { skip }, () => {
    const rules = make();
    const failures: string[] = [];
    let checked = 0;
    for (const f of characterFiles(join(VAULT, "Characters"))) {
      const text = readFileSync(f, "utf8");
      const c = readCharacter(text);
      if (!c || sheetEdited(text)) continue; // hand-edited sheets (Jim) are meant to differ
      checked++;
      const opt = { links: true, talentText: true };
      const sheet = (isNpc(c) ? renderNpcSheet(c, rules, opt) : renderSheet(c, rules, opt)).trim();
      const d = diffLines(savedSheet(text), sheet);
      if (d) failures.push(`${f.slice(VAULT.length + 1)} ${d}`);
    }
    assert.ok(checked >= 20, `only ${checked} sheets checked`);
    assert.equal(failures.length, 0, failures.join("\n"));
  });
}
