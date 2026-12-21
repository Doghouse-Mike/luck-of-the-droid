import { App, Modal, Notice, Plugin, PluginSettingTab, Setting, TFile, normalizePath } from "obsidian";
import { buildCompendium, Compendium, DEFAULT_FOLDERS, FolderSettings, Index, SourceFile } from "./compendium";
import { Character, newCharacter } from "./model";
import { Rules } from "./rules";
import { renderSheet } from "./sheet";
import { isCharacterNote, readCharacter, writeCharacter } from "./store";
import { CharacterView, VIEW_TYPE } from "./view";
import { exportJson, importAny } from "./io";
import { exportOggDude } from "./oggdude";

export interface Settings {
  folders: FolderSettings;
  charactersFolder: string;
  links: boolean;
  talentText: boolean;
  homebrew: boolean;
  respec: boolean;
  strictTrees: boolean;
  deductCredits: boolean;
}
const DEFAULTS: Settings = {
  folders: { ...DEFAULT_FOLDERS },
  charactersFolder: "Characters",
  links: true,
  talentText: true,
  homebrew: false,
  respec: false,
  strictTrees: true,
  deductCredits: true,
};
const PACK = "compendium.json";

export default class SwrpgPlugin extends Plugin {
  opts!: Settings;
  compendium: Compendium | null = null;
  /** True when the data came from vault notes (so links resolve); false for a bundled data pack. */
  fromVault = false;
  private loading: Promise<void> | null = null;

  async onload() {
    this.opts = Object.assign({}, DEFAULTS, await this.loadData());
    this.opts.folders = { ...DEFAULT_FOLDERS, ...this.opts.folders };
    this.registerView(VIEW_TYPE, (leaf) => new CharacterView(leaf, this));
    this.registerHoverLinkSource(VIEW_TYPE, { display: "SWRPG Character Builder", defaultMod: false });
    this.addSettingTab(new SwrpgSettingTab(this.app, this));

    this.addRibbonIcon("user-round-plus", "SWRPG: open character builder", () => this.openForActiveOrNew());
    this.addCommand({ id: "new-character", name: "New character", callback: () => this.newCharacterPrompt() });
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
    this.addCommand({ id: "rebuild-data", name: "Rebuild rules data from vault", callback: async () => { this.compendium = null; await this.ensureCompendium(true); } });
    this.addCommand({ id: "save-data-pack", name: "Save rules data pack (for use without the wiki vault)", callback: () => this.saveDataPack() });

    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      if (!(file instanceof TFile) || file.extension !== "md") return;
      menu.addItem((i) => i.setTitle("Edit in SWRPG character builder").setIcon("swords").onClick(() => this.openCharacterIfNote(file)));
    }));
    // Keep rules data fresh when the wiki notes change.
    const stale = (path: string) => {
      if (Object.values(this.opts.folders).some((f) => path.startsWith(f + "/"))) this.compendium = null;
    };
    this.registerEvent(this.app.vault.on("modify", (f) => stale(f.path)));
    this.registerEvent(this.app.vault.on("create", (f) => stale(f.path)));
    this.registerEvent(this.app.vault.on("delete", (f) => stale(f.path)));
  }

  async saveSettings() { await this.saveData(this.opts); this.compendium = null; }

  async ensureCompendium(force = false): Promise<Compendium> {
    if (this.compendium && !force) return this.compendium;
    if (!this.loading) {
      this.loading = (async () => {
        const folders = Object.values(this.opts.folders).map((f) => f.replace(/\/$/, "") + "/");
        const files = this.app.vault.getMarkdownFiles().filter((f) => folders.some((d) => f.path.startsWith(d)));
        const src: SourceFile[] = await Promise.all(files.map(async (f) => ({ path: f.path, text: await this.app.vault.cachedRead(f) })));
        let comp = buildCompendium(src, this.opts.folders);
        this.fromVault = comp.specs.length > 0 && comp.skills.length > 0;
        if (!this.fromVault) {
          const p = normalizePath(`${this.manifest.dir}/${PACK}`);
          if (await this.app.vault.adapter.exists(p)) comp = JSON.parse(await this.app.vault.adapter.read(p)) as Compendium;
          else new Notice("SWRPG: no rules notes found in the configured folders, and no data pack. Check the plugin settings.");
        }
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

  async saveCharacter(file: TFile, c: Character) {
    const rules = await this.rules();
    const sheet = renderSheet(c, rules, { links: this.linksOn(), talentText: this.opts.talentText });
    await this.app.vault.process(file, (prev) => writeCharacter(c, sheet, prev));
  }

  async createCharacterFile(c: Character): Promise<TFile> {
    const folder = normalizePath(this.opts.charactersFolder);
    if (!this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
    let path = normalizePath(`${folder}/${c.name.replace(/[\\/:*?"<>|#^[\]]/g, "")}.md`);
    for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) path = normalizePath(`${folder}/${c.name} ${n}.md`);
    const rules = await this.rules();
    const sheet = renderSheet(c, rules, { links: this.linksOn(), talentText: this.opts.talentText });
    return this.app.vault.create(path, writeCharacter(c, sheet));
  }

  async openView(file: TFile) {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE).find((l) => (l.view as unknown as CharacterView).file?.path === file.path);
    const leaf = existing ?? this.app.workspace.getLeaf("tab");
    await leaf.setViewState({ type: VIEW_TYPE, active: true, state: { file: file.path } });
    this.app.workspace.revealLeaf(leaf);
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
        const rules = await this.rules();
        const { character, notes } = importAny(await f.text(), rules);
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
    download(`${c.name}.swrpg.json`, exportJson(c), "application/json");
  }

  async exportOggDude(file: TFile) {
    const c = readCharacter(await this.app.vault.read(file));
    if (!c) { new Notice("That note isn't a builder character."); return; }
    const { xml, notes } = exportOggDude(c, await this.rules());
    download(`${c.name}.xml`, xml, "application/xml");
    new Notice(`Exported ${c.name} as OggDude XML (also imports into RPG Sessions).${notes.length ? `\n\nNot carried over:\n• ${notes.join("\n• ")}` : ""}`, notes.length ? 15000 : 5000);
  }

  async saveDataPack() {
    const comp = await this.ensureCompendium(true);
    const p = normalizePath(`${this.manifest.dir}/${PACK}`);
    await this.app.vault.adapter.write(p, JSON.stringify(comp));
    new Notice(`Saved rules data pack to ${p}. Copy the plugin folder into another vault to use the builder without the wiki.`);
  }
}

export function download(name: string, text: string, type: string) {
  const a = createEl("a", { attr: { href: URL.createObjectURL(new Blob([text], { type })), download: name } });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * Hide homebrew and/or reSpec content from pickers. reSpec specialisations are flagged homebrew in the wiki,
 * so they get their own switch. Talents are never filtered: an imported or older character may own them.
 */
function filterContent(c: Compendium, homebrew: boolean, respec: boolean): Compendium {
  const f = <T extends { homebrew: boolean }>(a: T[]) => (homebrew ? a : a.filter((x) => !x.homebrew));
  return {
    ...c, species: f(c.species), forcePowers: f(c.forcePowers), signatures: f(c.signatures),
    weapons: f(c.weapons), armour: f(c.armour), gear: f(c.gear), attachments: f(c.attachments),
    specs: c.specs.filter((s) => (s.respec ? respec : homebrew || !s.homebrew)),
  };
}

class TextPrompt extends Modal {
  constructor(app: App, private title: string, private label: string, private done: (v: string) => void) { super(app); }
  onOpen() {
    this.titleEl.setText(this.title);
    let value = "";
    new Setting(this.contentEl).setName(this.label).addText((t) => {
      t.onChange((v) => (value = v));
      t.inputEl.addEventListener("keydown", (e) => { if (e.key === "Enter") { this.close(); this.done(value.trim()); } });
      setTimeout(() => t.inputEl.focus(), 0);
    });
    new Setting(this.contentEl).addButton((b) => b.setButtonText("Create").setCta().onClick(() => { this.close(); this.done(value.trim()); }));
  }
  onClose() { this.contentEl.empty(); }
}

class SwrpgSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: SwrpgPlugin) { super(app, plugin); }
  display() {
    const { containerEl: el } = this;
    const s = this.plugin.opts;
    el.empty();
    new Setting(el).setName("Characters folder").setDesc("Where new character notes are created.")
      .addText((t) => t.setValue(s.charactersFolder).onChange(async (v) => { s.charactersFolder = v || "Characters"; await this.plugin.saveSettings(); }));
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

    new Setting(el).setName("Rules folders").setHeading().setDesc("Where the wiki keeps each kind of note. Defaults match the SWRPG wiki vault.");
    for (const key of Object.keys(DEFAULT_FOLDERS) as (keyof FolderSettings)[]) {
      new Setting(el).setName(key).addText((t) => t.setPlaceholder(DEFAULT_FOLDERS[key]).setValue(s.folders[key])
        .onChange(async (v) => { s.folders[key] = v || DEFAULT_FOLDERS[key]; await this.plugin.saveSettings(); }));
    }
  }
}
