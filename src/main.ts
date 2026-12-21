import { App, FuzzySuggestModal, Menu, Modal, Notice, Platform, Plugin, PluginSettingTab, Setting, TFile, normalizePath } from "obsidian";
import { destructive } from "./ui";
import { buildCompendium, Compendium, DEFAULT_FOLDERS, FolderSettings, Index, SourceFile } from "./compendium";
import { ADVERSARY_TYPES, AdversaryType, Character, isNpc, newCharacter, newNpc } from "./model";
import { AdversaryNote, npcFrontmatter, npcFromAdversary, npcFromCharacter, renderNpcSheet } from "./npc";
import { SwaAdversary, isSwaList, npcFromSwa, npcToSwa } from "./swa";
import { UpgradePreset, parseUpgradeNote } from "./upgrades";
import { Rules } from "./rules";
import { renderSheet } from "./sheet";
import { isCharacterNote, portraitChanged, readCharacter, sheetEdited, writeCharacter } from "./store";
import { CharacterView, VIEW_TYPE } from "./view";
import { exportJson, importAny } from "./io";
import { exportOggDude } from "./oggdude";
import { DatasetFile, DatasetPack, parseDataset, unzip } from "./dataset";
import { mergePacks } from "./merge";

export interface Settings {
  folders: FolderSettings;
  charactersFolder: string;
  /** Where new NPC notes go. */
  npcFolder: string;
  /** The vault's adversary stat-block notes, offered as NPC templates. */
  adversaryFolder: string;
  links: boolean;
  talentText: boolean;
  homebrew: boolean;
  respec: boolean;
  strictTrees: boolean;
  deductCredits: boolean;
  /** Imported OggDude dataset names, in merge order. The data lives in notes in `datasetFolder`. */
  datasets: string[];
  /** Vault folder holding one note per imported dataset (notes sync everywhere, unlike plugin-folder files). */
  datasetFolder: string;
  /** Vault folder for exports when they aren't downloaded (always on mobile). */
  exportFolder: string;
  /** Desktop: save exports into the vault instead of downloading them. */
  exportToVault: boolean;
}
const DEFAULTS: Settings = {
  folders: { ...DEFAULT_FOLDERS },
  charactersFolder: "Characters",
  npcFolder: "Characters/NPCs",
  adversaryFolder: "Adversaries & Creatures",
  links: true,
  talentText: true,
  homebrew: false,
  respec: false,
  strictTrees: true,
  deductCredits: true,
  datasets: [],
  datasetFolder: "SWRPG datasets",
  exportFolder: "SWRPG exports",
  exportToVault: false,
};
const PACK = "compendium.json";
/** Note (in the dataset folder) holding an imported Star Wars Adversaries library. */
const SWA_NOTE = "Star Wars Adversaries";

/** A copyable NPC template: a vault adversary note or an entry from an imported Star Wars Adversaries file. */
type Template = { label: string; note?: AdversaryNote; swa?: SwaAdversary };

export default class SwrpgPlugin extends Plugin {
  opts!: Settings;
  compendium: Compendium | null = null;
  /** Merged vault + datasets, before the homebrew/reSpec filter. */
  fullCompendium: Compendium | null = null;
  mergeReport: string[] = [];
  /** True when the data came from vault notes (so links resolve); false for a bundled data pack. */
  fromVault = false;
  private loading: Promise<void> | null = null;

  async onload() {
    this.opts = Object.assign({}, DEFAULTS, (await this.loadData()) as Partial<Settings> | null);
    this.opts.folders = { ...DEFAULT_FOLDERS, ...this.opts.folders };
    this.registerView(VIEW_TYPE, (leaf) => new CharacterView(leaf, this));
    this.registerHoverLinkSource(VIEW_TYPE, { display: "SWRPG Character Builder", defaultMod: false });
    this.addSettingTab(new SwrpgSettingTab(this.app, this));

    this.addRibbonIcon("user-round-plus", "SWRPG: character builder", (evt) => void this.ribbonMenu(evt));
    this.addCommand({ id: "new-character", name: "New player character", callback: () => this.newCharacterPrompt() });
    this.addCommand({ id: "new-npc", name: "New NPC (adversary)", callback: () => this.newNpcPrompt() });
    this.addCommand({ id: "new-npc-from-template", name: "New NPC from an adversary stat block…", callback: () => void this.npcFromTemplatePrompt() });
    this.addCommand({
      id: "npc-from-character", name: "Make an NPC copy of this character",
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        const view = this.app.workspace.getActiveViewOfType(CharacterView);
        const file = view?.file ?? f;
        if (!file || file.extension !== "md") return false;
        if (!checking) void this.npcFromCharacterFile(file);
        return true;
      },
    });
    this.addCommand({
      id: "export-pdf", name: "Export character sheet to PDF",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(CharacterView);
        const file = view?.file ?? this.app.workspace.getActiveFile();
        if (!Platform.isDesktopApp || !file || file.extension !== "md") return false;
        if (!checking) void (async () => { if (isCharacterNote(await this.app.vault.cachedRead(file))) await this.exportPdf(file); else new Notice("That note isn't a builder character."); })();
        return true;
      },
    });
    this.addCommand({ id: "export-npcs-swa", name: "Export all NPCs (Star Wars Adversaries JSON)", callback: () => void this.exportAllSwa() });
    this.addCommand({
      id: "edit-character", name: "Edit current character in builder",
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!f || f.extension !== "md") return false;
        if (!checking) void this.openCharacterIfNote(f);
        return true;
      },
    });
    this.addCommand({ id: "import-character", name: "Import character (builder JSON or OggDude XML)", callback: () => this.importPrompt() });
    this.addCommand({
      id: "export-character", name: "Export current character as JSON",
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!f) return false;
        if (!checking) void this.exportFile(f);
        return true;
      },
    });
    this.addCommand({
      id: "export-oggdude", name: "Export current character as OggDude XML (for OggDude / RPG Sessions)",
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!f) return false;
        if (!checking) void this.exportOggDude(f);
        return true;
      },
    });
    this.addCommand({ id: "import-dataset-zip", name: "Import OggDude dataset (.zip export)", callback: () => this.importDatasetPrompt(false) });
    if (!Platform.isMobile) this.addCommand({ id: "import-dataset-folder", name: "Import OggDude dataset (DataCustom folder)", callback: () => this.importDatasetPrompt(true) });
    this.addCommand({ id: "rebuild-data", name: "Rebuild rules data from vault", callback: async () => { this.compendium = null; await this.ensureCompendium(true); } });
    this.addCommand({ id: "save-data-pack", name: "Save rules data pack (for use without the wiki vault)", callback: () => this.saveDataPack() });

    // The button bar at the top of every generated sheet.
    this.registerMarkdownCodeBlockProcessor("swrpg-edit", (_src, el, ctx) => {
      const bar = el.createDiv({ cls: "swrpg-editbar" });
      bar.createSpan({ text: "Generated by SWRPG Character Builder — hand edits to the sheet are overwritten (the builder asks first).", cls: "swrpg-editbar-text" });
      const b = bar.createEl("button", { text: "Edit in builder", cls: "mod-cta" });
      b.onclick = () => {
        const f = this.app.vault.getFileByPath(ctx.sourcePath);
        if (f) void this.openView(f);
      };
    });

    this.registerMarkdownCodeBlockProcessor("swrpg-end", (_src, el) => {
      el.createDiv({ cls: "swrpg-endbar", text: "End of generated sheet · your own notes below are kept" });
    });
    this.registerMarkdownCodeBlockProcessor("swrpg-data", (src, el) => {
      const d = el.createEl("details", { cls: "swrpg-databar" });
      d.createEl("summary", { text: "Character data (used by the builder)" });
      d.createEl("pre", { text: src.length > 4000 ? src.slice(0, 4000) + "\n…" : src });
    });

    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      if (!(file instanceof TFile) || file.extension !== "md") return;
      menu.addItem((i) => i.setTitle("Edit in SWRPG character builder").setIcon("swords").onClick(() => this.openCharacterIfNote(file)));
    }));
    // Keep rules data fresh when the wiki notes change.
    const stale = (path: string) => {
      if ([...(Object.values(this.opts.folders) as string[]), this.opts.datasetFolder].some((f) => path.startsWith(f + "/"))) this.compendium = null;
    };
    this.registerEvent(this.app.vault.on("modify", (f) => stale(f.path)));
    this.registerEvent(this.app.vault.on("create", (f) => stale(f.path)));
    this.registerEvent(this.app.vault.on("delete", (f) => stale(f.path)));
    this.app.workspace.onLayoutReady(() => void this.migrateDatasets());
    // A portrait set in the Properties panel: redraw the sheet so the picture at the top matches.
    this.registerEvent(this.app.metadataCache.on("changed", (file, data) => {
      if (file.extension !== "md" || this.lastWritten.get(file.path) === data || !portraitChanged(data)) return;
      const c = readCharacter(data);
      if (c) void this.saveCharacter(file, c);
    }));
    this.registerMarkdownCodeBlockProcessor("swrpg-adversaries", (src, el) => {
      try {
        const list = JSON.parse(src) as SwaAdversary[];
        el.createDiv({ cls: "swrpg-editbar", text: `Star Wars Adversaries library: ${list.length} adversaries, offered by “New NPC from an adversary stat block”. Delete this note to remove it.` });
      } catch { el.createDiv({ text: "Star Wars Adversaries library (unreadable)" }); }
    });
    this.registerMarkdownCodeBlockProcessor("swrpg-dataset", (src, el) => {
      try {
        const p = JSON.parse(src) as DatasetPack;
        el.createDiv({ cls: "swrpg-editbar", text: `OggDude dataset “${p.name}”: ${p.specs.length} specialisations, ${p.talents.length} talents, ${p.careers.length} careers, ${p.forcePowers.length} Force powers, ${p.signatures.length} signature abilities. Used by the SWRPG Character Builder; delete this note to remove the dataset.` });
      } catch { el.createDiv({ text: "SWRPG dataset (unreadable)" }); }
    });
  }

  async saveSettings() { await this.saveData(this.opts); this.compendium = null; }

  async ensureCompendium(force = false): Promise<Compendium> {
    if (this.compendium && !force) return this.compendium;
    if (!this.loading) {
      this.loading = (async () => {
        const folders = (Object.values(this.opts.folders) as string[]).map((f) => f.replace(/\/$/, "") + "/");
        const files = this.app.vault.getMarkdownFiles().filter((f) => folders.some((d) => f.path.startsWith(d)));
        const src: SourceFile[] = await Promise.all(files.map(async (f) => ({ path: f.path, text: await this.app.vault.cachedRead(f) })));
        let comp = buildCompendium(src, this.opts.folders);
        this.fromVault = comp.specs.length > 0 && comp.skills.length > 0;
        if (!this.fromVault) {
          const p = normalizePath(`${this.manifest.dir}/${PACK}`);
          if (await this.app.vault.adapter.exists(p)) comp = JSON.parse(await this.app.vault.adapter.read(p)) as Compendium;
          else new Notice("SWRPG: no rules notes found in the configured folders, and no data pack. Check the plugin settings.");
        }
        const packs = await this.loadPacks();
        if (packs.length) {
          const merged = mergePacks(comp, packs);
          comp = merged.comp;
          this.mergeReport = merged.report;
        } else this.mergeReport = [];
        this.fullCompendium = comp;
        comp = filterContent(comp, this.opts.homebrew, this.opts.respec);
        this.compendium = comp;
        if (force) new Notice(`SWRPG: loaded ${comp.specs.length} specialisations, ${comp.talents.length} talents, ${comp.weapons.length + comp.armour.length + comp.gear.length} items.`);
      })().finally(() => { this.loading = null; });
    }
    await this.loading;
    return this.compendium!;
  }

  async rules() { return new Rules(new Index(await this.ensureCompendium())); }
  linksOn() { return this.opts.links && this.fromVault; }

  private conflictAsk: Promise<boolean> | null = null;
  /** Text the builder last wrote to each note, so a view can tell its own saves from outside changes. */
  readonly lastWritten = new Map<string, string>();

  /**
   * Write the character. If the sheet was edited by hand since the builder last wrote it, ask first:
   * keep a copy ("Jim rev b") then update, overwrite, or don't save. Returns false if nothing was written.
   */
  async saveCharacter(file: TFile, c: Character): Promise<boolean> {
    const current = await this.app.vault.read(file);
    if (sheetEdited(current)) {
      this.conflictAsk ??= new ConflictModal(this.app, file.basename).ask().then(async (choice) => {
        if (choice === "copy") {
          const copy = await this.app.vault.create(this.revisionPath(file), current);
          new Notice(`Kept your hand-edited sheet as “${copy.basename}”.`);
        }
        return choice !== "cancel";
      }).finally(() => { this.conflictAsk = null; });
      if (!(await this.conflictAsk)) return false;
    }
    const rules = await this.rules();
    const { sheet, npcLines } = this.sheetFor(c, rules);
    let written = "";
    await this.app.vault.process(file, (prev) => (written = writeCharacter(c, sheet, prev, npcLines)));
    this.lastWritten.set(file.path, written);
    return true;
  }

  /** "Jim.md" -> "Jim rev b.md", then rev c, ... */
  private revisionPath(file: TFile) {
    const base = file.basename.replace(/ rev [a-z]$/, "");
    const dir = file.parent?.path && file.parent.path !== "/" ? `${file.parent.path}/` : "";
    for (let i = 1; i < 26; i++) {
      const p = normalizePath(`${dir}${base} rev ${String.fromCharCode(97 + i)}.md`);
      if (!this.app.vault.getAbstractFileByPath(p)) return p;
    }
    return normalizePath(`${dir}${base} rev ${Date.now()}.md`);
  }

  sheetFor(c: Character, rules: Rules) {
    const opt = { links: this.linksOn(), talentText: this.opts.talentText };
    return isNpc(c) ? { sheet: renderNpcSheet(c, rules, opt), npcLines: npcFrontmatter(c, rules) } : { sheet: renderSheet(c, rules, opt), npcLines: [] };
  }

  async createCharacterFile(c: Character): Promise<TFile> {
    const folder = normalizePath(isNpc(c) ? this.opts.npcFolder || "Characters/NPCs" : this.opts.charactersFolder);
    if (!this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
    let path = normalizePath(`${folder}/${c.name.replace(/[\\/:*?"<>|#^[\]]/g, "")}.md`);
    for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) path = normalizePath(`${folder}/${c.name} ${n}.md`);
    const rules = await this.rules();
    const { sheet, npcLines } = this.sheetFor(c, rules);
    return this.app.vault.create(path, writeCharacter(c, sheet, "", npcLines));
  }

  async openView(file: TFile) {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE).find((l) => (l.view as unknown as CharacterView).file?.path === file.path);
    const leaf = existing ?? this.app.workspace.getLeaf("tab");
    await leaf.setViewState({ type: VIEW_TYPE, active: true, state: { file: file.path } });
    void this.app.workspace.revealLeaf(leaf);
  }

  async openCharacterIfNote(file: TFile) {
    const text = await this.app.vault.read(file);
    if (isCharacterNote(text)) return this.openView(file);
    new Notice("That note isn't a builder character. Use “New character” to make one.");
  }

  async openForActiveOrNew() {
    const f = this.app.workspace.getActiveFile();
    if (f && f.extension === "md" && isCharacterNote(await this.app.vault.cachedRead(f))) return this.openView(f);
    this.newCharacterPrompt();
  }

  private async ribbonMenu(evt: MouseEvent) {
    const m = new Menu();
    const f = this.app.workspace.getActiveFile();
    if (f && f.extension === "md" && isCharacterNote(await this.app.vault.cachedRead(f)))
      m.addItem((i) => i.setTitle(`Edit “${f.basename}” in the builder`).setIcon("swords").onClick(() => void this.openView(f)));
    m.addItem((i) => i.setTitle("New player character").setIcon("user-round-plus").onClick(() => this.newCharacterPrompt()));
    m.addItem((i) => i.setTitle("New NPC (adversary)").setIcon("skull").onClick(() => this.newNpcPrompt()));
    m.addItem((i) => i.setTitle("New NPC from an adversary stat block…").setIcon("copy").onClick(() => void this.npcFromTemplatePrompt()));
    m.addSeparator();
    m.addItem((i) => i.setTitle("Import character or NPCs…").setIcon("import").onClick(() => this.importPrompt()));
    m.showAtMouseEvent(evt);
  }

  newNpcPrompt() {
    new NewNpcModal(this.app, async (name, type) => {
      const file = await this.createCharacterFile(newNpc(name || "New NPC", type));
      await this.openView(file);
    }).open();
  }

  /** Vault adversary notes (by their adversary_type property) plus any imported Star Wars Adversaries library. */
  async templates(): Promise<Template[]> {
    const out: Template[] = [];
    const folder = normalizePath(this.opts.adversaryFolder) + "/";
    for (const f of this.app.vault.getMarkdownFiles()) {
      if (!f.path.startsWith(folder)) continue;
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
      if (!fm?.adversary_type) continue;
      out.push({ label: `${f.basename} — ${String(fm.adversary_type)} · vault`, note: { name: f.basename, path: f.path, fm: fm, body: "" } });
    }
    for (const a of await this.loadSwaLibrary()) {
      const book = (a.tags ?? []).find((t) => t.startsWith("book:"))?.slice(5);
      const src = (a.tags ?? []).find((t) => t.startsWith("source:"))?.slice(7);
      out.push({ label: `${a.name} — ${a.type} · Star Wars Adversaries${book ? ` (${book})` : ""}${src && src !== "Official" ? ` · ${src}` : ""}`, swa: a });
    }
    return out.sort((a, b) => a.label.localeCompare(b.label));
  }

  async npcFromTemplatePrompt() {
    const list = await this.templates();
    if (!list.length) { new Notice(`No adversary notes found in “${this.opts.adversaryFolder}”, and no Star Wars Adversaries file imported.`); return; }
    new TemplatePicker(this.app, list, async (t) => {
      const rules = await this.rules();
      let c: Character, notes: string[] = [];
      if (t.note) {
        const f = this.app.vault.getFileByPath(t.note.path);
        const body = f ? (await this.app.vault.cachedRead(f)).replace(/^---\n[\s\S]*?\n---\n/, "") : "";
        c = npcFromAdversary({ ...t.note, body }, rules.ix);
      } else ({ character: c, notes } = npcFromSwa(t.swa!, rules.ix));
      const file = await this.createCharacterFile(c);
      await this.openView(file);
      if (notes.length) new Notice(`Copied ${c.name}. Not matched:\n• ${notes.join("\n• ")}`, 10000);
    }).open();
  }

  async npcFromCharacterFile(file: TFile) {
    const pc = readCharacter(await this.app.vault.read(file));
    if (!pc) { new Notice("That note isn't a builder character."); return; }
    if (isNpc(pc)) { new Notice(`${pc.name} is already an NPC.`); return; }
    const c = npcFromCharacter(pc, await this.rules());
    const out = await this.createCharacterFile(c);
    await this.openView(out);
    new Notice(`Made “${out.basename}”, a nemesis with ${pc.name}'s numbers. Change its type on the Profile tab.`);
  }

  async loadSwaLibrary(): Promise<SwaAdversary[]> {
    const f = this.app.vault.getFileByPath(this.datasetPath(SWA_NOTE));
    if (!f) return [];
    const m = /```swrpg-adversaries\n([\s\S]*?)\n```/.exec(await this.app.vault.cachedRead(f));
    try { return m ? (JSON.parse(m[1]) as SwaAdversary[]) : []; } catch { return []; }
  }

  /** A Star Wars Adversaries file: a handful become NPC notes; a big one (their whole database) becomes the template library. */
  async importSwa(list: SwaAdversary[]) {
    if (list.length > 12) {
      const folder = normalizePath(this.opts.datasetFolder);
      if (!this.app.vault.getFolderByPath(folder)) await this.app.vault.createFolder(folder);
      const text = `---\ntags:\n  - swrpg/dataset\n---\nAdversaries imported from a Star Wars Adversaries (swa.stoogoff.com) file, for **New NPC from an adversary stat block**.\n\n\`\`\`swrpg-adversaries\n${JSON.stringify(list)}\n\`\`\`\n`;
      const path = this.datasetPath(SWA_NOTE);
      const existing = this.app.vault.getFileByPath(path);
      if (existing) await this.app.vault.process(existing, () => text); else await this.app.vault.create(path, text);
      new Notice(`Saved ${list.length} adversaries as NPC templates (${path}). Use “New NPC from an adversary stat block” to copy one.`, 8000);
      return;
    }
    const rules = await this.rules();
    let last: TFile | null = null;
    const notes: string[] = [];
    for (const a of list) {
      const r = npcFromSwa(a, rules.ix);
      last = await this.createCharacterFile(r.character);
      notes.push(...r.notes.map((x) => `${a.name}: ${x}`));
    }
    if (last) await this.openView(last);
    new Notice(`Imported ${list.length} NPC${list.length > 1 ? "s" : ""} into ${this.opts.npcFolder}.${notes.length ? `\n\nNot matched:\n• ${notes.join("\n• ")}` : ""}`, notes.length ? 12000 : 5000);
  }

  /** Open the sheet and hand it to Obsidian's own Export to PDF (desktop only). */
  async exportPdf(file: TFile) {
    if (!Platform.isDesktopApp) { new Notice("PDF export needs Obsidian on desktop."); return; }
    const leaf = this.app.workspace.getLeavesOfType("markdown").find((l) => (l.view as { file?: TFile }).file?.path === file.path) ?? this.app.workspace.getLeaf("tab");
    await leaf.openFile(file, { active: true });
    this.app.workspace.setActiveLeaf(leaf, { focus: true });
    const commands = (this.app as unknown as { commands: { executeCommandById(id: string): boolean } }).commands;
    if (!commands.executeCommandById("workspace:export-pdf")) new Notice("Couldn't start Obsidian's Export to PDF. Open the sheet and use the ⋯ menu → Export to PDF.");
  }

  /** Upgrade presets from rules notes laid out like the wiki's Droid Hardware page. */
  async upgradePresets(): Promise<UpgradePreset[]> {
    const ix = (await this.rules()).ix;
    const out: UpgradePreset[] = [];
    const folder = "Rules & Reference/";
    for (const f of this.app.vault.getMarkdownFiles()) {
      if (!f.path.startsWith(folder) && !f.path.startsWith(normalizePath(this.opts.charactersFolder) + "/")) continue;
      const text = await this.app.vault.cachedRead(f);
      if (text.includes("**XP Cost:**") && text.includes("**Modifiers:**")) out.push(...parseUpgradeNote(text, ix, f.basename));
    }
    return out.sort((a, b) => a.upgrade.name.localeCompare(b.upgrade.name));
  }

  async exportSwa(file: TFile) {
    const c = readCharacter(await this.app.vault.read(file));
    if (!c || !isNpc(c)) { new Notice("That note isn't a builder NPC."); return; }
    await this.saveExport(`${c.name}.swa.json`, JSON.stringify([npcToSwa(c, await this.rules())], null, 1), "application/json");
  }

  async exportAllSwa() {
    const rules = await this.rules();
    const out: SwaAdversary[] = [];
    for (const f of this.app.vault.getMarkdownFiles()) {
      const text = await this.app.vault.cachedRead(f);
      if (!isCharacterNote(text)) continue;
      const c = readCharacter(text);
      if (c && isNpc(c)) out.push(npcToSwa(c, rules));
    }
    if (!out.length) { new Notice("No builder NPCs in this vault yet."); return; }
    await this.saveExport("swrpg-npcs.swa.json", JSON.stringify(out, null, 1), "application/json");
    new Notice(`Exported ${out.length} NPCs. In Star Wars Adversaries, use Import to load them.`);
  }

  newCharacterPrompt() {
    new TextPrompt(this.app, "New character", "Name", async (name) => {
      const file = await this.createCharacterFile(newCharacter(name || "New Character"));
      await this.openView(file);
    }).open();
  }

  importPrompt() {
    const input = createEl("input", { attr: { type: "file", accept: ".json,.xml" } });
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        const text = await f.text();
        if (text.trimStart().startsWith("[")) {
          const list = JSON.parse(text) as unknown;
          if (isSwaList(list)) { await this.importSwa(list); return; }
        }
        const rules = await this.rules();
        const { character, notes } = importAny(text, rules);
        const file = await this.createCharacterFile(character);
        await this.openView(file);
        new Notice(`Imported ${character.name}.${notes.length ? `\n${notes.length} things need checking — see the builder's warnings.` : ""}`);
        if (notes.length) console.warn("SWRPG import notes", notes);
      } catch (e) {
        new Notice(`Import failed: ${(e as Error).message}`);
      }
    };
    input.click();
  }

  async exportFile(file: TFile) {
    const c = readCharacter(await this.app.vault.read(file));
    if (!c) { new Notice("That note isn't a builder character."); return; }
    await this.saveExport(`${c.name}.swrpg.json`, exportJson(c), "application/json");
  }

  /** Download on desktop; on mobile (no downloads) or by setting, write into the export folder. */
  async saveExport(name: string, text: string, type: string) {
    if (!Platform.isMobile && !this.opts.exportToVault) { download(name, text, type); return; }
    const folder = normalizePath(this.opts.exportFolder || "SWRPG exports");
    if (!this.app.vault.getFolderByPath(folder)) await this.app.vault.createFolder(folder);
    const path = normalizePath(`${folder}/${name.replace(/[\\/:*?"<>|#^[\]]/g, "")}`);
    const existing = this.app.vault.getFileByPath(path);
    if (existing) await this.app.vault.process(existing, () => text);
    else await this.app.vault.create(path, text);
    new Notice(`Saved ${path}`);
  }

  async exportOggDude(file: TFile) {
    const c = readCharacter(await this.app.vault.read(file));
    if (!c) { new Notice("That note isn't a builder character."); return; }
    if (isNpc(c)) { new Notice("OggDude's format is for player characters. Export NPCs as Star Wars Adversaries JSON instead."); return; }
    const { xml, notes } = exportOggDude(c, await this.rules());
    await this.saveExport(`${c.name}.xml`, xml, "application/xml");
    new Notice(`Exported ${c.name} as OggDude XML (also imports into RPG Sessions).${notes.length ? `\n\nNot carried over:\n• ${notes.join("\n• ")}` : ""}`, notes.length ? 15000 : 5000);
  }

  // ---------- OggDude datasets ----------
  // Each dataset is a note in `datasetFolder` holding the pack as JSON in a `swrpg-dataset` code block.
  // Notes sync with every method (Obsidian Sync, iCloud, git); extra files in the plugin folder don't.
  datasetPath(name: string) { return normalizePath(`${this.opts.datasetFolder}/${name.replace(/[\\/:*?"<>|#^[\]]+/g, "_")}.md`); }

  private datasetNote(pack: DatasetPack) {
    return [
      "---", "swrpg-dataset: true", `name: ${JSON.stringify(pack.name)}`, `imported: ${JSON.stringify(pack.importedAt)}`, "---",
      "```swrpg-dataset", JSON.stringify(pack, null, 1), "```", "",
    ].join("\n");
  }

  /** Imported packs: earlier entries in settings win name clashes; any others in the folder come after, by name. */
  async loadPacks(): Promise<DatasetPack[]> {
    const folder = this.app.vault.getFolderByPath(normalizePath(this.opts.datasetFolder));
    if (!folder) return [];
    const packs: DatasetPack[] = [];
    for (const f of folder.children) {
      if (!(f instanceof TFile) || f.extension !== "md") continue;
      const m = /```swrpg-dataset\n([\s\S]*?)\n```/.exec(await this.app.vault.cachedRead(f));
      if (!m) continue;
      try { packs.push(JSON.parse(m[1]) as DatasetPack); } catch { new Notice(`SWRPG: couldn't read dataset ${f.path}.`); }
    }
    const rank = (p: DatasetPack) => { const i = this.opts.datasets.indexOf(p.name); return i < 0 ? 1e6 : i; };
    return packs.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  }

  async addPack(pack: DatasetPack, quiet = false) {
    const folder = normalizePath(this.opts.datasetFolder);
    if (!this.app.vault.getFolderByPath(folder)) await this.app.vault.createFolder(folder);
    const path = this.datasetPath(pack.name);
    const existing = this.app.vault.getFileByPath(path);
    if (existing) await this.app.vault.process(existing, () => this.datasetNote(pack));
    else await this.app.vault.create(path, this.datasetNote(pack));
    if (!this.opts.datasets.includes(pack.name)) this.opts.datasets.push(pack.name);
    await this.saveSettings();
    await this.ensureCompendium(true);
    if (quiet) return;
    new MessageModal(this.app, `Imported “${pack.name}”`, [
      `${pack.specs.length} specialisations, ${pack.talents.length} talents, ${pack.careers.length} careers, ${pack.forcePowers.length} Force powers, ${pack.signatures.length} signature abilities read.`,
      ...this.mergeReport,
    ]).open();
  }

  async removePack(name: string) {
    this.opts.datasets = this.opts.datasets.filter((f) => f !== name);
    const f = this.app.vault.getFileByPath(this.datasetPath(name));
    if (f) await this.app.fileManager.trashFile(f);
    await this.saveSettings();
  }

  /** Older versions kept datasets as JSON files in the plugin folder: move them into dataset notes. */
  private async migrateDatasets() {
    const dir = normalizePath(`${this.manifest.dir}/datasets`);
    const ad = this.app.vault.adapter;
    if (!(await ad.exists(dir))) return;
    const { files } = await ad.list(dir);
    const tidy = async () => { try { if (!(await ad.list(dir)).files.length) await ad.rmdir(dir, true); } catch { /* left for next start */ } };
    if (!files.some((x) => x.endsWith(".json"))) { await tidy(); return; }
    const order: string[] = [];
    for (const file of files.filter((x) => x.endsWith(".json"))) {
      try {
        const pack = JSON.parse(await ad.read(file)) as DatasetPack;
        if (!this.app.vault.getFileByPath(this.datasetPath(pack.name))) await this.addPack(pack, true);
        order.push(pack.name);
        await ad.remove(file);
      } catch { new Notice(`SWRPG: couldn't move dataset ${file}.`); }
    }
    // Keep the old merge order (it was stored by file name).
    const byFile = (n: string) => this.opts.datasets.findIndex((d) => d.replace(/\.json$/, "") === n.replace(/[^\w .()-]+/g, "_"));
    this.opts.datasets = order.sort((a, b) => byFile(a) - byFile(b));
    await this.saveSettings();
    await tidy();
    this.compendium = null;
    new Notice(`SWRPG: moved ${order.length} dataset${order.length === 1 ? "" : "s"} into “${this.opts.datasetFolder}”, so they sync to other devices.`);
  }

  /** Pick an OggDude dataset: an exported .zip, or a DataCustom folder. */
  importDatasetPrompt(folder: boolean) {
    const input = createEl("input", { attr: folder ? { type: "file", webkitdirectory: "", multiple: "" } : { type: "file", accept: ".zip" } });
    input.onchange = async () => {
      const list = [...(input.files ?? [])];
      if (!list.length) return;
      try {
        let files: DatasetFile[];
        let name: string;
        if (folder) {
          files = await Promise.all(list.filter((f) => f.name.toLowerCase().endsWith(".xml")).map(async (f) => ({ path: (f as File & { webkitRelativePath: string }).webkitRelativePath || f.name, text: await f.text() })));
          name = ((list[0] as File & { webkitRelativePath: string }).webkitRelativePath || "Dataset").split("/")[0];
        } else {
          files = await unzip(await list[0].arrayBuffer());
          name = list[0].name.replace(/\.zip$/i, "").replace(/^SWDataSet-/, "");
        }
        new TextPrompt(this.app, "Name this dataset", "Name", async (n) => {
          const pack = parseDataset(n || name, files);
          if (!pack.specs.length && !pack.forcePowers.length && !pack.signatures.length && !pack.talents.length) { new Notice("No OggDude data found there."); return; }
          await this.addPack(pack);
        }, name, "Import").open();
      } catch (e) { new Notice(`Dataset import failed: ${(e as Error).message}`); }
    };
    input.click();
  }

  async saveDataPack() {
    await this.ensureCompendium(true);
    const comp = this.fullCompendium!;
    const p = normalizePath(`${this.manifest.dir}/${PACK}`);
    await this.app.vault.adapter.write(p, JSON.stringify(comp));
    new Notice(`Saved rules data pack to ${p}. Copy the plugin folder into another vault to use the builder without the wiki.`);
  }
}

export function download(name: string, text: string, type: string) {
  const a = createEl("a", { attr: { href: URL.createObjectURL(new Blob([text], { type })), download: name } });
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * Hide homebrew and/or reSpec content from pickers. reSpec specialisations are flagged homebrew in the wiki,
 * so they get their own switch. Talents are never filtered: an imported or older character may own them.
 */
function filterContent(c: Compendium, homebrew: boolean, respec: boolean): Compendium {
  const f = <T extends { homebrew: boolean }>(a: T[]) => (homebrew ? a : a.filter((x) => !x.homebrew));
  return {
    ...c, species: f(c.species),
    forcePowers: c.forcePowers.filter((p) => (p.respec ? respec : homebrew || !p.homebrew)),
    signatures: c.signatures.filter((p) => (p.respec ? respec : homebrew || !p.homebrew)),
    weapons: f(c.weapons), armour: f(c.armour), gear: f(c.gear), attachments: f(c.attachments),
    specs: c.specs.filter((s) => (s.respec ? respec : homebrew || !s.homebrew)),
  };
}

class ConflictModal extends Modal {
  private resolve: (v: "copy" | "overwrite" | "cancel") => void = () => {};
  private chosen = false;
  constructor(app: App, private name: string) { super(app); }
  ask() { return new Promise<"copy" | "overwrite" | "cancel">((r) => { this.resolve = r; this.open(); }); }
  private pick(v: "copy" | "overwrite" | "cancel") { this.chosen = true; this.resolve(v); this.close(); }
  onOpen() {
    this.titleEl.setText("The sheet was edited by hand");
    this.contentEl.createEl("p", { text: `Someone changed the generated sheet in “${this.name}” since the builder last wrote it. Saving from the builder replaces the sheet. (Text outside the sheet markers is always kept.)` });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText("Keep a copy, then update").setCta().onClick(() => this.pick("copy")))
      .addButton((b) => destructive(b.setButtonText("Overwrite")).onClick(() => this.pick("overwrite")))
      .addButton((b) => b.setButtonText("Don't save").onClick(() => this.pick("cancel")));
  }
  onClose() { if (!this.chosen) this.resolve("cancel"); this.contentEl.empty(); }
}

class MessageModal extends Modal {
  constructor(app: App, private title: string, private lines: string[]) { super(app); }
  onOpen() {
    this.titleEl.setText(this.title);
    const ul = this.contentEl.createEl("ul");
    for (const l of this.lines) ul.createEl("li", { text: l });
  }
  onClose() { this.contentEl.empty(); }
}

class TextPrompt extends Modal {
  constructor(app: App, private title: string, private label: string, private done: (v: string) => void | Promise<void>, private initial = "", private cta = "Create") { super(app); }
  onOpen() {
    this.titleEl.setText(this.title);
    let value = this.initial;
    new Setting(this.contentEl).setName(this.label).addText((t) => {
      t.setValue(this.initial);
      t.onChange((v) => (value = v));
      t.inputEl.addEventListener("keydown", (e) => { if (e.key === "Enter") { this.close(); void this.done(value.trim()); } });
      window.setTimeout(() => t.inputEl.focus(), 0);
    });
    new Setting(this.contentEl).addButton((b) => b.setButtonText(this.cta).setCta().onClick(() => { this.close(); void this.done(value.trim()); }));
  }
  onClose() { this.contentEl.empty(); }
}

class NewNpcModal extends Modal {
  constructor(app: App, private done: (name: string, type: AdversaryType) => void | Promise<void>) { super(app); }
  onOpen() {
    this.titleEl.setText("New NPC");
    let name = "", type: AdversaryType = "Rival";
    const go = () => { this.close(); void this.done(name.trim(), type); };
    new Setting(this.contentEl).setName("Name").addText((t) => {
      t.onChange((v) => (name = v));
      t.inputEl.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
      window.setTimeout(() => t.inputEl.focus(), 0);
    });
    new Setting(this.contentEl).setName("Type").setDesc("Minions come in groups; rivals are named mooks; nemeses are full characters with strain.")
      .addDropdown((d) => { for (const t of ADVERSARY_TYPES) d.addOption(t, t); d.setValue(type).onChange((v) => (type = v as AdversaryType)); });
    new Setting(this.contentEl).addButton((b) => b.setButtonText("Create").setCta().onClick(go));
  }
  onClose() { this.contentEl.empty(); }
}

class TemplatePicker extends FuzzySuggestModal<Template> {
  constructor(app: App, private list: Template[], private chosen: (t: Template) => void | Promise<void>) {
    super(app);
    this.setPlaceholder("Copy which adversary? (vault notes and imported Star Wars Adversaries)");
  }
  getItems() { return this.list; }
  getItemText(t: Template) { return t.label; }
  onChooseItem(t: Template) { void this.chosen(t); }
}

class SwrpgSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: SwrpgPlugin) { super(app, plugin); }
  display() {
    const { containerEl: el } = this;
    const s = this.plugin.opts;
    el.empty();
    new Setting(el).setName("Characters folder").setDesc("Where new character notes are created.")
      .addText((t) => t.setValue(s.charactersFolder).onChange(async (v) => { s.charactersFolder = v || "Characters"; await this.plugin.saveSettings(); }));
    new Setting(el).setName("NPC folder").setDesc("Where new NPC (adversary) notes are created.")
      .addText((t) => t.setValue(s.npcFolder).onChange(async (v) => { s.npcFolder = v || "Characters/NPCs"; await this.plugin.saveSettings(); }));
    new Setting(el).setName("Adversary notes folder").setDesc("Notes here with an adversary_type property are offered as templates for new NPCs.")
      .addText((t) => t.setValue(s.adversaryFolder).onChange(async (v) => { s.adversaryFolder = v || "Adversaries & Creatures"; await this.plugin.saveSettings(); }));
    new Setting(el).setName("Link to rules notes").setDesc("Skills, talents, gear and so on link to their wiki notes. Turn off for sheets you'll share outside this vault.")
      .addToggle((t) => t.setValue(s.links).onChange(async (v) => { s.links = v; await this.plugin.saveSettings(); }));
    new Setting(el).setName("Talent rules text on the sheet").setDesc("Print each talent's full description under its name.")
      .addToggle((t) => t.setValue(s.talentText).onChange(async (v) => { s.talentText = v; await this.plugin.saveSettings(); }));
    new Setting(el).setName("Include homebrew").setDesc("Offer the wiki's community homebrew species, specialisations and gear.")
      .addToggle((t) => t.setValue(s.homebrew).onChange(async (v) => { s.homebrew = v; await this.plugin.saveSettings(); }));
    new Setting(el).setName("Include reSpec specialisations").setDesc("The wiki's “(reSpec)” fan rewrites of official specialisations. Separate from the homebrew switch.")
      .addToggle((t) => t.setValue(s.respec).onChange(async (v) => { s.respec = v; await this.plugin.saveSettings(); }));
    new Setting(el).setName("Enforce talent tree paths").setDesc("Only allow talents next to one you already own. The wiki doesn't record which boxes are actually joined, so this assumes all neighbours are — turn off for trees with gaps.")
      .addToggle((t) => t.setValue(s.strictTrees).onChange(async (v) => { s.strictTrees = v; await this.plugin.saveSettings(); }));
    new Setting(el).setName("Pay for gear").setDesc("Adding gear deducts its price from the character's credits.")
      .addToggle((t) => t.setValue(s.deductCredits).onChange(async (v) => { s.deductCredits = v; await this.plugin.saveSettings(); }));

    new Setting(el).setName("OggDude datasets").setHeading().setDesc("Import OggDude Character Generator datasets to add talent tree connections, Force power and signature ability trees, and content the wiki lacks (reSpec, homebrew). Entries matching a vault note only fill gaps; differing ones are added as named variants. Earlier datasets win clashes.");
    for (const file of s.datasets) {
      new Setting(el).setName(file).addButton((b) => destructive(b.setButtonText("Remove")).onClick(async () => { await this.plugin.removePack(file); this.update(); }));
    }
    const imp = new Setting(el).setName("Import a dataset")
      .addButton((b) => b.setButtonText("From .zip").onClick(() => this.plugin.importDatasetPrompt(false)));
    if (!Platform.isMobile) imp.addButton((b) => b.setButtonText("From folder").onClick(() => this.plugin.importDatasetPrompt(true)));
    new Setting(el).setName("Dataset folder").setDesc("Each imported dataset is a note here, so it syncs to your other devices. Delete a note to remove its dataset.")
      .addText((t) => t.setValue(s.datasetFolder).onChange(async (v) => { s.datasetFolder = v || "SWRPG datasets"; await this.plugin.saveSettings(); }));

    new Setting(el).setName("Exports").setHeading();
    if (!Platform.isMobile) new Setting(el).setName("Save exports into the vault").setDesc("Instead of downloading them. (On mobile, exports always go into the vault.)")
      .addToggle((t) => t.setValue(s.exportToVault).onChange(async (v) => { s.exportToVault = v; await this.plugin.saveSettings(); }));
    new Setting(el).setName("Export folder").addText((t) => t.setValue(s.exportFolder).onChange(async (v) => { s.exportFolder = v || "SWRPG exports"; await this.plugin.saveSettings(); }));
    if (this.plugin.mergeReport.length) {
      const d = el.createEl("details");
      d.createEl("summary", { text: "Last merge report" });
      const ul = d.createEl("ul");
      for (const l of this.plugin.mergeReport) ul.createEl("li", { text: l });
    }

    new Setting(el).setName("Rules folders").setHeading().setDesc("Where the wiki keeps each kind of note. Defaults match the SWRPG wiki vault.");
    for (const key of Object.keys(DEFAULT_FOLDERS) as (keyof FolderSettings)[]) {
      new Setting(el).setName(key).addText((t) => t.setPlaceholder(DEFAULT_FOLDERS[key]).setValue(s.folders[key])
        .onChange(async (v) => { s.folders[key] = v || DEFAULT_FOLDERS[key]; await this.plugin.saveSettings(); }));
    }
  }
}
