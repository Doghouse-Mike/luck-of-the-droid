import { FuzzySuggestModal, ItemView, Platform, Keymap, MarkdownRenderer, Modal, Notice, Setting, TFile, ViewStateResult, WorkspaceLeaf, debounce } from "obsidian";
import { destructive } from "./ui";
import { CHARS, CHAR_ABBR, CharKey, Skill, Spec } from "./compendium";
import { ADVERSARY_TYPES, Character, Item, NpcData, PowerEntry, Tracked, TweakEffect, isNpc } from "./model";
import type { AbilityTree } from "./dataset";
import { buyable, nodeId, treeCost } from "./powers";
import { OTHER_TWEAKS, TALENT_TWEAKS, TWEAK_LABEL, hardPointsUsed, itemStats } from "./items";
import { CREATION_CHAR_CAP, CREATION_SKILL_CAP, Rules, SKILL_CAP, charStepCost, skillStepCost, talentCost } from "./rules";
import { readCharacter } from "./store";
import { dice } from "./sheet";
import type SwrpgPlugin from "./main";

export const VIEW_TYPE = "swrpg-character";
const TABS = [
  ["basics", "Basics"], ["skills", "Characteristics & skills"], ["talents", "Talents"], ["force", "Force & other XP"],
  ["gear", "Gear"], ["story", "Story"], ["xp", "XP"],
] as const;
const NPC_TABS = [["profile", "Profile"], ["npcskills", "Skills"], ["npctalents", "Talents & abilities"], ["gear", "Gear"], ["npcnotes", "Tactics & notes"]] as const;
type Tab = (typeof TABS)[number][0] | (typeof NPC_TABS)[number][0];
const CHAR_NAME: Record<CharKey, string> = { brawn: "Brawn", agility: "Agility", intellect: "Intellect", cunning: "Cunning", willpower: "Willpower", presence: "Presence" };

class Picker<T> extends FuzzySuggestModal<T> {
  constructor(view: CharacterView, private items: T[], private label: (t: T) => string, private chosen: (t: T) => void, placeholder: string) {
    super(view.app);
    this.setPlaceholder(placeholder);
    this.limit = Math.max(100, items.length); // Obsidian shows only 100 by default; let the whole list scroll
  }
  getItems() { return this.items; }
  getItemText(t: T) { return this.label(t); }
  onChooseItem(t: T) { this.chosen(t); }
}

export class CharacterView extends ItemView {
  file: TFile | null = null;
  c: Character | null = null;
  rules: Rules | null = null;
  tab: Tab = "basics";
  private save = debounce(() => void this.flush(), 700, true);

  constructor(leaf: WorkspaceLeaf, private plugin: SwrpgPlugin) { super(leaf); }
  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return this.c ? `⚔ ${this.c.name}` : "Luck of the Droid"; }
  getIcon() { return "swords"; }
  getState() { return { file: this.file?.path ?? null }; }

  async setState(state: { file?: string }, result: ViewStateResult) {
    if (state?.file) await this.loadFile(state.file);
    await super.setState(state, result);
  }

  async loadFile(path: string) {
    const f = this.app.vault.getFileByPath(path);
    if (!f) { this.contentEl.setText(`Character note not found: ${path}`); return; }
    this.file = f;
    this.c = readCharacter(await this.app.vault.read(f));
    this.dirty = false;
    this.rules = await this.plugin.rules();
    this.render();
    // The pane title was drawn before the character loaded; ask Obsidian to redraw it (not in the public API).
    (this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
    this.containerEl.querySelector(".view-header-title")?.setText(this.getDisplayText());
  }

  async onOpen() {
    // The note changed outside the builder (hand edit, Sync, another tool): reload, unless there are unsaved edits here.
    this.registerEvent(this.app.vault.on("modify", async (f) => {
      if (!this.file || f.path !== this.file.path) return;
      const text = await this.app.vault.read(this.file);
      if (text === this.plugin.lastWritten.get(f.path)) return; // our own save
      const fresh = readCharacter(text);
      if (!fresh || JSON.stringify(fresh) === JSON.stringify(this.c)) return;
      if (this.dirty) { new Notice(`${this.file.basename} changed on disk while you had unsaved edits here; your edits will be saved over it.`); return; }
      this.c = fresh;
      this.render();
    }));
    this.registerEvent(this.app.vault.on("rename", (f) => { if (this.file && f === this.file) (this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.(); }));
  }

  async onClose() { await this.flush(); }

  /** Only saves when something was changed here — closing a view never rewrites the note. */
  private async flush() {
    if (!this.file || !this.c || !this.dirty) return;
    const saved = await this.plugin.saveCharacter(this.file, this.c);
    this.unsaved = !saved;
    if (saved) this.dirty = false;
    else this.render();
  }
  private unsaved = false;
  private dirty = false;

  /** Call after every edit: re-render and queue a save. */
  changed() { this.dirty = true; this.render(); this.save(); }

  private confirm(text: string): Promise<boolean> {
    return new Promise((resolve) => {
      const m = new Modal(this.app);
      let done = false;
      const finish = (v: boolean) => { if (!done) { done = true; resolve(v); } m.close(); };
      m.contentEl.createEl("p", { text });
      new Setting(m.contentEl)
        .addButton((b) => destructive(b.setButtonText("Remove")).onClick(() => finish(true)))
        .addButton((b) => b.setButtonText("Cancel").onClick(() => finish(false)));
      m.onClose = () => { if (!done) { done = true; resolve(false); } };
      m.open();
    });
  }

  // ---------- small widgets ----------
  private link(parent: HTMLElement, note: string, label = note) {
    const lk = this.plugin.linkerNow;
    if (!lk.on) return parent.createSpan({ text: label });
    if (!lk.vault) return parent.createEl("a", { text: label, cls: "external-link", href: lk.url(note) ?? "", attr: { target: "_blank", rel: "noopener" } });
    const a = parent.createEl("a", { text: label, cls: "internal-link", href: note });
    a.addEventListener("click", (e) => { e.preventDefault(); void this.app.workspace.openLinkText(note, this.file?.path ?? "", Keymap.isModEvent(e) || "tab"); });
    a.addEventListener("mouseover", (event) => this.app.workspace.trigger("hover-link", { event, source: VIEW_TYPE, hoverParent: this, targetEl: a, linktext: note, sourcePath: this.file?.path ?? "" }));
    return a;
  }
  private stepper(parent: HTMLElement, value: number, set: (v: number) => void, min = 0, max = 99) {
    const w = parent.createDiv({ cls: "swrpg-stepper" });
    const minus = w.createEl("button", { text: "−" });
    w.createSpan({ text: String(value), cls: "swrpg-stepper-value" });
    const plus = w.createEl("button", { text: "+" });
    minus.disabled = value <= min; plus.disabled = value >= max;
    minus.onclick = () => { set(value - 1); this.changed(); };
    plus.onclick = () => { set(value + 1); this.changed(); };
    return w;
  }
  private num(parent: HTMLElement, value: number, set: (v: number) => void, cls = "swrpg-num") {
    const i = parent.createEl("input", { type: "number", cls, value: String(value) });
    i.onchange = () => { set(Number(i.value) || 0); this.changed(); };
    return i;
  }
  private text(parent: HTMLElement, value: string, set: (v: string) => void, placeholder = "", area = false) {
    const i = area ? parent.createEl("textarea", { cls: "swrpg-text" }) : parent.createEl("input", { type: "text", cls: "swrpg-text" });
    i.value = value; i.placeholder = placeholder;
    i.onchange = () => { set(i.value); this.changed(); };
    return i;
  }
  private button(parent: HTMLElement, label: string, run: () => void, cls = "") {
    const b = parent.createEl("button", { text: label, cls });
    b.onclick = run;
    return b;
  }
  private field(parent: HTMLElement, label: string) {
    const f = parent.createDiv({ cls: "swrpg-field" });
    f.createEl("label", { text: label });
    return f;
  }
  private md(parent: HTMLElement, markdown: string) {
    const el = parent.createDiv({ cls: "swrpg-md" });
    void MarkdownRenderer.render(this.app, this.plugin.linkerNow.text(markdown), el, this.file?.path ?? "", this);
    return el;
  }
  private pick<T>(items: T[], label: (t: T) => string, chosen: (t: T) => void, placeholder: string) {
    new Picker(this, items, label, (t) => { chosen(t); this.changed(); }, placeholder).open();
  }
  // ---------- render ----------
  render() {
    const root = this.contentEl;
    const scroll = root.scrollTop;
    root.empty();
    root.addClass("swrpg");
    const c = this.c, r = this.rules;
    if (!c || !r) { root.setText(this.file ? "This note has no SWRPG character data." : "Loading…"); return; }
    const xp = r.xpBreakdown(c), d = r.derived(c);

    const head = root.createDiv({ cls: "swrpg-head" });
    const name = head.createEl("input", { type: "text", cls: "swrpg-name", value: c.name });
    name.onchange = () => { c.name = name.value || c.name; this.changed(); (this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.(); };
    const actions = head.createDiv({ cls: "swrpg-actions" });
    this.button(actions, "Open sheet", () => { if (this.file) void this.app.workspace.getLeaf("split").openFile(this.file); });
    const npc = isNpc(c);
    if (npc && !NPC_TABS.some(([id]) => id === this.tab)) this.tab = "profile";
    if (!npc && !TABS.some(([id]) => id === this.tab)) this.tab = "basics";
    this.button(actions, "Export JSON", () => { if (this.file) void this.plugin.exportFile(this.file); });
    if (Platform.isDesktopApp) this.button(actions, "Export PDF", () => { if (this.file) void this.plugin.exportPdf(this.file); });
    for (const [key, label] of [["homebrew", "Homebrew"], ["respec", "reSpec"]] as const) {
      const l = actions.createEl("label", { cls: "swrpg-toggle", text: label });
      const cb = l.createEl("input", { type: "checkbox" });
      l.prepend(cb);
      cb.checked = this.plugin.opts[key];
      cb.onchange = async () => {
        this.plugin.opts[key] = cb.checked;
        await this.plugin.saveSettings();
        this.rules = await this.plugin.rules();
        this.render();
      };
    }
    if (npc) this.button(actions, "Export Star Wars Adversaries JSON", () => { if (this.file) void this.plugin.exportSwa(this.file); });
    else this.button(actions, "Export OggDude XML", () => { if (this.file) void this.plugin.exportOggDude(this.file); });

    const strip = root.createDiv({ cls: "swrpg-strip" });
    const stat = (label: string, value: string | number, cls = "") => {
      const s = strip.createDiv({ cls: `swrpg-stat ${cls}` });
      s.createDiv({ text: String(value), cls: "swrpg-stat-value" });
      s.createDiv({ text: label, cls: "swrpg-stat-label" });
    };
    if (npc) stat("Type", c.npc.type, "is-xp");
    else { stat("XP unspent", xp.available, xp.available < 0 ? "is-bad" : "is-xp"); stat("XP earned", xp.total); }
    for (const k of CHARS) stat(CHAR_ABBR[k], r.char(c, k));
    stat(npc && c.npc.type === "Minion" ? "Wounds each" : "Wounds", d.wounds);
    if (!npc || c.npc.type === "Nemesis") stat("Strain", d.strain);
    stat("Soak", d.soak);
    stat("Def M/R", `${d.defMelee}/${d.defRanged}`);
    stat("Enc", `${d.encumbrance}/${d.encThreshold}`, d.encumbrance > d.encThreshold ? "is-bad" : "");
    if (d.forceRating) stat("Force", d.forceRating);

    if (this.unsaved) root.createDiv({ cls: "swrpg-warnings", text: "Not saved: the sheet has hand edits you chose not to overwrite. Your next change will ask again." });
    const warns = r.warnings(c);
    if (warns.length) {
      const det = root.createEl("details", { cls: "swrpg-warnings" });
      det.createEl("summary", { text: `⚠ ${warns.length} thing${warns.length > 1 ? "s" : ""} to check` });
      const ul = det.createEl("ul");
      for (const w of warns) ul.createEl("li", { text: w });
    }

    const tabs = root.createDiv({ cls: "swrpg-tabs" });
    for (const [id, label] of npc ? NPC_TABS : TABS) {
      const t = tabs.createEl("button", { text: label, cls: id === this.tab ? "is-active" : "" });
      t.onclick = () => { this.tab = id; this.render(); };
    }
    const body = root.createDiv({ cls: "swrpg-body" });
    switch (this.tab) {
      case "basics": this.basics(body, c, r); break;
      case "skills": this.skills(body, c, r); break;
      case "talents": this.talents(body, c, r); break;
      case "force": this.force(body, c, r); break;
      case "gear": this.gear(body, c, r); break;
      case "story": this.story(body, c); break;
      case "xp": this.xpTab(body, c, r); break;
      case "profile": this.npcProfile(body, c, c.npc!, r); break;
      case "npcskills": this.npcSkills(body, c, c.npc!, r); break;
      case "npctalents": this.npcTalents(body, c, c.npc!, r); break;
      case "npcnotes": this.npcNotes(body, c, c.npc!); break;
    }
    root.scrollTop = scroll;
  }

  // ---------- NPCs ----------
  /** A number input where blank means "work it out". */
  private override(parent: HTMLElement, label: string, value: number | null, auto: number, set: (v: number | null) => void) {
    const f = this.field(parent, label);
    const i = f.createEl("input", { type: "number", cls: "swrpg-num" });
    i.value = value == null ? "" : String(value);
    i.placeholder = `${auto} (auto)`;
    i.onchange = () => { set(i.value.trim() === "" ? null : Number(i.value)); this.changed(); };
    f.createSpan({ cls: "swrpg-muted", text: value == null ? " worked out" : ` set (auto would be ${auto})` });
  }

  private npcProfile(el: HTMLElement, c: Character, n: NpcData, r: Rules) {
    const ix = r.ix;
    this.portraitField(el, c);
    const top = el.createDiv({ cls: "swrpg-grid2" });
    const tf = this.field(top, "Adversary type").createEl("select");
    for (const t of ADVERSARY_TYPES) tf.createEl("option", { text: t, value: t });
    tf.value = n.type;
    tf.onchange = () => { n.type = tf.value as NpcData["type"]; this.changed(); };
    if (n.type === "Minion") this.stepper(this.field(top, "Minions in the group"), n.groupSize, (v) => (n.groupSize = v), 1, 20);
    el.createDiv({ cls: "swrpg-muted", text: n.type === "Minion"
      ? "Minions: no strain (strain damage becomes wounds), no individual skill ranks — a group's skill rank is one less than its size, and Critical Injuries defeat a minion outright."
      : n.type === "Rival" ? "Rivals: no strain threshold (strain damage becomes wounds), and they're defeated at their wound threshold or by any Critical Injury the GM chooses."
      : "Nemeses: full characters, with a strain threshold and Critical Injuries like a player character's." });

    const sf = this.field(el, "Species (optional)");
    const row = sf.createDiv({ cls: "swrpg-row" });
    const sp = r.species(c);
    if (sp) this.link(row, sp.name); else row.createSpan({ text: c.species || "None", cls: "swrpg-muted" });
    this.button(row, sp ? "Change" : "Choose species", () => this.pick(
      ix.c.species.filter((s) => this.plugin.opts.homebrew || !s.homebrew),
      (s) => `${s.name} — ${CHARS.map((k) => s.chars[k]).join("/")} · WT ${s.wound} · ST ${s.strain}`,
      (s) => { c.species = s.name; }, "Species…"));
    if (sp) {
      this.button(row, "Use species characteristics", () => { for (const k of CHARS) n.chars[k] = sp.chars[k]; this.changed(); });
      if (sp.abilities) this.button(row, "Add species abilities", () => {
        for (const para of sp.abilities.split(/\n+/).map((x) => x.replace(/^[-*]\s*/, "").trim()).filter(Boolean)) {
          const m = /^\*\*([^*]+?):?\*\*:?\s*(.*)$/.exec(para);
          n.abilities.push(m ? { name: m[1].replace(/:$/, ""), text: m[2] } : { name: para.slice(0, 40), text: para });
        }
        this.changed();
      });
    }
    if (c.speciesNotes) el.createDiv({ cls: "swrpg-warnings", text: c.speciesNotes });

    el.createEl("h3", { text: "Characteristics" });
    const chars = el.createDiv({ cls: "swrpg-chars" });
    for (const k of CHARS) {
      const box = chars.createDiv({ cls: "swrpg-char" });
      this.link(box, CHAR_NAME[k]);
      this.stepper(box, n.chars[k], (v) => (n.chars[k] = v), 1, 7);
    }

    el.createEl("h3", { text: "Stat block" });
    el.createDiv({ cls: "swrpg-muted", text: "Leave a box blank to work it out from characteristics, armour and talents (player-character formulas; minions: Brawn + 3 wounds each). Published adversaries often differ, so type the number to fix it." });
    const auto = r.derived({ ...c, npc: { ...n, soak: null, wounds: null, strain: null, defMelee: null, defRanged: null } });
    const g = el.createDiv({ cls: "swrpg-grid3" });
    this.override(g, "Soak", n.soak, auto.soak, (v) => (n.soak = v));
    this.override(g, n.type === "Minion" ? "Wounds (each)" : "Wound threshold", n.wounds, auto.wounds, (v) => (n.wounds = v));
    if (n.type === "Nemesis") this.override(g, "Strain threshold", n.strain, auto.strain, (v) => (n.strain = v));
    this.override(g, "Melee defence", n.defMelee, auto.defMelee, (v) => (n.defMelee = v));
    this.override(g, "Ranged defence", n.defRanged, auto.defRanged, (v) => (n.defRanged = v));
    this.num(this.field(g, "Force rating"), c.forceRatingBase, (v) => (c.forceRatingBase = v));
    if (n.template) el.createDiv({ cls: "swrpg-muted", text: `Copied from ${n.template}.` });
  }

  private npcSkills(el: HTMLElement, c: Character, n: NpcData, r: Rules) {
    const minion = n.type === "Minion";
    el.createDiv({ cls: "swrpg-muted", text: minion
      ? `Tick the group's skills. A group of ${n.groupSize} rolls them at rank ${Math.min(5, n.groupSize - 1)}.`
      : "Set ranks directly — adversaries don't pay XP." });
    const t = el.createEl("table", { cls: "swrpg-skills" });
    const cg = t.createEl("colgroup");
    for (const w of ["auto", "4em", "9em", "8em"]) cg.createEl("col").style.width = w;
    for (const type of ["General", "Combat", "Knowledge"] as const) {
      const gr = t.createEl("tr", { cls: "swrpg-skill-group" });
      gr.createEl("th", { text: `${type} skills`, attr: { colspan: "4" } });
      for (const s of r.ix.c.skills.filter((x) => x.type === type)) {
        const tr = t.createEl("tr");
        const has = s.name in n.skills;
        const nm = tr.createEl("td");
        this.link(nm, s.name, s.display);
        tr.createEl("td", { text: CHAR_ABBR[s.char] }).addClass("swrpg-muted");
        const rk = tr.createEl("td");
        if (minion) {
          const cb = rk.createEl("input", { type: "checkbox" });
          cb.checked = has;
          cb.onchange = () => { if (cb.checked) n.skills[s.name] = 0; else delete n.skills[s.name]; this.changed(); };
        } else this.stepper(rk, n.skills[s.name] ?? 0, (v) => { if (v > 0) n.skills[s.name] = v; else delete n.skills[s.name]; }, 0, 5);
        const p = r.skillPool(c, s);
        tr.createEl("td", { text: has || !minion ? dice(p.proficiency, p.ability) : "" });
      }
    }
  }

  private npcTalents(el: HTMLElement, c: Character, n: NpcData, r: Rules) {
    const ix = r.ix;
    const top = el.createDiv({ cls: "swrpg-row" });
    top.createEl("strong", { text: "Talents" });
    this.button(top, "Add talent…", () => this.pick(ix.c.talents.filter((t) => this.plugin.opts.homebrew || !t.homebrew), (t) => `${t.display}${t.ranked ? " (ranked)" : ""}${t.activation ? ` — ${t.activation}` : ""}`,
      (t) => { const cur = n.talents.find((x) => x.name === t.name); if (cur) cur.ranks++; else n.talents.push({ name: t.name, ranks: 1 }); }, "Talent…"));
    this.button(top, "Custom talent", () => { n.talents.push({ name: "New talent", ranks: 1, text: "" }); this.changed(); });
    if (!n.talents.some((t) => t.name === "Adversary talent") && n.type !== "Minion")
      this.button(top, "Add Adversary", () => { n.talents.push({ name: "Adversary talent", ranks: 1 }); this.changed(); });
    for (const t of n.talents) {
      const tal = ix.talent.get(t.name);
      const card = el.createDiv({ cls: "swrpg-card" });
      const row = card.createDiv({ cls: "swrpg-row" });
      if (tal) this.link(row, tal.name, tal.display);
      else this.text(row, t.name, (v) => (t.name = v), "Talent name");
      this.stepper(row, t.ranks, (v) => (t.ranks = v), 1, 10);
      this.button(row, "✕", () => { n.talents.splice(n.talents.indexOf(t), 1); this.changed(); });
      this.text(card, t.text ?? "", (v) => (t.text = v || undefined), tal ? "Stat-block wording (blank = first sentence of the talent's rules)" : "What it does").addClass("swrpg-grow");
    }
    const ab = el.createDiv({ cls: "swrpg-row" });
    ab.createEl("strong", { text: "Abilities" });
    this.button(ab, "Add ability", () => { n.abilities.push({ name: "", text: "" }); this.changed(); });
    for (const [label, a] of [["Silhouette 0", { name: "Silhouette 0", text: "" }], ["Droid", { name: "Droid", text: "does not need to breathe, eat, or drink and can survive in vacuum and underwater; immune to poisons and toxins" }]] as const)
      if (!n.abilities.some((x) => x.name === a.name)) this.button(ab, `+ ${label}`, () => { n.abilities.push({ ...a }); this.changed(); });
    for (const a of n.abilities) {
      const card = el.createDiv({ cls: "swrpg-card" });
      const row = card.createDiv({ cls: "swrpg-row" });
      this.text(row, a.name, (v) => (a.name = v), "Ability name");
      this.button(row, "✕", () => { n.abilities.splice(n.abilities.indexOf(a), 1); this.changed(); });
      this.text(card, a.text, (v) => (a.text = v), "What it does", true);
    }
  }

  private npcNotes(el: HTMLElement, c: Character, n: NpcData) {
    this.text(this.field(el, "Tactics & GM notes"), n.tactics, (v) => (n.tactics = v), "How they fight, what they want, when they flee…", true);
    const mot = el.createDiv({ cls: "swrpg-card" });
    const mo = mot.createDiv({ cls: "swrpg-row" });
    mo.createEl("strong", { text: "Motivations" });
    this.button(mo, "Add", () => { c.motivations.push({ kind: "Motivation", name: "", notes: "" }); this.changed(); });
    for (const m of c.motivations) {
      const row = mot.createDiv({ cls: "swrpg-row" });
      this.text(row, m.kind, (v) => (m.kind = v), "Ambition / Cause / Belief…");
      this.text(row, m.name, (v) => (m.name = v), "Specific");
      this.text(row, m.notes, (v) => (m.notes = v), "Notes").addClass("swrpg-grow");
      this.button(row, "✕", () => { c.motivations.splice(c.motivations.indexOf(m), 1); this.changed(); });
    }
    const d = el.createDiv({ cls: "swrpg-grid3" });
    for (const k of ["gender", "age", "height", "build", "hair", "eyes"] as const)
      this.text(this.field(d, k[0].toUpperCase() + k.slice(1)), c.description[k], (v) => (c.description[k] = v));
    this.text(this.field(el, "Appearance"), c.description.features, (v) => (c.description.features = v), "", true);
    this.text(this.field(el, "Background"), c.description.background, (v) => (c.description.background = v), "", true);
  }

  /** Portrait: a vault image, an uploaded file (saved as an attachment) or a URL. */
  private portraitField(el: HTMLElement, c: Character) {
    const f = this.field(el, "Portrait");
    const row = f.createDiv({ cls: "swrpg-portrait-row" });
    const p = c.portrait?.trim();
    if (p) {
      const src = /^https?:\/\//i.test(p) ? p : (() => { const file = this.app.vault.getFileByPath(p); return file ? this.app.vault.getResourcePath(file) : ""; })();
      if (src) row.createEl("img", { cls: "swrpg-portrait", attr: { src, alt: c.name } });
      else row.createSpan({ cls: "swrpg-warnings", text: `Image not found: ${p}` });
    }
    const btns = row.createDiv({ cls: "swrpg-row" });
    const IMG = /\.(png|jpe?g|webp|gif|avif|svg)$/i;
    this.button(btns, "Choose from vault…", () => this.pick(this.app.vault.getFiles().filter((x) => IMG.test(x.path)), (x) => x.path, (x) => { c.portrait = x.path; }, "Image…"));
    this.button(btns, "Pick from file system…", () => {
      const input = createEl("input", { attr: { type: "file", accept: "image/*" } });
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file || !this.file) return;
        const path = await this.app.fileManager.getAvailablePathForAttachment(`${c.name} portrait.${file.name.split(".").pop() ?? "png"}`, this.file.path);
        const saved = await this.app.vault.createBinary(path, await file.arrayBuffer());
        c.portrait = saved.path;
        this.changed();
      };
      input.click();
    });
    this.text(btns, /^https?:/i.test(p ?? "") ? p! : "", (v) => { if (v.trim()) c.portrait = v.trim(); }, "…or paste an image URL");
    if (p) this.button(btns, "Remove", () => { c.portrait = undefined; this.changed(); });
    f.createDiv({ cls: "swrpg-muted", text: "Shown at the top of the sheet and kept on every save. Also the note's `portrait` property, so you can set it there or use it in a Bases card view." });
  }

  private basics(el: HTMLElement, c: Character, r: Rules) {
    const ix = r.ix;
    this.portraitField(el, c);
    const grid = el.createDiv({ cls: "swrpg-grid2" });
    this.text(this.field(grid, "Player"), c.player, (v) => (c.player = v));
    const g = this.field(grid, "Setting").createEl("select");
    for (const k of ["EotE", "AoR", "FaD", "Mixed"]) g.createEl("option", { text: k, value: k });
    g.value = c.game;
    g.onchange = () => { c.game = g.value as Character["game"]; this.changed(); };

    // Species
    const sf = this.field(el, "Species");
    const sp = r.species(c);
    const row = sf.createDiv({ cls: "swrpg-row" });
    if (sp) this.link(row, sp.name);
    else row.createSpan({ text: c.species || "None", cls: "swrpg-muted" });
    this.button(row, sp ? "Change" : "Choose species", () => this.pick(
      ix.c.species.filter((s) => this.plugin.opts.homebrew || !s.homebrew),
      (s) => `${s.name} — ${CHARS.map((k) => s.chars[k]).join("/")} · WT ${s.wound} · ST ${s.strain} · ${s.xp} XP`,
      (s) => {
        c.species = s.name; c.xpStart = null;
        c.speciesFreeRanks = s.freeRanks.length;
        c.freeCareerRanks = s.careerFreeRanks ?? 4;
        c.freeSpecRanks = s.specFreeRanks ?? 2;
      },
      "Species…"));
    if (sp) {
      sf.createDiv({ cls: "swrpg-muted", text: `${CHARS.map((k) => `${CHAR_ABBR[k]} ${sp.chars[k]}`).join(" · ")} · Wounds ${sp.wound}+Br · Strain ${sp.strain}+Will · ${sp.xp} XP` });
      if (sp.abilities) this.md(sf, sp.abilities);
      const notes = [
        ...sp.freeRanks.map((x) => `Free species rank: ${x.split("|").map((k) => (k.trim().startsWith("any") ? k.trim() : `[[${k.trim()}]]`)).join(" or ")} — set it as a Free rank on the skills tab`),
        ...sp.freeTalents.map((x) => `Free talent: ${x.split("|").map((k) => `[[${k.trim()}]]`).join(" or ")}${x.includes("|") ? " (choose one; note it below)" : " (counted automatically)"}`),
        ...(sp.careerFreeRanks != null ? [`Free career-skill ranks: ${sp.careerFreeRanks}`] : []),
        ...(sp.specFreeRanks != null ? [`Free specialisation-skill ranks: ${sp.specFreeRanks}`] : []),
        ...sp.rules,
      ];
      if (notes.length) this.md(sf, notes.map((x) => `- **Builder:** ${x}`).join("\n"));
    }

    // Droids: Memory Cores and Motivators homebrew.
    if (/droid/i.test(c.species)) {
      const mf = el.createDiv({ cls: "swrpg-card" });
      const l = mf.createEl("label", { cls: "swrpg-toggle" });
      const cb = l.createEl("input", { type: "checkbox" });
      cb.checked = !!c.mcam;
      l.createSpan({ text: " Include content from Memory Cores and Motivators" });
      cb.onchange = () => { c.mcam = cb.checked || undefined; this.changed(); };
      mf.createDiv({ cls: "swrpg-muted", text: "A community droid supplement by Matope: locomotion, hardware and programming options bought with starting XP, added under Upgrades (Force & other XP tab). It's homebrew — get your GM's approval before relying on it." });
    }

    // Career + starting spec
    const cf = this.field(el, "Career");
    const cs = cf.createEl("select");
    cs.createEl("option", { text: "— choose —", value: "" });
    for (const k of ix.c.careers) cs.createEl("option", { text: `${k.name}${k.books.length ? `  (${k.books.slice(0, 2).join(", ")})` : ""}`, value: k.name });
    cs.value = c.career;
    cs.onchange = () => { c.career = cs.value; this.changed(); };
    const career = r.career(c);
    if (career) {
      const skillLine = cf.createDiv({ cls: "swrpg-muted" });
      skillLine.createSpan({ text: "Career skills: " });
      career.skills.forEach((s, i) => { if (i) skillLine.createSpan({ text: ", " }); this.link(skillLine, s, ix.findSkill(s)?.display ?? s); });
    }

    const ssf = this.field(el, "Starting specialisation");
    const start = c.specs[0];
    const ss = ssf.createEl("select");
    ss.createEl("option", { text: "— choose —", value: "" });
    const options = ix.c.specs.filter((s) => (career ? s.careers.includes(career.name) : true));
    for (const s of options) ss.createEl("option", { text: `${s.name}${s.homebrew ? " (homebrew)" : ""}`, value: s.name });
    if (start && !options.some((s) => s.name === start.name)) ss.createEl("option", { text: `${start.name} (not in this career)`, value: start.name });
    ss.value = start?.name ?? "";
    ss.onchange = () => {
      if (!ss.value) return;
      const apply = () => { c.specs[0] = { name: ss.value, cost: 0, talents: [] }; this.changed(); };
      if (start && start.talents.length) void this.confirm(`Replace ${start.name}? Its ${start.talents.length} bought talents will be removed.`).then((ok) => { if (ok) apply(); else ss.value = start.name; });
      else apply();
    };

    const rules = el.createDiv({ cls: "swrpg-grid3" });
    const xpf = this.field(rules, `Starting XP (species: ${sp?.xp ?? "—"})`);
    this.num(xpf, c.xpStart ?? sp?.xp ?? 0, (v) => (c.xpStart = v === sp?.xp ? null : v));
    this.num(this.field(rules, "Free career-skill ranks"), c.freeCareerRanks, (v) => (c.freeCareerRanks = v));
    this.num(this.field(rules, "Free spec-skill ranks"), c.freeSpecRanks, (v) => (c.freeSpecRanks = v));
    this.num(this.field(rules, "Species free ranks"), c.speciesFreeRanks, (v) => (c.speciesFreeRanks = v));
    this.num(this.field(rules, "Base Force rating"), c.forceRatingBase, (v) => (c.forceRatingBase = v));
    const done = this.field(rules, "Creation finished").createEl("input", { type: "checkbox" });
    done.checked = c.creationDone;
    done.onchange = () => { c.creationDone = done.checked; this.changed(); };
    el.createDiv({
      cls: "swrpg-muted",
      text: "Core rules: one free rank in 4 career skills and 2 of the starting specialisation's skills (rank 2 max at creation); " +
        "Force and Destiny careers start with Force rating 1. Droids and some species change these numbers — the species notes above say how. " +
        "Tick “Creation finished” once play starts: characteristics lock and skills can go to 5.",
    });

    const bon = el.createDiv({ cls: "swrpg-grid3" });
    for (const [k, label] of [["wounds", "Extra wounds"], ["strain", "Extra strain"], ["soak", "Extra soak"], ["defMelee", "Extra melee def"], ["defRanged", "Extra ranged def"]] as const)
      this.num(this.field(bon, label), c.bonuses[k], (v) => (c.bonuses[k] = v));
  }

  private skills(el: HTMLElement, c: Character, r: Rules) {
    el.createEl("h3", { text: "Characteristics" });
    const cg = el.createDiv({ cls: "swrpg-chars" });
    for (const k of CHARS) {
      const box = cg.createDiv({ cls: "swrpg-char" });
      box.createDiv({ text: String(r.char(c, k)), cls: "swrpg-char-value" });
      box.createDiv({ text: CHAR_NAME[k], cls: "swrpg-char-label" });
      const base = r.baseChar(c, k), buys = c.charBuys[k] ?? 0;
      const s = this.stepper(box, buys, (v) => (c.charBuys[k] = v), 0, c.creationDone ? buys : CREATION_CHAR_CAP - base);
      s.title = "Ranks bought with XP at creation";
      const nextCost = charStepCost(base + buys + 1);
      box.createDiv({ cls: "swrpg-muted", text: c.creationDone ? "locked" : base + buys < CREATION_CHAR_CAP ? `next: ${nextCost} XP` : "max" });
      const ded = r.dedication(c, k);
      if (ded) box.createDiv({ cls: "swrpg-muted", text: `+${ded} Dedication` });
      const bonus = box.createDiv({ cls: "swrpg-muted" });
      bonus.createSpan({ text: "other +" });
      this.num(bonus, c.charBonus[k] ?? 0, (v) => (c.charBonus[k] = v), "swrpg-num tiny");
    }

    const career = r.careerSkills(c);
    const cap = c.creationDone ? SKILL_CAP : CREATION_SKILL_CAP;
    let freeUsed = 0;
    for (const e of Object.values(c.skills)) freeUsed += e.free ?? 0;
    const budget = c.freeCareerRanks + c.freeSpecRanks + c.speciesFreeRanks;
    el.createEl("h3", { text: `Skills` });
    el.createDiv({ cls: "swrpg-muted", text: `Free ranks used ${freeUsed} of ${budget}. Rank cap ${cap}${c.creationDone ? "" : " during creation"}. Career skills cost 5 × new rank; others +5.` });
    // One table with fixed columns, so the three groups line up.
    const t = el.createEl("table", { cls: "swrpg-skills" });
    const cols = t.createEl("colgroup");
    ["34%", "9%", "14%", "14%", "7%", "7%", "15%"].forEach((w, i) => { const col = cols.createEl("col", { cls: `swrpg-col-${i + 1}` }); col.style.width = w; });
    const h = t.createEl("thead").createEl("tr");
    for (const x of ["Skill", "Career", "Free", "Bought", "Rank", "Next", "Dice"]) h.createEl("th", { text: x });
    const body = t.createEl("tbody");
    for (const type of ["General", "Combat", "Knowledge"] as const) {
      body.createEl("tr", { cls: "swrpg-group" }).createEl("td", { text: type, attr: { colspan: "7" } });
      for (const s of r.ix.c.skills.filter((x) => x.type === type)) this.skillRow(body, c, r, s, career.has(s.name), cap);
    }
  }

  private skillRow(t: HTMLElement, c: Character, r: Rules, s: Skill, isCareer: boolean, capAll: number) {
    const cap = Math.max(capAll, r.skillCap(c, s.name));
    const e = c.skills[s.name] ?? {};
    const edit = (f: (x: typeof e) => void) => { c.skills[s.name] = e; f(e); };
    const rank = r.skillRank(c, s.name);
    const tr = t.createEl("tr", { cls: rank ? "is-trained" : "" });
    const n = tr.createEl("td");
    this.link(n, s.name, s.display);
    n.createSpan({ text: ` (${CHAR_ABBR[s.char]})`, cls: "swrpg-muted" });
    const cc = tr.createEl("td", { cls: "swrpg-center" });
    const box = cc.createEl("input", { type: "checkbox" });
    box.checked = isCareer;
    const extra = c.extraCareerSkills.includes(s.name);
    box.disabled = isCareer && !extra;
    box.title = box.disabled ? "Career skill from the career or a specialisation" : "Mark as an extra career skill (species, talent, etc.)";
    box.onchange = () => {
      c.extraCareerSkills = box.checked ? [...c.extraCareerSkills, s.name] : c.extraCareerSkills.filter((x) => x !== s.name);
      this.changed();
    };
    this.stepper(tr.createEl("td"), e.free ?? 0, (v) => edit((x) => (x.free = v)), 0, 2);
    const granted = r.grantedRanks(c, s.name);
    this.stepper(tr.createEl("td"), e.bought ?? 0, (v) => edit((x) => (x.bought = v)), 0, Math.max(0, cap - (e.free ?? 0) - granted));
    const rk = tr.createEl("td", { text: String(rank || "–"), cls: "swrpg-center" });
    if (granted) { rk.createSpan({ cls: "swrpg-muted", text: ` (+${granted} upgrade)` }); rk.title = "Includes ranks granted by upgrades (Force & other XP tab)."; }
    tr.createEl("td", { text: rank < cap ? `${skillStepCost(rank + 1, isCareer)}` : "max", cls: "swrpg-muted swrpg-center" });
    const p = r.skillPool(c, s);
    tr.createEl("td", { text: dice(p.proficiency, p.ability) });
  }

  private talents(el: HTMLElement, c: Character, r: Rules) {
    const add = el.createDiv({ cls: "swrpg-row" });
    this.button(add, "Add specialisation…", () => {
      const owned = new Set(c.specs.map((s) => s.name));
      const list = r.ix.c.specs.filter((s) => !owned.has(s.name));
      this.pick(list, (s) => {
        const cost = c.specs.length ? r.nextSpecCost(c, s) : 0;
        return `${s.name} — ${s.universal ? "universal" : s.careers.join(", ") || "no career"} — ${cost} XP${r.isInCareer(c, s) ? "" : " (out of career)"}`;
      }, (s) => { c.specs.push({ name: s.name, cost: c.specs.length ? r.nextSpecCost(c, s) : 0, talents: [] }); }, "Specialisation…");
    }, "mod-cta");
    add.createSpan({ cls: "swrpg-muted", text: "Click a talent to buy or refund it. Ctrl/Cmd-hover a name to preview its note." });

    c.specs.forEach((e, si) => {
      const sp = r.ix.spec.get(e.name);
      const sec = el.createDiv({ cls: "swrpg-spec" });
      const h = sec.createDiv({ cls: "swrpg-spec-head" });
      const title = h.createEl("h3");
      if (sp && !sp.fromDataset) this.link(title, e.name); else title.setText(e.name);
      h.createSpan({ cls: "swrpg-muted", text: `${si === 0 ? "starting" : `${e.cost} XP`}${sp?.fromDataset ? ` · from ${sp.fromDataset}` : ""}` });
      if (sp) {
        const bonus = h.createSpan({ cls: "swrpg-muted" });
        bonus.createSpan({ text: " · bonus career skills: " });
        sp.bonusSkills.forEach((s, i) => { if (i) bonus.createSpan({ text: ", " }); this.link(bonus, s, r.ix.findSkill(s)?.display ?? s); });
        if (!sp.links) h.createSpan({ cls: "swrpg-badge", text: "tree links unknown" }).title = "This note has no tree_links_* properties, so every neighbouring box is assumed joined.";
      }
      if (si > 0) {
        const costIn = h.createSpan({ cls: "swrpg-muted", text: " cost " });
        this.num(costIn, e.cost, (v) => (e.cost = v), "swrpg-num tiny");
      }
      this.button(h, "Remove", () => {
        const go = () => { c.specs.splice(c.specs.indexOf(e), 1); this.changed(); };
        if (e.talents.length) void this.confirm(`Remove ${e.name} and its ${e.talents.length} talents?`).then((ok) => ok && go()); else go();
      }, "mod-warning");
      if (!sp) { sec.createDiv({ text: "Not found in the vault." }); return; }
      this.tree(sec, c, r, e, sp);
    });

    // Talents from outside the trees.
    const extra = el.createDiv({ cls: "swrpg-spec" });
    const eh = extra.createDiv({ cls: "swrpg-spec-head" });
    eh.createEl("h3", { text: "Talents from outside the trees" });
    this.button(eh, "Add talent…", () => this.pick(r.ix.c.talents.filter((t) => this.plugin.opts.homebrew || !t.homebrew), (t) => `${t.display}${t.ranked ? " (ranked)" : ""}`,
      (t) => { (c.extraTalents ??= []).push({ name: t.name, ranks: 1, cost: 0, source: "" }); }, "Talent…"));
    extra.createDiv({ cls: "swrpg-muted", text: "Droid hardware, cybernetics, a GM award… They count towards ranks and stats like tree talents. Set the XP they cost (0 if free)." });
    for (const t of c.extraTalents ?? []) {
      const row = extra.createDiv({ cls: "swrpg-row" });
      const tal = r.ix.talent.get(t.name);
      if (tal && !tal.fromDataset) this.link(row, tal.name, tal.display); else this.text(row, t.name, (v) => (t.name = v), "Talent");
      row.createSpan({ cls: "swrpg-muted", text: "ranks" });
      this.stepper(row, t.ranks, (v) => (t.ranks = v), 1, 10);
      row.createSpan({ cls: "swrpg-muted", text: "XP" });
      this.num(row, t.cost, (v) => (t.cost = v), "swrpg-num tiny");
      this.text(row, t.source, (v) => (t.source = v), "From… (memory core, cybernetic arm…)").addClass("swrpg-grow");
      this.button(row, "✕", () => { c.extraTalents!.splice(c.extraTalents!.indexOf(t), 1); this.changed(); });
    }
  }

  private tree(sec: HTMLElement, c: Character, r: Rules, e: Character["specs"][number], sp: Spec) {
    const grid = sec.createDiv({ cls: "swrpg-tree" });
    const strict = this.plugin.opts.strictTrees;
    const ranks = r.talentRanks(c);
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 4; col++) {
        const i = row * 4 + col;
        const cell = sp.tree[i];
        const t = r.ix.talent.get(cell.talent);
        const owned = e.talents.includes(i);
        const reachable = r.reachable(sp, e.talents, i);
        const box = grid.createDiv({ cls: `swrpg-talent ${owned ? "is-owned" : reachable ? "is-open" : "is-locked"}` });
        box.style.gridRow = String(row * 2 + 1); box.style.gridColumn = String(col * 2 + 1);
        const top = box.createDiv({ cls: "swrpg-talent-top" });
        top.createSpan({ text: `${talentCost(i)}`, cls: "swrpg-talent-cost" });
        if (t?.activation) top.createSpan({ text: t.activation.replace(/^Active \((.*)\)$/, "$1"), cls: "swrpg-talent-act" });
        if (t?.force) top.createSpan({ text: "Force", cls: "swrpg-talent-act" });
        const nm = box.createDiv({ cls: "swrpg-talent-name" });
        if (t && !t.fromDataset) this.link(nm, cell.talent, cell.label); else nm.setText(cell.label);
        if (owned && t?.ranked) box.createDiv({ cls: "swrpg-muted", text: `rank ${ranks.get(cell.talent)?.ranks ?? 1} total` });
        if (t?.description) box.title = t.description.replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (_m, a: string, b: string) => b || a).slice(0, 600);
        if (owned && cell.talent === "Dedication talent") {
          const s = box.createEl("select");
          s.createEl("option", { text: "choose…", value: "" });
          for (const k of CHARS) s.createEl("option", { text: CHAR_NAME[k], value: k });
          s.value = e.choices?.[i] ?? "";
          s.onclick = (ev) => ev.stopPropagation();
          s.onchange = () => { (e.choices ??= {})[i] = s.value; this.changed(); };
        }
        box.onclick = (ev) => {
          if ((ev.target as HTMLElement).closest("a, select")) return;
          if (owned) {
            e.talents = e.talents.filter((x) => x !== i);
            if (e.choices) delete e.choices[i];
          } else {
            if (strict && !reachable) { new Notice("Not joined to a talent you own. (Turn off “Enforce talent tree paths” in settings to override.)"); return; }
            e.talents.push(i);
          }
          this.changed();
        };
        // Connectors to the right and below.
        if (col < 3) this.connector(grid, row * 2 + 1, col * 2 + 2, "h", sp.links ? sp.links.right[row][col] : null, owned && e.talents.includes(i + 1));
        if (row < 4) this.connector(grid, row * 2 + 2, col * 2 + 1, "v", sp.links ? sp.links.down[row][col] : null, owned && e.talents.includes(i + 4));
      }
    }
  }
  private connector(grid: HTMLElement, row: number, col: number, dir: "h" | "v", joined: boolean | null, lit: boolean) {
    const k = grid.createDiv({ cls: `swrpg-link swrpg-link-${dir} ${joined === null ? "is-unknown" : joined ? "is-joined" : "is-gap"} ${lit && joined !== false ? "is-lit" : ""}` });
    k.style.gridRow = String(row); k.style.gridColumn = String(col);
  }

  private force(el: HTMLElement, c: Character, r: Rules) {
    const ix = r.ix;
    const fr = r.derived(c).forceRating;
    const add = el.createDiv({ cls: "swrpg-row" });
    const owned = new Set(c.powers.map((p) => `${p.kind}:${p.name}`));
    const addPower = (kind: "force" | "signature", name: string, tree: boolean) => {
      if (tree) c.powers.push({ kind, name, nodes: [] });
      else c.purchases.push({ kind, name, detail: kind === "force" ? "Basic power" : "Base ability", cost: kind === "force" ? 10 : 30 });
    };
    this.button(add, "Force power…", () => this.pick(ix.c.forcePowers.filter((p) => !owned.has(`force:${p.name}`)),
      (p) => `${p.name}${p.tree ? "" : " (no tree data — priced by hand)"}${p.fromDataset ? ` · ${p.fromDataset}` : ""}`,
      (p) => addPower("force", p.name, !!p.tree), "Force power…"), "mod-cta");
    this.button(add, "Signature ability…", () => this.pick(ix.c.signatures.filter((p) => !owned.has(`signature:${p.name}`)),
      (p) => `${p.name}${p.careers.length ? ` — ${p.careers.join(", ")}` : ""}${p.tree ? "" : " (no tree data)"}${p.fromDataset ? ` · ${p.fromDataset}` : ""}`,
      (p) => addPower("signature", p.name, !!p.tree), "Signature ability…"));
    this.button(add, "Other XP spend", () => { c.purchases.push({ kind: "other", name: "", detail: "", cost: 0 }); this.changed(); });
    add.createSpan({ cls: "swrpg-muted", text: `Force rating ${fr}. Click a box to buy or refund it.` });

    for (const p of c.powers) {
      const t = r.powerTree(p.kind, p.name);
      const sec = el.createDiv({ cls: "swrpg-spec" });
      const h = sec.createDiv({ cls: "swrpg-spec-head" });
      const title = h.createEl("h3");
      const entry = p.kind === "force" ? ix.forcePower.get(p.name) : ix.signature.get(p.name);
      if (entry && !entry.fromDataset) this.link(title, p.name); else title.setText(p.name);
      h.createSpan({ cls: "swrpg-muted", text: `${p.kind === "force" ? "Force power" : "Signature ability"} · ${treeCost(t, p.nodes)} XP${t?.minForceRating ? ` · needs Force rating ${t.minForceRating}` : ""}` });
      this.button(h, "Remove", () => {
        const go = () => { c.powers.splice(c.powers.indexOf(p), 1); this.changed(); };
        if (p.nodes.length) void this.confirm(`Remove ${p.name} and its ${p.nodes.length} bought boxes?`).then((ok) => ok && go()); else go();
      }, "mod-warning");
      if (!t) { sec.createDiv({ text: "No tree data (was its dataset removed?)." }); continue; }
      this.abilityTree(sec, p, t);
    }

    const manual = c.purchases;
    if (manual.length) {
      el.createEl("h3", { text: "Priced by hand" });
      el.createDiv({ cls: "swrpg-muted", text: "Force powers and signature abilities without tree data, and any other XP spend." });
      for (const p of manual) {
        const row = el.createDiv({ cls: "swrpg-row swrpg-card" });
        row.createSpan({ cls: "swrpg-badge", text: p.kind });
        const known = p.kind === "force" ? ix.forcePower.get(p.name) : p.kind === "signature" ? ix.signature.get(p.name) : undefined;
        if (known && !known.fromDataset) this.link(row.createEl("strong"), p.name);
        else this.text(row, p.name, (v) => (p.name = v), "What was bought");
        const fp = p.kind === "force" ? ix.forcePower.get(p.name) : undefined;
        if (fp?.upgrades.length) {
          const sel = row.createEl("select");
          sel.createEl("option", { text: p.detail || "Upgrade…", value: "" });
          fp.upgrades.forEach((u, i) => sel.createEl("option", { text: u.length > 80 ? u.slice(0, 80) + "…" : u, value: String(i) }));
          sel.onchange = () => { const u = fp.upgrades[Number(sel.value)]; if (u) { p.detail = u; this.changed(); } };
        } else this.text(row, p.detail, (v) => (p.detail = v), "Upgrade / detail").addClass("swrpg-grow");
        this.num(row, p.cost, (v) => (p.cost = v));
        row.createSpan({ text: "XP", cls: "swrpg-muted" });
        if (p.kind !== "other") this.button(row, "+ upgrade", () => { manual.push({ kind: p.kind, name: p.name, detail: "", cost: 5 }); this.changed(); });
        this.button(row, "✕", () => { manual.splice(manual.indexOf(p), 1); this.changed(); });
      }
    }

    // Upgrades: droid hardware/programming, cybernetics… with what they grant.
    const up = el.createDiv({ cls: "swrpg-spec" });
    const uh = up.createDiv({ cls: "swrpg-spec-head" });
    uh.createEl("h3", { text: "Upgrades" });
    if (c.mcam) this.button(uh, "Add from Memory Cores and Motivators…", () => void this.plugin.upgradePresets().then((list) => {
      if (!list.length) { new Notice("No “Memory Cores and Motivators” (or “Droid Hardware”) note found in the vault."); return; }
      this.pick(list, (p) => `${p.upgrade.name} — ${p.upgrade.cost} XP${Object.keys(p.upgrade.chars).length ? ` · ${Object.entries(p.upgrade.chars).map(([k, v]) => `${CHAR_ABBR[k as CharKey]} +${v}`).join(", ")}` : ""}`, (p) => { (c.upgrades ??= []).push(structuredClone(p.upgrade)); }, "Memory Cores and Motivators option…");
    }), "mod-cta");
    this.button(uh, "Add upgrade", () => { (c.upgrades ??= []).push({ name: "", cost: 25, chars: {}, skills: [], talents: [], notes: "" }); this.changed(); });
    up.createDiv({ cls: "swrpg-muted", text: "Droid hardware and programming, cybernetics, anything bought with XP that grants characteristics, skill ranks or talents. Granted ranks cost no XP; bought ranks go on top." });
    if (c.mcam) up.createDiv({ cls: "swrpg-warnings", text: "Memory Cores and Motivators is homebrew — get your GM's approval. Its options are part of species selection: buy them with starting XP, at creation." });
    for (const u of c.upgrades ?? []) {
      const card = up.createDiv({ cls: "swrpg-card" });
      const row = card.createDiv({ cls: "swrpg-row" });
      this.text(row, u.name, (v) => (u.name = v), "Upgrade name (Reinforced, Espionage programming…)").addClass("swrpg-grow");
      row.createSpan({ cls: "swrpg-muted", text: "XP" });
      this.num(row, u.cost, (v) => (u.cost = v), "swrpg-num tiny");
      this.button(row, "✕", () => { c.upgrades!.splice(c.upgrades!.indexOf(u), 1); this.changed(); });
      const chars = card.createDiv({ cls: "swrpg-row" });
      chars.createSpan({ cls: "swrpg-muted", text: "Characteristics:" });
      for (const k of CHARS) {
        const box = chars.createSpan({ cls: "swrpg-upgrade-char" });
        box.createSpan({ text: `${CHAR_ABBR[k]} ` });
        this.stepper(box, u.chars[k] ?? 0, (v) => { if (v) u.chars[k] = v; else delete u.chars[k]; }, -2, 3);
      }
      const sk = card.createDiv({ cls: "swrpg-row" });
      sk.createSpan({ cls: "swrpg-muted", text: "Skill ranks:" });
      u.skills.forEach((name, i) => {
        const chip = sk.createSpan({ cls: "swrpg-chip" });
        this.link(chip, name, r.ix.findSkill(name)?.display ?? name);
        this.button(chip, "✕", () => { u.skills.splice(i, 1); this.changed(); });
      });
      this.button(sk, "+ skill", () => this.pick(r.ix.c.skills, (x) => x.display, (x) => { u.skills.push(x.name); }, "Skill…"));
      const tl = card.createDiv({ cls: "swrpg-row" });
      tl.createSpan({ cls: "swrpg-muted", text: "Talents:" });
      u.talents.forEach((name, i) => {
        const chip = tl.createSpan({ cls: "swrpg-chip" });
        const t = r.ix.talent.get(name);
        if (t && !t.fromDataset) this.link(chip, name, t.display); else chip.createSpan({ text: name });
        this.button(chip, "✕", () => { u.talents.splice(i, 1); this.changed(); });
      });
      this.button(tl, "+ talent", () => this.pick(r.ix.c.talents.filter((x) => this.plugin.opts.homebrew || !x.homebrew), (x) => x.display, (x) => { u.talents.push(x.name); }, "Talent…"));
      this.text(card, u.notes, (v) => (u.notes = v), "What else it does (remove setback from Perception…)");
    }
  }

  private abilityTree(sec: HTMLElement, p: PowerEntry, t: AbilityTree) {
    const grid = sec.createDiv({ cls: "swrpg-tree" });
    const strict = this.plugin.opts.strictTrees;
    const rows = Math.max(...t.nodes.map((n) => n.row)) + 1;
    for (const n of t.nodes) {
      const id = nodeId(n);
      const owned = p.nodes.includes(id);
      const ok = buyable(t, p.nodes, n);
      const box = grid.createDiv({ cls: `swrpg-talent swrpg-power ${owned ? "is-owned" : ok ? "is-open" : "is-locked"}` });
      box.style.gridRow = String(n.row * 2 + 1);
      box.style.gridColumn = `${n.col * 2 + 1} / span ${n.span * 2 - 1}`;
      const top = box.createDiv({ cls: "swrpg-talent-top" });
      top.createSpan({ text: `${n.cost}`, cls: "swrpg-talent-cost" });
      box.createDiv({ cls: "swrpg-talent-name", text: n.name });
      if (n.description) {
        const d = box.createDiv({ cls: "swrpg-power-desc" });
        void MarkdownRenderer.render(this.app, this.plugin.linkerNow.text(n.description), d, this.file?.path ?? "", this);
      }
      box.onclick = (ev) => {
        if ((ev.target as HTMLElement).closest("a")) return;
        if (owned) p.nodes = p.nodes.filter((x) => x !== id);
        else {
          if (strict && !ok) { new Notice("Not joined to a box you own."); return; }
          p.nodes.push(id);
        }
        this.changed();
      };
    }
    // Connectors between different boxes.
    for (let r = 0; r < rows; r++) for (let c = 0; c < 4; c++) {
      const here = t.nodes.find((n) => n.row === r && c >= n.col && c < n.col + n.span);
      if (!here) continue;
      if (c < 3 && t.right[r]?.[c]) {
        const next = t.nodes.find((n) => n.row === r && c + 1 >= n.col && c + 1 < n.col + n.span);
        if (next && next !== here) this.connector(grid, r * 2 + 1, c * 2 + 2, "h", true, p.nodes.includes(nodeId(here)) && p.nodes.includes(nodeId(next)));
      }
      if (r < rows - 1) {
        const below = t.nodes.find((n) => n.row === r + 1 && c >= n.col && c < n.col + n.span);
        if (below) this.connector(grid, r * 2 + 2, c * 2 + 1, "v", !!t.down[r]?.[c], p.nodes.includes(nodeId(here)) && p.nodes.includes(nodeId(below)));
      }
    }
  }

  private gear(el: HTMLElement, c: Character, r: Rules) {
    const ix = r.ix;
    const top = el.createDiv({ cls: "swrpg-row" });
    top.createSpan({ text: "Credits" });
    this.num(top, c.credits, (v) => (c.credits = v));
    const pay = this.plugin.opts.deductCredits;
    const hb = this.plugin.opts.homebrew;
    const addItem = (kind: Item["kind"], name: string, price: number | null) => {
      c.inventory.push({ kind, name, qty: 1, equipped: kind !== "gear", attachments: [], notes: "" });
      if (pay && price) c.credits -= price;
    };
    const money = (n: number | null) => (n == null ? "?" : n.toLocaleString("en-GB"));
    this.button(top, "Weapon…", () => this.pick(ix.c.weapons.filter((w) => hb || !w.homebrew), (w) => `${w.name} — ${w.skill}, dmg ${w.addsBrawn ? "+" : ""}${w.damage}, crit ${w.crit ?? "—"}, ${w.range} · ${money(w.price)} cr${w.restricted ? " (R)" : ""}`, (w) => addItem("weapon", w.name, w.price), "Weapon…"));
    this.button(top, "Armour…", () => this.pick(ix.c.armour.filter((w) => hb || !w.homebrew), (a) => `${a.name} — soak ${a.soak}, def ${a.defense} · ${money(a.price)} cr`, (a) => addItem("armour", a.name, a.price), "Armour…"));
    this.button(top, "Gear…", () => this.pick(ix.c.gear.filter((w) => hb || !w.homebrew), (g) => `${g.name} · ${money(g.price)} cr`, (g) => addItem("gear", g.name, g.price), "Gear…"));
    const custom = top.createEl("select");
    custom.createEl("option", { text: "Custom item…", value: "" });
    for (const k of ["weapon", "armour", "gear"]) custom.createEl("option", { text: `Custom ${k}`, value: k });
    custom.onchange = () => {
      const kind = custom.value as Item["kind"];
      if (!kind) return;
      c.inventory.push({ kind, custom: true, name: `New ${kind}`, qty: 1, equipped: kind !== "gear", attachments: [], notes: "",
        stats: kind === "weapon" ? { skill: "Ranged (Light)", damage: 5, crit: 3, range: "Medium", special: "", encumbrance: 1, hardPoints: 0 }
          : kind === "armour" ? { soak: 1, defense: 0, encumbrance: 1, hardPoints: 0 } : { encumbrance: 1 } });
      this.openStats.add(c.inventory.length - 1);
      this.changed();
    };
    el.createDiv({ cls: "swrpg-muted", text: `${pay ? "Adding an item or attachment deducts its price (turn off in settings); removing doesn't refund. " : ""}Untick “carried” for things stowed on the ship — they don't count towards encumbrance.` });

    for (const kind of ["weapon", "armour", "gear"] as const) {
      const list = c.inventory.filter((i) => i.kind === kind);
      if (!list.length) continue;
      el.createEl("h3", { text: kind === "weapon" ? "Weapons" : kind === "armour" ? "Armour" : "Gear" });
      if (kind === "weapon") {
        const used = r.handsInUse(c), have = r.handsAvailable(c);
        const hr = el.createDiv({ cls: "swrpg-row swrpg-muted swrpg-hands" });
        hr.createSpan({ text: `Hands in use: ${used} / ${have} · extra arms (cybernetics etc.):` }).title =
          "Rule of thumb: Ranged (Heavy) and Gunnery weapons take two hands, everything else one; a Pistol Grip makes a long gun one-handed. Species with Additional Limbs have four. Override a weapon's hands in its stats.";
        this.num(hr, c.extraHands ?? 0, (v) => { if (v > 0) c.extraHands = v; else delete c.extraHands; }, "swrpg-num tiny");
        if (used > have) el.createDiv({ cls: "swrpg-inline-warn", text: `⚠ The weapons in hand need ${used} hands; ${c.name || "the character"} has ${have}. Untick “in hand” on one, or set a weapon's Hands in its stats if it can be used one-handed.` });
      }
      const worn = kind === "armour" ? list.filter((i) => i.equipped).length : 0;
      if (worn > 1) el.createDiv({ cls: "swrpg-inline-warn", text: `⚠ ${worn} suits of armour are worn. By the book only one counts at a time; untick “worn” on any you've taken off, or keep them if your table allows layering (soak adds up, defence uses the best).` });
      for (const i of list) this.itemCard(el, c, r, i, pay);
    }
  }

  /** Inventory rows whose stats editor is open (by index). */
  private openStats = new Set<number>();

  private itemCard(el: HTMLElement, c: Character, r: Rules, i: Item, pay: boolean) {
    const ix = r.ix;
    const idx = c.inventory.indexOf(i);
    const st = itemStats(i, ix);
    const card = el.createDiv({ cls: "swrpg-card swrpg-item" });
    const hd = card.createDiv({ cls: "swrpg-row" });
    if (i.custom) this.text(hd, i.name, (v) => (i.name = v)).addClass("swrpg-item-name");
    else this.link(hd.createEl("strong"), i.name);
    if (i.custom) hd.createSpan({ cls: "swrpg-badge", text: "custom" });
    const q = hd.createSpan({ cls: "swrpg-muted", text: "qty " });
    this.num(q, i.qty, (v) => (i.qty = Math.max(1, v)), "swrpg-num tiny");
    const eqL = hd.createEl("label", { cls: "swrpg-toggle", text: i.kind === "armour" ? "worn" : "carried" });
    eqL.title = "Unticked = stowed (on the ship): doesn't count towards encumbrance" + (i.kind === "armour" ? " or soak/defence" : "");
    const eq = eqL.createEl("input", { type: "checkbox" });
    eqL.prepend(eq);
    eq.checked = i.equipped;
    eq.onchange = () => { i.equipped = eq.checked; if (!eq.checked) delete i.inHand; this.changed(); };
    if (i.kind === "weapon") {
      const hl = hd.createEl("label", { cls: "swrpg-toggle", text: "in hand" });
      hl.title = "Held ready: counts against the character's hands";
      const h = hl.createEl("input", { type: "checkbox" });
      hl.prepend(h);
      h.checked = !!i.inHand;
      h.onchange = () => { if (h.checked) { i.inHand = true; i.equipped = true; } else delete i.inHand; this.changed(); };
    }
    const spacer = hd.createDiv({ cls: "swrpg-grow" }); void spacer;
    this.button(hd, this.openStats.has(idx) ? "Hide stats" : i.custom ? "Edit stats" : "Override stats", () => {
      if (this.openStats.has(idx)) this.openStats.delete(idx); else this.openStats.add(idx);
      this.render();
    });
    this.button(hd, "✕", () => { c.inventory.splice(idx, 1); this.openStats.clear(); this.changed(); });

    // Effective stats line
    const line = card.createDiv({ cls: "swrpg-muted" });
    if (i.kind === "weapon") {
      const s = ix.findSkill(st.skill);
      const p = s ? r.skillPool(c, s) : null;
      line.setText(`${s?.display ?? (st.skill || "no skill")} · damage ${st.addsBrawn ? `${r.char(c, "brawn") + st.damage} (Br+${st.damage})` : st.damage} · crit ${st.crit ?? "—"} · ${st.range || "—"}` +
        `${st.qualities.length ? ` · ${st.qualities.join(", ")}` : ""} · enc ${st.encumbrance ?? "—"} · ${st.hands === 1 ? "one hand" : `${st.hands} hands`} ${p ? dice(p.proficiency, p.ability) : ""}`);
    } else if (i.kind === "armour") line.setText(`soak ${st.soak} · defence ${st.defense} · enc ${st.encumbrance ?? "—"}${st.qualities.length ? ` · ${st.qualities.join(", ")}` : ""}`);
    else line.setText(`enc ${st.encumbrance ?? "—"}`);
    for (const n of st.notes) card.createDiv({ cls: "swrpg-muted swrpg-item-note", text: `• ${n}` });

    if (this.openStats.has(idx)) this.statsEditor(card, i);
    this.tweakRow(card, c, r, i);

    // Notes
    const nr = card.createDiv({ cls: "swrpg-row" });
    this.text(nr, i.notes, (v) => (i.notes = v), "Notes").addClass("swrpg-grow");

    // Attachments (weapons and armour have hard points; gear rarely does, but allow it)
    if (i.kind === "gear" && !i.attachments.length && !st.hardPoints) return;
    const used = hardPointsUsed(i, ix);
    const ah = card.createDiv({ cls: "swrpg-row" });
    ah.createSpan({ text: `Attachments — hard points ${used} / ${st.hardPoints ?? "?"}`, cls: used > (st.hardPoints ?? 99) ? "swrpg-bad" : "swrpg-muted" });
    const free = (st.hardPoints ?? 0) - used;
    this.button(ah, "Add attachment…", () => this.pick(
      ix.c.attachments.filter((w) => (this.plugin.opts.homebrew || !w.homebrew) && (w.fits === "" || w.fits === i.kind)),
      (a) => `${a.name} — ${a.hardPoints ?? 0} HP${(a.hardPoints ?? 0) > free ? " (won't fit)" : ""} · ${a.price == null ? "?" : a.price.toLocaleString("en-GB")} cr${a.options.length ? ` · ${a.options.length} mod option${a.options.length > 1 ? "s" : ""}` : ""}`,
      (a) => {
        if ((a.hardPoints ?? 0) > free) { new Notice(`${a.name} needs ${a.hardPoints} hard points; ${i.name} has ${Math.max(0, free)} free. (Raise the item's hard points with “Override stats” if your GM allows it.)`); return; }
        i.attachments.push({ name: a.name, mods: {} }); if (pay && a.price) c.credits -= a.price;
      }, `Attachment… (${Math.max(0, free)} hard point${free === 1 ? "" : "s"} free)`));
    for (const [ai, att] of i.attachments.entries()) {
      const def = ix.attachment.get(att.name);
      const box = card.createDiv({ cls: "swrpg-attachment" });
      const row = box.createDiv({ cls: "swrpg-row" });
      if (def) this.link(row.createEl("strong"), att.name); else row.createEl("strong", { text: att.name });
      if (def?.hardPoints != null) row.createSpan({ cls: "swrpg-muted", text: `${def.hardPoints} HP` });
      row.createDiv({ cls: "swrpg-grow" });
      this.button(row, "✕", () => { i.attachments.splice(ai, 1); this.changed(); });
      if (def?.base) this.md(box, `**Base:** ${def.base}`);
      if (def?.options.length) {
        const mods = box.createDiv({ cls: "swrpg-mods" });
        mods.createDiv({ cls: "swrpg-muted", text: "Modifications (each needs a Mechanics check to install):" });
        for (const o of def.options) {
          const mr = mods.createDiv({ cls: "swrpg-row" });
          this.stepper(mr, att.mods?.[o.text] ?? 0, (v) => { (att.mods ??= {})[o.text] = v; if (!v) delete att.mods[o.text]; }, 0, o.count);
          mr.createSpan({ cls: "swrpg-muted", text: `of ${o.count}` });
          this.md(mr, o.text).addClass("swrpg-grow");
        }
      }
    }
  }

  /** Talent tweaks (Jury Rigged, Tinkerer, …): chips for what's applied, and a picker limited to owned talents with uses left. */
  private tweakRow(card: HTMLElement, c: Character, r: Rules, i: Item) {
    const ranks = r.talentRanks(c);
    const row = card.createDiv({ cls: "swrpg-row swrpg-tweaks" });
    row.createSpan({ cls: "swrpg-muted", text: "Talent tweaks:" });
    (i.tweaks ?? []).forEach((t, ti) => {
      const chip = row.createSpan({ cls: "swrpg-chip" });
      const label = t.source === "Other" ? "Other" : r.ix.talent.get(t.source)?.display ?? t.source.replace(/ talent$/, "");
      chip.createSpan({ text: `${label}: ${TWEAK_LABEL[t.effect]}` });
      this.button(chip, "✕", () => { i.tweaks!.splice(ti, 1); if (!i.tweaks!.length) delete i.tweaks; this.changed(); });
    });
    const sel = row.createEl("select");
    sel.createEl("option", { text: "Apply…", value: "" });
    for (const [talent, rule] of Object.entries(TALENT_TWEAKS)) {
      const have = ranks.get(talent)?.ranks ?? 0;
      if (!have) continue;
      const effects = rule.effects[i.kind];
      if (!effects.length) continue;
      const usedItems = c.inventory.filter((x) => x !== i && x.tweaks?.some((t) => t.source === talent)).length;
      const onThis = (i.tweaks ?? []).filter((t) => t.source === talent).length;
      const left = rule.uses === "ranks" ? have - usedItems - (onThis ? 1 : 0) : Infinity;
      const full = onThis >= rule.perItem || (rule.uses === "ranks" && !onThis && left <= 0);
      const name = r.ix.talent.get(talent)?.display ?? talent;
      const group = sel.createEl("optgroup");
      group.label = `${name} (rank ${have}${rule.uses === "ranks" ? `, ${Math.max(0, have - usedItems - (onThis ? 1 : 0))} item${have - usedItems === 1 ? "" : "s"} left` : ""})`;
      for (const e of effects) {
        const o = group.createEl("option", { text: `${name}: ${TWEAK_LABEL[e]}`, value: `${talent}|${e}` });
        o.disabled = full;
        o.title = rule.note;
      }
    }
    const other = sel.createEl("optgroup");
    other.label = "Other (GM ruling, gear, story)";
    for (const e of OTHER_TWEAKS) other.createEl("option", { text: `Other: ${TWEAK_LABEL[e]}`, value: `Other|${e}` });
    sel.onchange = () => {
      const [source, effect] = sel.value.split("|");
      if (!source) return;
      (i.tweaks ??= []).push({ source, effect: effect as TweakEffect });
      this.changed();
    };
  }

  private statsEditor(card: HTMLElement, i: Item) {
    const s = (i.stats ??= {});
    const box = card.createDiv({ cls: "swrpg-grid3 swrpg-stats" });
    const numField = (label: string, key: "hands" | "damage" | "crit" | "encumbrance" | "soak" | "defense" | "hardPoints" | "price") => {
      const f = this.field(box, label);
      const inp = f.createEl("input", { type: "number", cls: "swrpg-num", value: s[key] == null ? "" : String(s[key]) });
      inp.placeholder = i.custom ? "" : "from vault";
      inp.onchange = () => { if (inp.value === "") delete s[key]; else s[key] = Number(inp.value); this.changed(); };
    };
    const textField = (label: string, key: "skill" | "range" | "special", placeholder: string) => {
      const f = this.field(box, label);
      const inp = f.createEl("input", { type: "text", cls: "swrpg-text", value: s[key] ?? "" });
      inp.placeholder = i.custom ? placeholder : "from vault";
      inp.onchange = () => { if (inp.value === "") delete s[key]; else s[key] = inp.value; this.changed(); };
    };
    if (i.kind === "weapon") {
      textField("Skill", "skill", "Ranged (Light)");
      numField("Damage", "damage");
      const f = this.field(box, "Adds Brawn");
      const cb = f.createEl("input", { type: "checkbox" });
      cb.checked = !!s.addsBrawn;
      cb.onchange = () => { s.addsBrawn = cb.checked; this.changed(); };
      numField("Crit", "crit");
      textField("Range", "range", "Medium");
      textField("Qualities (comma-separated)", "special", "Stun setting, Pierce 1");
      numField("Hands", "hands");
    }
    if (i.kind === "armour") { numField("Soak", "soak"); numField("Defence", "defense"); }
    numField("Encumbrance", "encumbrance");
    if (i.kind !== "gear") numField("Hard points", "hardPoints");
    numField("Price", "price");
    if (!i.custom) card.createDiv({ cls: "swrpg-muted", text: "Leave a box empty to use the vault's value." });
  }

  private trackedList(el: HTMLElement, title: string, list: Tracked[], placeholder: string) {
    const box = el.createDiv({ cls: "swrpg-card" });
    const hd = box.createDiv({ cls: "swrpg-row" });
    hd.createEl("strong", { text: title });
    hd.createSpan({ cls: "swrpg-muted", text: `total ${list.reduce((a, b) => a + b.value, 0)}` });
    this.button(hd, "Add", () => { list.push({ type: "", value: 10, notes: "" }); this.changed(); });
    for (const o of list) {
      const row = box.createDiv({ cls: "swrpg-row" });
      this.text(row, o.type, (v) => (o.type = v), placeholder);
      this.num(row, o.value, (v) => (o.value = v));
      this.text(row, o.notes, (v) => (o.notes = v), "Notes").addClass("swrpg-grow");
      this.button(row, "✕", () => { list.splice(list.indexOf(o), 1); this.changed(); });
    }
  }

  private story(el: HTMLElement, c: Character) {
    if (c.game !== "AoR" && c.game !== "FaD" || c.obligations.length) this.trackedList(el, "Obligation", c.obligations, "Type (Debt, Bounty…)");
    if (c.game === "AoR" || c.game === "Mixed" || c.duties.length) this.trackedList(el, "Duty", c.duties, "Type (Combat Victory…)");
    const mor = el.createDiv({ cls: "swrpg-card" });
    const mh = mor.createDiv({ cls: "swrpg-row" });
    mh.createEl("strong", { text: "Morality" });
    const on = mh.createEl("input", { type: "checkbox" });
    on.checked = !!c.morality;
    on.onchange = () => { c.morality = on.checked ? { value: 50, strength: "", weakness: "" } : null; this.changed(); };
    if (c.morality) {
      const m = c.morality;
      const row = mor.createDiv({ cls: "swrpg-row" });
      this.num(row, m.value, (v) => (m.value = v));
      this.text(row, m.strength, (v) => (m.strength = v), "Emotional strength");
      this.text(row, m.weakness, (v) => (m.weakness = v), "Emotional weakness");
    }
    const mot = el.createDiv({ cls: "swrpg-card" });
    const mo = mot.createDiv({ cls: "swrpg-row" });
    mo.createEl("strong", { text: "Motivations" });
    this.button(mo, "Add", () => { c.motivations.push({ kind: "Motivation", name: "", notes: "" }); this.changed(); });
    for (const m of c.motivations) {
      const row = mot.createDiv({ cls: "swrpg-row" });
      this.text(row, m.kind, (v) => (m.kind = v), "Ambition / Cause / Belief…");
      this.text(row, m.name, (v) => (m.name = v), "Specific");
      this.text(row, m.notes, (v) => (m.notes = v), "Notes").addClass("swrpg-grow");
      this.button(row, "✕", () => { c.motivations.splice(c.motivations.indexOf(m), 1); this.changed(); });
    }
    const d = el.createDiv({ cls: "swrpg-grid3" });
    for (const k of ["gender", "age", "height", "build", "hair", "eyes"] as const)
      this.text(this.field(d, k[0].toUpperCase() + k.slice(1)), c.description[k], (v) => (c.description[k] = v));
    this.text(this.field(el, "Distinguishing features"), c.description.features, (v) => (c.description.features = v), "", true);
    this.text(this.field(el, "Background"), c.description.background, (v) => (c.description.background = v), "", true);
    this.text(this.field(el, "Species choices & notes (sub-species, free cybernetics, extra limbs…)"), c.speciesNotes, (v) => (c.speciesNotes = v), "", true);
  }

  private xpTab(el: HTMLElement, c: Character, r: Rules) {
    const xp = r.xpBreakdown(c);
    const t = el.createEl("table", { cls: "swrpg-xp" });
    const row = (a: string, b: number | string) => { const tr = t.createEl("tr"); tr.createEl("td", { text: a }); tr.createEl("td", { text: String(b) }); };
    row("Earned", xp.total); row("Characteristics", xp.characteristics); row("Skills", xp.skills); row("Specialisations", xp.specializations);
    row("Talents", xp.talents); row("Force", xp.force); row("Signature", xp.signature); row("Upgrades", xp.upgrades); row("Other", xp.other); row("Unspent", xp.available);

    const bonus = el.createDiv({ cls: "swrpg-card" });
    const bh = bonus.createDiv({ cls: "swrpg-row" });
    bh.createEl("strong", { text: "Starting bonuses" });
    bh.createSpan({ cls: "swrpg-muted", text: "e.g. +10 XP for extra Obligation, Duty or Morality trade" });
    this.button(bh, "Add", () => { c.xpBonus.push({ label: "", amount: 5 }); this.changed(); });
    for (const b of c.xpBonus) {
      const rw = bonus.createDiv({ cls: "swrpg-row" });
      this.text(rw, b.label, (v) => (b.label = v), "Reason").addClass("swrpg-grow");
      this.num(rw, b.amount, (v) => (b.amount = v));
      this.button(rw, "✕", () => { c.xpBonus.splice(c.xpBonus.indexOf(b), 1); this.changed(); });
    }
    const log = el.createDiv({ cls: "swrpg-card" });
    const lh = log.createDiv({ cls: "swrpg-row" });
    lh.createEl("strong", { text: "Awards" });
    this.button(lh, "Award XP", () => { c.xpLog.push({ date: new Date().toISOString().slice(0, 10), amount: 10, note: "" }); this.changed(); }, "mod-cta");
    for (const a of [...c.xpLog].reverse()) {
      const rw = log.createDiv({ cls: "swrpg-row" });
      this.text(rw, a.date, (v) => (a.date = v), "Date");
      this.num(rw, a.amount, (v) => (a.amount = v));
      this.text(rw, a.note, (v) => (a.note = v), "Session / reason").addClass("swrpg-grow");
      this.button(rw, "✕", () => { c.xpLog.splice(c.xpLog.indexOf(a), 1); this.changed(); });
    }
  }
}
