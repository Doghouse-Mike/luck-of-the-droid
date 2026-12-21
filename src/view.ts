import { FuzzySuggestModal, ItemView, Keymap, MarkdownRenderer, Notice, TFile, ViewStateResult, WorkspaceLeaf, debounce } from "obsidian";
import { CHARS, CHAR_ABBR, CharKey, Skill, Spec } from "./compendium";
import { Character, Item, Purchase, Tracked } from "./model";
import { CREATION_CHAR_CAP, CREATION_SKILL_CAP, Rules, SKILL_CAP, charStepCost, skillStepCost, talentCost } from "./rules";
import { readCharacter } from "./store";
import { dice } from "./sheet";
import type SwrpgPlugin from "./main";

export const VIEW_TYPE = "swrpg-character";
const TABS = [
  ["basics", "Basics"], ["skills", "Characteristics & skills"], ["talents", "Talents"], ["force", "Force & other XP"],
  ["gear", "Gear"], ["story", "Story"], ["xp", "XP"],
] as const;
type Tab = (typeof TABS)[number][0];
const CHAR_NAME: Record<CharKey, string> = { brawn: "Brawn", agility: "Agility", intellect: "Intellect", cunning: "Cunning", willpower: "Willpower", presence: "Presence" };

class Picker<T> extends FuzzySuggestModal<T> {
  constructor(view: CharacterView, private items: T[], private label: (t: T) => string, private chosen: (t: T) => void, placeholder: string) {
    super(view.app);
    this.setPlaceholder(placeholder);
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
  getDisplayText() { return this.c ? `⚔ ${this.c.name}` : "SWRPG character"; }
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
    this.rules = await this.plugin.rules();
    this.render();
  }

  async onClose() { await this.flush(); }

  private async flush() {
    if (this.file && this.c) await this.plugin.saveCharacter(this.file, this.c);
  }

  /** Call after every edit: re-render and queue a save. */
  changed() { this.render(); this.save(); }

  // ---------- small widgets ----------
  private link(parent: HTMLElement, note: string, label = note) {
    if (!this.plugin.linksOn()) return parent.createSpan({ text: label });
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
    void MarkdownRenderer.render(this.app, markdown, el, this.file?.path ?? "", this);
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
    this.button(actions, "Export JSON", () => { if (this.file) void this.plugin.exportFile(this.file); });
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
    this.button(actions, "Export OggDude XML", () => { if (this.file) void this.plugin.exportOggDude(this.file); });

    const strip = root.createDiv({ cls: "swrpg-strip" });
    const stat = (label: string, value: string | number, cls = "") => {
      const s = strip.createDiv({ cls: `swrpg-stat ${cls}` });
      s.createDiv({ text: String(value), cls: "swrpg-stat-value" });
      s.createDiv({ text: label, cls: "swrpg-stat-label" });
    };
    stat("XP unspent", xp.available, xp.available < 0 ? "is-bad" : "is-xp");
    stat("XP earned", xp.total);
    for (const k of CHARS) stat(CHAR_ABBR[k], r.char(c, k));
    stat("Wounds", d.wounds); stat("Strain", d.strain); stat("Soak", d.soak);
    stat("Def M/R", `${d.defMelee}/${d.defRanged}`);
    stat("Enc", `${d.encumbrance}/${d.encThreshold}`, d.encumbrance > d.encThreshold ? "is-bad" : "");
    if (d.forceRating) stat("Force", d.forceRating);

    const warns = r.warnings(c);
    if (warns.length) {
      const det = root.createEl("details", { cls: "swrpg-warnings" });
      det.createEl("summary", { text: `⚠ ${warns.length} thing${warns.length > 1 ? "s" : ""} to check` });
      const ul = det.createEl("ul");
      for (const w of warns) ul.createEl("li", { text: w });
    }

    const tabs = root.createDiv({ cls: "swrpg-tabs" });
    for (const [id, label] of TABS) {
      const t = tabs.createEl("button", { text: label, cls: id === this.tab ? "is-active" : "" });
      t.onclick = () => { this.tab = id; this.render(); };
    }
    const body = root.createDiv({ cls: "swrpg-body" });
    ({ basics: this.basics, skills: this.skills, talents: this.talents, force: this.force, gear: this.gear, story: this.story, xp: this.xpTab } as const)[this.tab].call(this, body, c, r);
    root.scrollTop = scroll;
  }

  private basics(el: HTMLElement, c: Character, r: Rules) {
    const ix = r.ix;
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
      if (start && start.talents.length && !confirm(`Replace ${start.name}? Its ${start.talents.length} bought talents will be removed.`)) { ss.value = start.name; return; }
      c.specs[0] = { name: ss.value, cost: 0, talents: [] };
      this.changed();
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
    for (const type of ["General", "Combat", "Knowledge"] as const) {
      const t = el.createEl("table", { cls: "swrpg-skills" });
      const h = t.createEl("tr");
      for (const x of [`${type}`, "Career", "Free", "Bought", "Rank", "Next", "Dice"]) h.createEl("th", { text: x });
      for (const s of r.ix.c.skills.filter((x) => x.type === type)) this.skillRow(t, c, r, s, career.has(s.name), cap);
    }
  }

  private skillRow(t: HTMLElement, c: Character, r: Rules, s: Skill, isCareer: boolean, cap: number) {
    const e = (c.skills[s.name] ??= {});
    const rank = r.skillRank(c, s.name);
    const tr = t.createEl("tr", { cls: rank ? "is-trained" : "" });
    const n = tr.createEl("td");
    this.link(n, s.name, s.display);
    n.createSpan({ text: ` (${CHAR_ABBR[s.char]})`, cls: "swrpg-muted" });
    const cc = tr.createEl("td");
    const box = cc.createEl("input", { type: "checkbox" });
    box.checked = isCareer;
    const extra = c.extraCareerSkills.includes(s.name);
    box.disabled = isCareer && !extra;
    box.title = box.disabled ? "Career skill from the career or a specialisation" : "Mark as an extra career skill (species, talent, etc.)";
    box.onchange = () => {
      c.extraCareerSkills = box.checked ? [...c.extraCareerSkills, s.name] : c.extraCareerSkills.filter((x) => x !== s.name);
      this.changed();
    };
    this.stepper(tr.createEl("td"), e.free ?? 0, (v) => { e.free = v; }, 0, 2);
    this.stepper(tr.createEl("td"), e.bought ?? 0, (v) => { e.bought = v; }, 0, Math.max(0, cap - (e.free ?? 0)));
    tr.createEl("td", { text: String(rank || "") });
    tr.createEl("td", { text: rank < cap ? `${skillStepCost(rank + 1, isCareer)}` : "—", cls: "swrpg-muted" });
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
      this.link(title, e.name);
      h.createSpan({ cls: "swrpg-muted", text: si === 0 ? "starting" : `${e.cost} XP` });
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
        if (e.talents.length && !confirm(`Remove ${e.name} and its ${e.talents.length} talents?`)) return;
        c.specs.splice(si, 1); this.changed();
      }, "mod-warning");
      if (!sp) { sec.createDiv({ text: "Not found in the vault." }); return; }
      this.tree(sec, c, r, e, sp);
    });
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
        if (t) this.link(nm, cell.talent, cell.label); else nm.setText(cell.label);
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
    const add = el.createDiv({ cls: "swrpg-row" });
    this.button(add, "Force power…", () => this.pick(ix.c.forcePowers.filter((p) => this.plugin.opts.homebrew || !p.homebrew), (p) => p.name,
      (p) => c.purchases.push({ kind: "force", name: p.name, detail: "Basic power", cost: 10 }), "Force power…"));
    this.button(add, "Signature ability…", () => this.pick(ix.c.signatures.filter((p) => this.plugin.opts.homebrew || !p.homebrew), (p) => `${p.name}${p.careers.length ? ` — ${p.careers.join(", ")}` : ""}`,
      (p) => c.purchases.push({ kind: "signature", name: p.name, detail: "Base ability", cost: 30 }), "Signature ability…"));
    this.button(add, "Other XP spend", () => { c.purchases.push({ kind: "other", name: "", detail: "", cost: 0 }); this.changed(); });
    el.createDiv({ cls: "swrpg-muted", text: "Force power trees aren't in the vault's data, so enter each upgrade's cost from the power's tree image (linked)." });

    const groups: [Purchase["kind"], string][] = [["force", "Force powers"], ["signature", "Signature abilities"], ["other", "Other"]];
    for (const [kind, title] of groups) {
      const items = c.purchases.filter((p) => p.kind === kind);
      if (!items.length) continue;
      el.createEl("h3", { text: title });
      const names = [...new Set(items.map((p) => p.name))];
      for (const name of names) {
        const box = el.createDiv({ cls: "swrpg-card" });
        const hd = box.createDiv({ cls: "swrpg-row" });
        if (kind === "force" && ix.forcePower.has(name) || kind === "signature" && ix.signature.has(name)) this.link(hd.createEl("strong"), name);
        else if (kind === "other") { /* named per row */ } else hd.createEl("strong", { text: name });
        const fp = kind === "force" ? ix.forcePower.get(name) : undefined;
        if (fp?.upgrades.length) {
          const s = hd.createEl("select");
          s.createEl("option", { text: "Add upgrade…", value: "" });
          fp.upgrades.forEach((u, i) => s.createEl("option", { text: u.length > 90 ? u.slice(0, 90) + "…" : u, value: String(i) }));
          s.onchange = () => { const u = fp.upgrades[Number(s.value)]; if (u) { c.purchases.push({ kind, name, detail: u, cost: 5 }); this.changed(); } };
        } else if (kind !== "other") {
          this.button(hd, "Add upgrade", () => { c.purchases.push({ kind, name, detail: "", cost: 10 }); this.changed(); });
        }
        for (const p of items.filter((x) => x.name === name)) {
          const row = box.createDiv({ cls: "swrpg-row" });
          if (kind === "other") this.text(row, p.name, (v) => (p.name = v), "What was bought");
          this.text(row, p.detail, (v) => (p.detail = v), "Upgrade / detail").addClass("swrpg-grow");
          this.num(row, p.cost, (v) => (p.cost = v));
          row.createSpan({ text: "XP", cls: "swrpg-muted" });
          this.button(row, "✕", () => { c.purchases.splice(c.purchases.indexOf(p), 1); this.changed(); });
        }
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
    this.button(top, "Custom item", () => { c.inventory.push({ kind: "custom", name: "New item", qty: 1, equipped: false, attachments: [], notes: "" }); this.changed(); });
    if (pay) el.createDiv({ cls: "swrpg-muted", text: "Adding an item deducts its price (turn off in settings). Removing doesn't refund." });

    const t = el.createEl("table", { cls: "swrpg-gear" });
    const h = t.createEl("tr");
    for (const x of ["Item", "Stats", "Qty", "Equipped", "Attachments", "Notes", ""]) h.createEl("th", { text: x });
    for (const i of c.inventory) {
      const tr = t.createEl("tr");
      const n = tr.createEl("td");
      if (i.kind === "custom") this.text(n, i.name, (v) => (i.name = v));
      else this.link(n, i.name);
      const st = tr.createEl("td", { cls: "swrpg-muted" });
      if (i.kind === "weapon") {
        const w = ix.weapon.get(i.name);
        if (w) {
          const s = ix.findSkill(w.skill);
          const p = s ? r.skillPool(c, s) : null;
          st.setText(`${s?.display ?? w.skill} · dmg ${w.addsBrawn ? r.char(c, "brawn") + w.damage : w.damage} · crit ${w.crit ?? "—"} · ${w.range}${w.special.length ? ` · ${w.special.join(", ")}` : ""} ${p ? dice(p.proficiency, p.ability) : ""}`);
        }
      } else if (i.kind === "armour") {
        const a = ix.armour.get(i.name);
        if (a) st.setText(`soak ${a.soak} · def ${a.defense} · enc ${a.encumbrance ?? "—"}`);
      } else if (i.kind === "gear") {
        const g = ix.gear.get(i.name);
        if (g) st.setText(`enc ${g.encumbrance ?? "—"}`);
      }
      this.num(tr.createEl("td"), i.qty, (v) => (i.qty = Math.max(1, v)), "swrpg-num tiny");
      const eq = tr.createEl("td").createEl("input", { type: "checkbox" });
      eq.checked = i.equipped;
      eq.onchange = () => { i.equipped = eq.checked; this.changed(); };
      const at = tr.createEl("td");
      i.attachments.forEach((a, ai) => {
        const chip = at.createSpan({ cls: "swrpg-chip" });
        this.link(chip, a);
        this.button(chip, "✕", () => { i.attachments.splice(ai, 1); this.changed(); });
      });
      if (i.kind !== "gear") this.button(at, "+", () => this.pick(ix.c.attachments.filter((w) => hb || !w.homebrew), (a) => `${a.name} — ${a.hardPoints ?? "?"} HP · ${money(a.price)} cr`, (a) => { i.attachments.push(a.name); if (pay && a.price) c.credits -= a.price; }, "Attachment…"));
      this.text(tr.createEl("td"), i.notes, (v) => (i.notes = v));
      this.button(tr.createEl("td"), "✕", () => { c.inventory.splice(c.inventory.indexOf(i), 1); this.changed(); });
    }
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
    row("Talents", xp.talents); row("Force", xp.force); row("Signature", xp.signature); row("Other", xp.other); row("Unspent", xp.available);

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
