import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseDataset, unzip, DatasetFile } from "../src/dataset";

const OFFICIAL = process.env.OGG_DATASET ?? "";
const RESPEC = process.env.OGG_RESPEC_ZIP ?? "";
export function readFolder(root: string): DatasetFile[] {
  const out: DatasetFile[] = [];
  const walk = (d: string) => { for (const e of readdirSync(d)) { const p = join(d, e); if (statSync(p).isDirectory()) walk(p); else if (e.endsWith(".xml")) out.push({ path: p.slice(root.length + 1), text: readFileSync(p, "utf8") }); } };
  walk(root);
  return out;
}

test("official dataset folder", { skip: !OFFICIAL || !existsSync(OFFICIAL) }, () => {
  const pack = parseDataset("OggDude official (Septaris)", readFolder(OFFICIAL));
  console.log({ talents: pack.talents.length, specs: pack.specs.length, careers: pack.careers.length, force: pack.forcePowers.length, sig: pack.signatures.length });
  const enh = pack.forcePowers.find((p) => p.name === "Enhance")!;
  console.log(enh.nodes.slice(0, 5).map((n) => `${n.row},${n.col} span${n.span} ${n.cost}xp ${n.name}`));
  assert.equal(pack.specs.length, 129);
  assert.ok(enh.nodes[0].span === 4 && enh.nodes[0].cost === 10);
  mkdirSync("build-tests/packs", { recursive: true });
  writeFileSync("build-tests/packs/official.json", JSON.stringify(pack));
});

test("reSpec zip", { skip: !RESPEC || !existsSync(RESPEC) }, async () => {
  const files = await unzip(readFileSync(RESPEC).buffer as ArrayBuffer);
  const pack = parseDataset("reSpecialized Project", files);
  console.log({ files: files.length, talents: pack.talents.length, specs: pack.specs.length, careers: pack.careers.length, force: pack.forcePowers.length, sig: pack.signatures.length });
  console.log(pack.specs.filter((s) => /respec/i.test(s.name)).slice(0, 5).map((s) => s.name));
  assert.ok(pack.specs.length > 200);
  writeFileSync("build-tests/packs/respec.json", JSON.stringify(pack));
});

const FIRES = process.env.OGG_FIRES_ZIP ?? "";
test("Fires of Resistance zip", { skip: !FIRES || !existsSync(FIRES) }, async () => {
  const files = await unzip(readFileSync(FIRES).buffer as ArrayBuffer);
  const pack = parseDataset("Fires of Resistance", files);
  console.log({ files: files.length, talents: pack.talents.length, specs: pack.specs.map((s) => s.name), careers: pack.careers.length });
  writeFileSync("build-tests/packs/fires.json", JSON.stringify(pack));
});
