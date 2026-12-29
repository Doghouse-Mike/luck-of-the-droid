import { App, FuzzySuggestModal, Menu, Modal, Notice, Platform, Plugin, PluginSettingTab, Setting, SettingDefinitionItem, SettingGroupItem, TFile, Vault, normalizePath } from "obsidian";
import { destructive } from "./ui";
import { BUNDLE_GZ_B64 } from "./bundled-data";
import { DEFAULT_MIRROR, LinkMode, Linker } from "./links";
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
import { fillFromBundle, filterContent, mergePacks } from "./merge";

export interface Settings {
  folders: FolderSettings;
  /** Folder the rules notes sit under, when the wiki was copied into a subfolder of a bigger vault ("" = vault root). */
  rulesRoot: string;
  charactersFolder: string;
  /** Where new NPC notes go. */
  npcFolder: string;
  /** The vault's adversary stat-block notes, offered as NPC templates. */
  adversaryFolder: string;
  /** Old on/off switch (before 0.2), read once to set `linkTo`. */
  links?: boolean;
  /** Where sheet links point. "auto": vault notes when the rules notes are here, otherwise the online wiki. */
  linkTo: LinkSetting;
  /** Base address of a Quartz mirror of the FFG wiki, for linkTo "mirror". */
  mirrorUrl: string;
  talentText: boolean;
  /** Draw dice and result icons before links to the wiki's Narrative Dice headings, in every note. */
  diceIcons: boolean;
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
  rulesRoot: "",
  charactersFolder: "Characters",
  npcFolder: "Characters/NPCs",
  adversaryFolder: "Adversaries & Creatures",
  linkTo: "auto",
  mirrorUrl: DEFAULT_MIRROR,
  talentText: true,
  diceIcons: true,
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
type LinkSetting = "auto" | LinkMode;
/** The rules data built into the plugin (see tools/build-bundle.ts). */
interface Bundle { version: number; built: string; comp: Compendium; notes: Record<string, [string] | [string, string]>; upgrades: Record<string, string>; }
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
    const saved = (await this.loadData()) as Partial<Settings> | null;
    this.opts = Object.assign({}, DEFAULTS, saved);
    if (saved && saved.linkTo === undefined && saved.links === false) this.opts.linkTo = "none";
    delete this.opts.links;
    this.applyDiceIcons();
    this.registerEvent(this.app.workspace.on("window-open", (win) => win.doc.body.toggleClass("lotd-dice-icons", this.opts.diceIcons)));
    this.opts.folders = { ...DEFAULT_FOLDERS, ...this.opts.folders };
    this.registerView(VIEW_TYPE, (leaf) => new CharacterView(leaf, this));
    this.registerHoverLinkSource(VIEW_TYPE, { display: "Luck of the Droid", defaultMod: false });
    this.addSettingTab(new SwrpgSettingTab(this.app, this));

    this.addRibbonIcon("user-round-plus", "Luck of the Droid", (evt) => void this.ribbonMenu(evt));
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
      bar.createSpan({ text: "Generated by Luck of the Droid — hand edits to the sheet are overwritten (the builder asks first).", cls: "swrpg-editbar-text" });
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
      menu.addItem((i) => i.setTitle("Edit in Luck of the Droid").setIcon("swords").onClick(() => this.openCharacterIfNote(file)));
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
        el.createDiv({ cls: "swrpg-editbar", text: `OggDude dataset “${p.name}”: ${p.specs.length} specialisations, ${p.talents.length} talents, ${p.careers.length} careers, ${p.forcePowers.length} Force powers, ${p.signatures.length} signature abilities. Used by the Luck of the Droid; delete this note to remove the dataset.` });
      } catch { el.createDiv({ text: "SWRPG dataset (unreadable)" }); }
    });
  }

  onunload() { for (const d of this.windowDocs()) d.body.removeClass("lotd-dice-icons"); }

  /** The main window's document and every popout window's. */
  private windowDocs(): Set<Document> {
    const docs = new Set<Document>([this.app.workspace.containerEl.doc]);
    this.app.workspace.iterateAllLeaves((l) => docs.add(l.view.containerEl.doc));
    return docs;
  }
  /** Dice icons are drawn by the stylesheet when the body carries this class (setting "Dice icons"). */
  applyDiceIcons() { for (const d of this.windowDocs()) d.body.toggleClass("lotd-dice-icons", this.opts.diceIcons); }

  async saveSettings() { await this.saveData(this.opts); this.compendium = null; }

  async ensureCompendium(force = false): Promise<Compendium> {
    if (this.compendium && !force) return this.compendium;
    if (!this.loading) {
      this.loading = (async () => {
        const root = this.opts.rulesRoot.trim().replace(/^\/+|\/+$/g, "");
        const ruleFolders = Object.fromEntries(Object.entries(this.opts.folders).map(([k, f]) => [k, root ? `${root}/${f}` : f])) as unknown as FolderSettings;
        const folders = (Object.values(ruleFolders) as string[]).map((f) => f.replace(/\/$/, "") + "/");
        const files = [...new Map(folders.flatMap((d) => this.markdownIn(d)).map((f) => [f.path, f])).values()];
        const src: SourceFile[] = await Promise.all(files.map(async (f) => ({ path: f.path, text: await this.app.vault.cachedRead(f) })));
        let comp = buildCompendium(src, ruleFolders);
        this.fromVault = comp.specs.length > 0 && comp.skills.length > 0;
        if (this.fromVault) fillFromBundle(comp, (await this.bundle()).comp);
        if (!this.fromVault) {
          const p = normalizePath(`${this.manifest.dir}/${PACK}`);
          if (await this.app.vault.adapter.exists(p)) comp = JSON.parse(await this.app.vault.adapter.read(p)) as Compendium;
          else comp = (await this.bundle()).comp;
        }
        const packs = await this.loadPacks();
        if (packs.length) {
          const merged = mergePacks(comp, packs);
          comp = merged.comp;
          this.mergeReport = merged.report;
        } else this.mergeReport = [];
        this.fullCompendium = comp;
        this.linkerNow = await this.linker();
        comp = filterContent(comp, this.opts.homebrew, this.opts.respec);
        this.compendium = comp;
        if (force) new Notice(`Luck of the Droid: loaded ${comp.specs.length} specialisations, ${comp.talents.length} talents, ${comp.weapons.length + comp.armour.length + comp.gear.length} items.`);
      })().finally(() => { this.loading = null; });
    }
    await this.loading;
    return this.compendium!;
  }

  async rules() { return new Rules(new Index(await this.ensureCompendium())); }
  private bundled: Promise<Bundle> | null = null;
  /** The built-in rules data, unpacked on first use. */
  bundle(): Promise<Bundle> {
    this.bundled ??= (async () => {
      const bytes = Uint8Array.from(atob(BUNDLE_GZ_B64), (ch) => ch.charCodeAt(0));
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
      return JSON.parse(await new Response(stream).text()) as Bundle;
    })();
    return this.bundled;
  }

  /** Where links point right now ("auto" resolved against whether the rules notes are in this vault). */
  linkMode(): LinkMode {
    const m = this.opts.linkTo;
    return m === "auto" ? (this.fromVault ? "vault" : "fandom") : m;
  }
  linksOn() { return this.linkMode() !== "none"; }

  /** The sheet linker. Note paths come from the built-in wiki index first (that's the mirror's layout), then this vault. */
  async linker(): Promise<Linker> {
    const mode = this.linkMode();
    if (mode === "vault" || mode === "none") return new Linker(mode);
    const notes = (await this.bundle()).notes;
    return new Linker(mode, (target) => {
      const hit = notes[target];
      if (hit) return { path: hit[0], url: hit[1] };
      const f = this.app.metadataCache.getFirstLinkpathDest(target, "");
      if (!f) return null;
      const src = this.app.metadataCache.getFileCache(f)?.frontmatter?.source as unknown;
      return { url: typeof src === "string" && src.startsWith("http") ? src : undefined };
    }, this.opts.mirrorUrl || DEFAULT_MIRROR);
  }
  /** The linker, ready for synchronous use once `ensureCompendium` has run (the view calls this per render). */
  linkerNow: Linker = new Linker("vault");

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
    const opt = { links: this.linksOn(), linker: this.linkerNow, talentText: this.opts.talentText };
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

  /** Markdown notes in a folder and its subfolders (only that folder is read, not the whole vault). */
  markdownIn(folder: string): TFile[] {
    const dir = this.app.vault.getFolderByPath(normalizePath(folder.replace(/\/+$/, "")));
    const out: TFile[] = [];
    if (dir) Vault.recurseChildren(dir, (f) => { if (f instanceof TFile && f.extension === "md") out.push(f); });
    return out;
  }

  /** Vault adversary notes (by their adversary_type property) plus any imported Star Wars Adversaries library. */
  async templates(): Promise<Template[]> {
    const out: Template[] = [];
    const root = this.opts.rulesRoot.trim().replace(/^\/+|\/+$/g, "");
    const adv = root && !this.opts.adversaryFolder.startsWith(root + "/") ? `${root}/${this.opts.adversaryFolder}` : this.opts.adversaryFolder;
    const folder = normalizePath(adv) + "/";
    for (const f of this.markdownIn(folder)) {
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

  /** Memory Cores and Motivators options: from a note of that name (the whole book), else the wiki's Droid Hardware page. */
  async upgradePresets(): Promise<UpgradePreset[]> {
    const ix = (await this.rules()).ix;
    const byName = (n: string) => this.app.metadataCache.getFirstLinkpathDest(n, "");
    const f = byName("Memory Cores and Motivators") ?? byName("Droid Hardware");
    if (f) return parseUpgradeNote(await this.app.vault.cachedRead(f), ix, f.basename);
    const up = (await this.bundle()).upgrades;
    const name = up["Memory Cores and Motivators"] ? "Memory Cores and Motivators" : "Droid Hardware";
    return up[name] ? parseUpgradeNote(up[name], ix, name) : [];
  }

  async exportSwa(file: TFile) {
    const c = readCharacter(await this.app.vault.read(file));
    if (!c || !isNpc(c)) { new Notice("That note isn't a builder NPC."); return; }
    await this.saveExport(`${c.name}.swa.json`, JSON.stringify([npcToSwa(c, await this.rules())], null, 1), "application/json");
  }

  async exportAllSwa() {
    const rules = await this.rules();
    const out: SwaAdversary[] = [];
    const seen = new Set<string>();
    for (const f of [...this.markdownIn(this.opts.charactersFolder), ...this.markdownIn(this.opts.npcFolder)]) {
      if (seen.has(f.path)) continue;
      seen.add(f.path);
      const text = await this.app.vault.cachedRead(f);
      if (!isCharacterNote(text)) continue;
      const c = readCharacter(text);
      if (c && isNpc(c)) out.push(npcToSwa(c, rules));
    }
    if (!out.length) { new Notice("No builder NPCs in the characters or NPC folders yet."); return; }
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
      try { packs.push(JSON.parse(m[1]) as DatasetPack); } catch { new Notice(`Luck of the Droid: couldn't read dataset ${f.path}.`); }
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
      } catch { new Notice(`Luck of the Droid: couldn't move dataset ${file}.`); }
    }
    // Keep the old merge order (it was stored by file name).
    const byFile = (n: string) => this.opts.datasets.findIndex((d) => d.replace(/\.json$/, "") === n.replace(/[^\w .()-]+/g, "_"));
    this.opts.datasets = order.sort((a, b) => byFile(a) - byFile(b));
    await this.saveSettings();
    await tidy();
    this.compendium = null;
    new Notice(`Luck of the Droid: moved ${order.length} dataset${order.length === 1 ? "" : "s"} into “${this.opts.datasetFolder}”, so they sync to other devices.`);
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
    this.limit = Math.max(100, list.length);
  }
  getItems() { return this.list; }
  getItemText(t: Template) { return t.label; }
  onChooseItem(t: Template) { void this.chosen(t); }
}

/** Names for the rules folder settings. */
const FOLDER_LABELS: Partial<Record<keyof FolderSettings, string>> = {
  skills: "Skills", species: "Species", careers: "Careers", specs: "Specialisations", talents: "Talents",
  forcePowers: "Force powers", signatures: "Signature abilities", weapons: "Weapons", armour: "Armour", gear: "Gear",
  attachments: "Attachments",
};

/** Text settings that fall back to a default when cleared. */
const TEXT_FALLBACK: Partial<Record<keyof Settings, string>> = {
  charactersFolder: "Characters", npcFolder: "Characters/NPCs", adversaryFolder: "Adversaries & Creatures",
  mirrorUrl: DEFAULT_MIRROR, datasetFolder: "SWRPG datasets", exportFolder: "SWRPG exports", rulesRoot: "",
};

class SwrpgSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: SwrpgPlugin) { super(app, plugin); }

  getControlValue(key: string): unknown {
    const s = this.plugin.opts;
    if (key.startsWith("folders.")) return s.folders[key.slice(8) as keyof FolderSettings];
    return (s as unknown as Record<string, unknown>)[key];
  }

  async setControlValue(key: string, value: unknown) {
    const s = this.plugin.opts;
    if (key.startsWith("folders.")) {
      const k = key.slice(8) as keyof FolderSettings;
      s.folders[k] = (typeof value === "string" && value.trim()) || DEFAULT_FOLDERS[k];
    } else {
      const fb = TEXT_FALLBACK[key as keyof Settings];
      (s as unknown as Record<string, unknown>)[key] = typeof value === "string" && fb !== undefined ? value.trim() || fb : value;
    }
    await this.plugin.saveSettings();
    if (key === "diceIcons") this.plugin.applyDiceIcons();
    if (key === "linkTo") this.refreshDomState();
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const s = this.plugin.opts;
    const folders = (Object.keys(DEFAULT_FOLDERS) as (keyof FolderSettings)[]).map((key): SettingGroupItem => ({
      name: FOLDER_LABELS[key] ?? key, desc: `Default: ${DEFAULT_FOLDERS[key]}`,
      control: { type: "folder", key: `folders.${key}`, placeholder: DEFAULT_FOLDERS[key] },
    }));
    return [
      {
        type: "group",
        items: [
          { name: "Characters folder", desc: "Where new character notes are created.", control: { type: "text", key: "charactersFolder", placeholder: "Characters" } },
          { name: "NPC folder", desc: "Where new NPC (adversary) notes are created.", control: { type: "text", key: "npcFolder", placeholder: "Characters/NPCs" } },
          { name: "Adversary notes folder", desc: "Notes here with an adversary_type property are offered as templates for new NPCs.", control: { type: "folder", key: "adversaryFolder", placeholder: "Adversaries & Creatures" } },
          {
            name: "Link names to", aliases: ["wiki", "links", "fandom", "mirror"],
            desc: "Where the skills, talents, gear and dice on a sheet link to. Automatic uses this vault's rules notes when it has them, otherwise the official wiki. Re-save a sheet to update its links.",
            control: { type: "dropdown", key: "linkTo", options: {
              auto: `Automatic (now: ${this.plugin.fromVault ? "this vault" : "official wiki"})`,
              vault: "Notes in this vault", fandom: "Official wiki (Fandom)", mirror: "Wiki mirror", none: "Nothing (plain text)",
            } },
          },
          { name: "Wiki mirror address", desc: "A Quartz site built from the FFG wiki vault. Pages it doesn't have link to the official wiki instead.", visible: () => s.linkTo === "mirror", control: { type: "text", key: "mirrorUrl", placeholder: DEFAULT_MIRROR } },
          { name: "Dice icons", desc: "Show a dice or result icon (boost, setback, advantage, triumph…) before links to the wiki's Narrative Dice note, in sheets and every other note, in reading view.", control: { type: "toggle", key: "diceIcons" } },
          { name: "Talent rules text on the sheet", desc: "Print each talent's full description under its name.", control: { type: "toggle", key: "talentText" } },
          { name: "Include homebrew", desc: "Offer the wiki's community homebrew species, specialisations and gear.", control: { type: "toggle", key: "homebrew" } },
          { name: "Include reSpec specialisations", desc: "The wiki's “(reSpec)” fan rewrites of official specialisations. Separate from the homebrew switch.", control: { type: "toggle", key: "respec" } },
          { name: "Enforce talent tree paths", desc: "Only allow talents next to one you already own. The wiki doesn't record which boxes are actually joined, so this assumes all neighbours are — turn off for trees with gaps.", control: { type: "toggle", key: "strictTrees" } },
          { name: "Pay for gear", desc: "Adding gear deducts its price from the character's credits.", control: { type: "toggle", key: "deductCredits" } },
        ],
      },
      {
        type: "list", heading: "OggDude datasets", emptyState: "No datasets imported.",
        items: s.datasets.map((file) => ({ name: file })),
        onDelete: (i) => { const file = s.datasets[i]; if (file) void this.plugin.removePack(file).then(() => this.update()); },
      },
      {
        type: "group",
        items: [
          {
            name: "Import a dataset", aliases: ["OggDude", "zip", "DataCustom"],
            desc: "Import OggDude Character Generator datasets to add talent tree connections, Force power and signature ability trees, and content the wiki lacks (reSpec, homebrew). Entries matching a vault note only fill gaps; differing ones are added as named variants. Earlier datasets win clashes.",
            render: (st) => {
              st.addButton((b) => b.setButtonText("From .zip").onClick(() => this.plugin.importDatasetPrompt(false)));
              if (!Platform.isMobile) st.addButton((b) => b.setButtonText("From folder").onClick(() => this.plugin.importDatasetPrompt(true)));
            },
          },
          { name: "Dataset folder", desc: "Each imported dataset is a note here, so it syncs to your other devices. Delete a note to remove its dataset.", control: { type: "text", key: "datasetFolder", placeholder: "SWRPG datasets" } },
          {
            name: "Last merge report", visible: () => this.plugin.mergeReport.length > 0,
            render: (st) => {
              const d = st.descEl.createEl("details");
              d.createEl("summary", { text: `${this.plugin.mergeReport.length} notes` });
              const ul = d.createEl("ul");
              for (const l of this.plugin.mergeReport) ul.createEl("li", { text: l });
            },
          },
        ],
      },
      {
        type: "group", heading: "Exports",
        items: [
          { name: "Save exports into the vault", desc: "Instead of downloading them. (On mobile, exports always go into the vault.)", visible: !Platform.isMobile, control: { type: "toggle", key: "exportToVault" } },
          { name: "Export folder", control: { type: "text", key: "exportFolder", placeholder: "SWRPG exports" } },
        ],
      },
      {
        type: "page", name: "Rules folders",
        desc: "Where the wiki keeps each kind of note. Defaults match the SWRPG wiki vault. With no rules notes in this vault, the builder uses its built-in copy of the wiki's rules.",
        items: [
          {
            type: "group",
            items: [
              { name: "Rules notes inside folder", desc: "If you copied the wiki or GM vault into a folder of a bigger vault, name that folder here (e.g. “Star Wars”). Leave empty when the rules folders sit at the top of the vault.", control: { type: "folder", key: "rulesRoot", placeholder: "(vault root)" } },
              ...folders,
            ],
          },
        ],
      },
    ];
  }
}
