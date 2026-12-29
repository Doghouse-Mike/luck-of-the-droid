# Luck of the Droid

An Obsidian plugin: an OggDude-style character builder for the FFG/Edge Studio Star Wars Roleplaying Game
(Edge of the Empire, Age of Rebellion, Force and Destiny), for player characters and NPCs. It keeps each
character in a Markdown note, with a generated sheet that links every skill, talent and item to its rules.

It works in any vault: the rules come built in, taken from the Star Wars RPG (FFG) wiki, and the sheet's links go
to the wiki online. It's at its best in a vault that holds the wiki itself, such as the
[GM Vault](https://github.com/Doghouse-Mike/SWRPG-GM-Vault): see
[Better with the GM Vault](#better-with-the-gm-vault).

**Try it:** [swrpgchargen-vault](https://github.com/Doghouse-Mike/swrpgchargen-vault) is a ready-made vault
with the plugin enabled, its data, and example characters and NPCs.

**Install:** download `main.js`, `manifest.json` and `styles.css` from the
[latest release](https://github.com/Doghouse-Mike/luck-of-the-droid/releases/latest) into
`<vault>/.obsidian/plugins/luck-of-the-droid/`, then enable *Luck of the Droid* under Community plugins.
(Or install it with the BRAT plugin from `Doghouse-Mike/luck-of-the-droid`.)

## Better with the GM Vault

On its own, the plugin has the rules it needs to build characters: every species, career, specialisation,
talent, Force power, signature ability and item, with talent tree connections and the Force power and signature
ability trees. Its sheets link to the wiki on the web.

Put the rules notes in your vault and it gets a lot more useful:

| | Plugin on its own | With the GM Vault's notes |
|---|---|---|
| Building characters and NPCs | ✓ | ✓ |
| Sheet links go to | the wiki online (your choice of site) | notes in your vault, which work offline |
| Hover a talent or item for its full rules | | ✓ (Obsidian's page preview) |
| Links between rules (a talent's text links the dice, qualities and skills it mentions) | online | ✓ in the vault |
| NPCs from the wiki's 136 adversary stat blocks | | ✓ |
| Bases: browse species, gear, adversaries and planets as tables | | ✓ |
| Lore: canon planets, species and the galaxy map cheatsheets | | ✓ |
| Fix or add rules yourself, by editing a note | | ✓ |

The vaults:

- **[GM Vault](https://github.com/Doghouse-Mike/SWRPG-GM-Vault)**: the wiki's rules, plus canon lore and planet
  cheatsheets from Wookieepedia. About 15,000 notes, 107 MB.
- **[SWRPG wiki vault](https://github.com/Doghouse-Mike/SWRPG-Obsidian-Vault)**: just the wiki. About 3,600 notes.
- **[swrpgchargen-vault](https://github.com/Doghouse-Mike/swrpgchargen-vault)**: the GM Vault with this plugin
  already set up, plus example characters. The quickest way to try it all.

### Adding the rules to a vault you already have

You don't need a separate vault: the rules folders can live inside the one you use.

1. Download the [GM Vault](https://github.com/Doghouse-Mike/SWRPG-GM-Vault) (*Code → Download ZIP*) and unzip it
   somewhere outside your vault.
2. Copy its folders into your vault, either at the top or inside one folder of their own (say `Star Wars/`).
   **Don't copy its `.obsidian` folder**: that would replace your own settings and plugins.

   | Folder | Size | Needed for |
   |---|---|---|
   | `Skills`, `Species`, `Categories`, `Careers & Specializations`, `Talents`, `Force Powers`, `Signature Abilities`, `Equipment` | ~13 MB, 2,800 notes | Building characters from your vault's notes |
   | `Rules & Reference` | 28 notes | The dice and qualities that rules text links to |
   | `Adversaries & Creatures` | 136 notes | NPC templates |
   | `Vehicles` | 630 notes | Reference only |
   | `Lore` | 91 MB, 11,400 notes | Reference only: skip it if you only want the rules |
   | `Bases` | | The tables. If you used a subfolder, edit each `.base` file's `file.inFolder("…")` paths to match |

3. If you put them inside a folder, open *Settings → Luck of the Droid* and set **Rules notes inside folder** to
   that folder's name.
4. Run the command **Rebuild rules data from vault**. A notice says how many specialisations, talents and items it
   found. Set **Link names to** to *Automatic* or *Notes in this vault*, and re-save a sheet to switch its links over.

Good to know:

- The wiki's notes have plain names such as `Droid`, `Mechanics (Int)` or `Stun`. If your vault already has a note
  with the same name, Obsidian links to whichever is closer, so a sheet link may open yours.
- Anything the plugin needs that the GM Vault's notes don't carry, such as talent tree connections and species
  starting rules, comes from its built-in copy. Properties you add to a note win.
- To update the rules later, download the GM Vault again and copy the same folders over the old ones. The
  rules notes are the wiki's text, so don't keep your own edits in them.

Formerly "SWRPG Character Builder" (plugin id `swrpg-chargen`); character notes made with that work unchanged.

![A character sheet made with Luck of the Droid](docs/screenshots/07-ed-sheet.webp)

## Screenshots

### Building a character

| | |
|:-:|:-:|
| [![The builder: portrait, species rules and the Memory Cores and Motivators option for droids.](docs/screenshots/01-ed-builder-basics.webp)](docs/screenshots/01-ed-builder-basics.webp)<br>The builder: portrait, species rules and the Memory Cores and Motivators option for droids. | [![Talent trees with their real connections; hovering a talent previews its wiki note.](docs/screenshots/02-ed-talent-trees-hover-preview.webp)](docs/screenshots/02-ed-talent-trees-hover-preview.webp)<br>Talent trees with their real connections; hovering a talent previews its wiki note. |
| [![Characteristics and skills, with the next rank's cost and the dice pool.](docs/screenshots/03-ed-skills.webp)](docs/screenshots/03-ed-skills.webp)<br>Characteristics and skills, with the next rank's cost and the dice pool. | [![Upgrades: droid hardware and programming granting characteristics, skill ranks and talents.](docs/screenshots/04-ed-upgrades-mcam.webp)](docs/screenshots/04-ed-upgrades-mcam.webp)<br>Upgrades: droid hardware and programming granting characteristics, skill ranks and talents. |
| [![Picking a Memory Cores and Motivators option.](docs/screenshots/05-mcam-picker.webp)](docs/screenshots/05-mcam-picker.webp)<br>Picking a Memory Cores and Motivators option. | [![Gear cards: carried items, custom stats, talent tweaks, attachments and hard points.](docs/screenshots/06-nira-gear.webp)](docs/screenshots/06-nira-gear.webp)<br>Gear cards: carried items, custom stats, talent tweaks, attachments and hard points. |
| [![A Force power tree, box by box.](docs/screenshots/12-buttons-force-tree.webp)](docs/screenshots/12-buttons-force-tree.webp)<br>A Force power tree, box by box. | [![The ribbon menu: new player character, new NPC, NPC from a stat block, import.](docs/screenshots/17-ribbon-menu.webp)](docs/screenshots/17-ribbon-menu.webp)<br>The ribbon menu: new player character, new NPC, NPC from a stat block, import. |

### The sheets it writes

| | |
|:-:|:-:|
| [![A finished character sheet: portrait, summary and an Edit in builder bar.](docs/screenshots/07-ed-sheet.webp)](docs/screenshots/07-ed-sheet.webp)<br>A finished character sheet: portrait, summary and an Edit in builder bar. | [![Weapons with dice pools, armour and gear, every rule linked to its wiki note.](docs/screenshots/08-ed-sheet-weapons-talents.webp)](docs/screenshots/08-ed-sheet-weapons-talents.webp)<br>Weapons with dice pools, armour and gear, every rule linked to its wiki note. |
| [![Every link previews its wiki note, and those notes link onwards.](docs/screenshots/18-nested-link-previews.webp)](docs/screenshots/18-nested-link-previews.webp)<br>Every link previews its wiki note, and those notes link onwards. |  |

### NPCs

| | |
|:-:|:-:|
| [![An NPC stat block (Boba Fett, copied from Star Wars Adversaries).](docs/screenshots/09-boba-fett-npc.webp)](docs/screenshots/09-boba-fett-npc.webp)<br>An NPC stat block (Boba Fett, copied from Star Wars Adversaries). | [![Skills, talents and abilities for an original NPC, Granny Tsoo.](docs/screenshots/10-granny-tsoo-npc.webp)](docs/screenshots/10-granny-tsoo-npc.webp)<br>Skills, talents and abilities for an original NPC, Granny Tsoo. |
| [![Copying an NPC from the vault's adversaries or the Star Wars Adversaries library.](docs/screenshots/11-npc-template-picker.webp)](docs/screenshots/11-npc-template-picker.webp)<br>Copying an NPC from the vault's adversaries or the Star Wars Adversaries library. |  |

### Bases in the vault

| | |
|:-:|:-:|
| [![Bestiary: adversaries and creatures, grouped by minion, rival and nemesis.](docs/screenshots/13-base-bestiary.webp)](docs/screenshots/13-base-bestiary.webp)<br>Bestiary: adversaries and creatures, grouped by minion, rival and nemesis. | [![Species: characteristics, thresholds and starting wounds/strain worked out.](docs/screenshots/14-base-species.webp)](docs/screenshots/14-base-species.webp)<br>Species: characteristics, thresholds and starting wounds/strain worked out. |
| [![Planets: the Wookieepedia cheatsheets by grid square, region and system.](docs/screenshots/15-base-planets.webp)](docs/screenshots/15-base-planets.webp)<br>Planets: the Wookieepedia cheatsheets by grid square, region and system. |  |

## Using it

- **New character**: the ribbon icon (user with a plus sign) opens a menu: *New player character*,
  *New NPC (adversary)*, *New NPC from an adversary stat block…*, and *Edit* for the open character note.
  The same are commands. Player characters go in `Characters/`, NPCs in `Characters/NPCs/`.
- **Edit**: run *Edit current character in builder* on a character note, or right-click the note and
  choose *Edit in SWRPG character builder*.
- **Builder tabs**:
  - **Basics**: species, career, starting specialisation, starting XP and free-rank budgets.
  - **Characteristics & skills**: plus/minus steppers that show what the next rank costs.
  - **Talents**: clickable trees with their real connections.
  - **Force & other XP**, **Gear**, **Story** (Obligation, Duty, Morality, motivations, description) and
    **XP** (bonuses and the award log).
- **Saving**: every change saves within a second.
  - The sheet sits between an **Edit in builder** button bar and an "end of generated sheet" divider. Both
    are plugin-rendered code blocks, so no marker text shows in Live Preview.
  - Anything you write below the divider, and any frontmatter properties you add, is kept.
  - The data is a `swrpg-data` JSON block at the bottom, collapsed to one line in Obsidian.
  - Notes in the older `<!-- -->` / `%%` format are migrated on the next save.
- **Portrait**: the first field on Basics (and on an NPC's Profile). Choose a vault image, pick one from the file system (copied
  in where Obsidian puts attachments) or paste a URL. It's drawn at the top of the sheet on every save, and
  written as the note's `portrait` property. Setting that property by hand in Obsidian works too: the sheet
  is redrawn to match.
- **Upgrades** (Force & other XP tab): XP-bought packages such as droid hardware and programming (e.g. the MCAM
  homebrew) or cybernetics. Each has an XP cost and can add characteristic bonuses, skill ranks (+1 each, no XP;
  bought ranks go on top) and talent ranks.
  - **Memory Cores and Motivators** (droids): a droid's Basics tab has *Include content from Memory Cores and
    Motivators*, with a reminder to get the GM's approval. With it on, *Add from Memory Cores and Motivators…*
    fills in any of the book's 33 locomotion, hardware and programming options from the note of that name (the
    test vault has it in `Homebrew/`; the wiki's Droid Hardware page is the fallback), and a skill with
    programming ranks may reach rank 3 at creation. **Talents from outside the trees** (Talents tab) cover single talents
  gained some other way.
- **Hand edits to the sheet**: the builder fingerprints the sheet it writes. If the sheet was changed since,
  the next save asks you to choose one of:
  - **Keep a copy, then update**: saves the edited note as "Jim rev b" (then rev c, …).
  - **Overwrite**.
  - **Don't save**: the builder shows that it's unsaved.
- **Gear**:
  - Each item is a card.
  - **Custom items** (weapon, armour or gear) take full stats. Vault items can have stats overridden;
    leave a box empty to use the vault's value.
  - **Attachments** show their base modifiers and each modification option, with a stepper up to how
    many times it can be installed.
  - Damage, crit, qualities, encumbrance, soak and defence effects are applied to the item's stats.
    Anything the builder can't turn into a number is listed under the item.
  - **Hard points**: attachments that don't fit the free hard points are refused, and over-limit items
    show in the warnings. The picker only offers mods for the item's type.
  - **Talent tweaks**: **Jury Rigged** (damage +1, crit −1, encumbrance −2, armour defence +1),
    **Tinkerer** (+1 hard point) and **Intuitive Improvements** (+1 hard point, up to +2 per item).
    - Only talents the character owns are offered.
    - Uses are counted against ranks; per-item limits are checked.
    - "Other (GM ruling)" covers anything else.
    - Tweaks apply after stat overrides and before attachments, so Tinkerer's extra hard point can take an
      attachment.
  - **Encumbrance**: only carried items count. Untick "carried" for things stowed on the ship.
  - **Armour and hands**: a short warning appears when more than one suit of armour is worn, or when the weapons ticked "in hand" need more hands than the character has. Rule of thumb: Ranged (Heavy) and Gunnery weapons take two hands, everything else one, and a Pistol Grip makes a long gun one-handed. Species with Additional Limbs have four hands; add cybernetic arms in the "extra arms" box, and override a weapon's hands in its stats. The warnings never block anything.
- **Outside changes**: if a character note changes while its builder tab is open (hand edit, Sync), the
  builder reloads it. Closing a tab never rewrites the note unless you changed something there.
- **Import / export**:
  - **PDF** (desktop): *Export PDF* in the builder, or the *Export character sheet to PDF* command, opens the
    sheet and starts Obsidian's own Export to PDF. The builder's bars and data block are left out of the
    printout.
  - The builder's own JSON.
  - **Where exports go**: desktop downloads them. Mobile has no downloads, so exports are saved to
    `SWRPG exports/` in the vault; desktop can do the same with *Save exports into the vault*.
  - **OggDude XML**, which is also what **RPG Sessions** imports. RPG Sessions has no character export
    of its own.

## NPCs (adversaries)

NPCs use the adversary rules instead of XP: characteristics, skill ranks and talents are set directly.

- **Types**: **Minion** (group skills, no ranks: a group rolls at rank group size − 1, and wounds are per
  minion), **Rival** (no strain threshold) and **Nemesis** (strain threshold, like a player character).
- **Builder tabs**: **Profile** (type, group size, species, characteristics, stat block), **Skills**,
  **Talents & abilities**, **Gear** (the same item cards as player characters) and **Tactics & notes**.
- **Stat block**: soak, wounds, strain and defences are worked out from characteristics, armour and talents
  unless you type a number. Published adversaries often differ from the formulas, so copied ones keep
  their printed numbers.
- **The note** is a stat block in the vault's adversary format (Skills / Talents / Abilities / Equipment
  lines, with dice pools), and its frontmatter uses the vault's adversary property names (`adversary_type`,
  `brawn`…, `soak`, `wound_threshold`, `skills`, `talents`…). A base view filtered on `swrpg-npc` lists them
  like the Bestiary.
- **Starting points**:
  - **New NPC from an adversary stat block**: copies any note in `Adversaries & Creatures` (setting:
    *Adversary notes folder*) with an `adversary_type`, including the stat block's talent and ability wording
    and weapon stats. Items that match vault items link to them; the rest become custom items.
  - **Star Wars Adversaries** ([swa.stoogoff.com](https://swa.stoogoff.com)): import its data file
    (`adversaries.json`, about 1,350 adversaries) with *Import character or NPCs*. A file with more than 12
    entries is saved as a template library note (`SWRPG datasets/Star Wars Adversaries.md`) and offered by
    the same picker; a smaller one becomes NPC notes directly.
  - **Make an NPC copy of this character**: a nemesis with a player character's numbers.
- **Export**: *Export Star Wars Adversaries JSON* (one NPC) or *Export all NPCs* writes the format the site's
  Import accepts. OggDude's format is for player characters only.
- **Examples**: `tools/make-npcs.ts` builds 14 (common enemies, Vader, Boba Fett, Lando and an original
  shopkeeper).

### Settings

| Setting | What it does |
|---|---|
| **Homebrew** | Shows the wiki's community homebrew. Also in the builder header. |
| **reSpec** | Shows the fan "(reSpec)" rewrites. Separate switch; also in the builder header. |
| **Enforce talent tree paths** | Only lets you buy talents joined to one you already own. |
| **Link names to** | Where a sheet's links go. **Automatic**: your vault's rules notes if it has them, otherwise the official wiki. **Notes in this vault**. **Official wiki** ([Fandom](https://star-wars-rpg-ffg.fandom.com)). **Wiki mirror**: a [Quartz](https://quartz.jzhao.xyz/) site built from the wiki vault, by default [this one](https://doghouse-mike.github.io/swrpg-wiki/), set by **Wiki mirror address**; pages it lacks link to the official wiki. **Nothing**: plain text, for sheets you'll share elsewhere. Re-save a sheet to update its links. |
| **Dice icons** | Draws an icon for each die and result (boost, setback, ability, difficulty, proficiency, challenge, Force; success, advantage, triumph, failure, threat, despair, light and dark points) before links to them, in sheets and every other note. Reading view only. |
| **Talent text** | Prints each talent's rules text on the sheet. |
| **Pay for gear** | Deducts an item's price from credits when you add it. |
| **Rules notes inside folder** | The folder holding the rules folders, if you copied them into a folder of a bigger vault. |
| **Folder paths** | Where each kind of rules note lives. |
| **Rules data pack** | *Save rules data pack* writes `compendium.json` into the plugin folder. A vault without the rules notes then uses it instead of the built-in rules: handy for carrying your own rules edits to another vault. |

## From RPG Sessions

RPG Sessions has no export, but its character page carries the whole character in the server-rendered payload.
`tools/rpgsessions-decode.cjs` reads that payload (run Node with `--permission`, so the page's code gets no file,
network or process access) and `tools/rpgsessions.ts` turns it into a builder character:

```
curl -sL https://app.rpgsessions.com/char/<id> | node --permission tools/rpgsessions-decode.cjs > char.json
node build-tests/rpgsessions.mjs "<vault>" char.json          # dry run: lists what didn't match
WRITE=1 node build-tests/rpgsessions.mjs "<vault>" char.json  # writes <vault>/Characters/<name>.md
```

- Trees map box by box onto the vault's specialisations; other talent groups (droid hardware, cybernetics…)
  become talents outside the trees, with their XP cost.
- Free skill ranks go species → specialisation → career. Characters are marked as past creation.
- RPG Sessions' wounds, strain, soak, defence and XP are kept by hand there, so they can differ from the
  rulebook numbers. The builder uses the rules and reports each difference; it adds a labelled XP adjustment so
  the unspent XP matches RPG Sessions.

## OggDude datasets

*Import OggDude dataset* (a .zip export or a DataCustom folder; also in settings) adds:

- talent tree connections,
- Force power and signature ability trees,
- content the wiki lacks.

Each dataset is stored as a note in `SWRPG datasets/`, with the data in a `swrpg-dataset` code block that
shows as a one-line summary. Notes sync with every method (Obsidian Sync, iCloud, git), so datasets reach
mobile too; files in the plugin folder wouldn't. Delete a note to remove its dataset. Datasets from older
versions, kept in the plugin folder, are moved here automatically. They are merged with the vault at load.

**Merge rules** — the vault always wins:

- **Same name, same talents box for box**: the dataset only fills gaps (connections, trees).
- **One or two boxes differ** (usually a renamed talent): the connections are used, and the import
  report names the differing boxes.
- **More differences**: the dataset entry is added as a named variant, e.g. "Outlaw Tech (reSpec v1.2)".
- **Not in the vault**: added as dataset-only. It shows as plain text, not a link.
- **Superseded versions** in the same dataset are dropped; only the newest is kept.
- **Talent keys** resolve across all imported datasets, because add-on sets refer to official talents
  only by key.
- **Homebrew vs official**: OggDude's `AddedItem` entries count as homebrew. reSpec entries follow the
  reSpec switch.

**Installed so far:**

| Dataset | Contributes |
|---|---|
| OggDude official (Septaris/OggDudes-Custom-Dataset-SW) | 21 Force power trees and 38 signature ability trees |
| reSpecialized Project (swrpgcommunity.com, Drive zip, Nov 2026) | 41 reSpec trees joined, 1 variant, 55 extra specialisations, reSpec Force powers |
| Fires of Resistance (forum.swrpgcommunity.com/t/fires-of-resistance/493) | 4 Sequel-era homebrew trees |

**Still with no tree data (no dataset exists):**

- *Old Republic*: Acolyte, Blademaster, Cartel Dealer, Gladiator, Imperial Loyalist, Lord,
  Mandalorian Crusader, Sorcerer.
- *For Light and Life*: Beast Hunter, the Jedi Archivist/Explorer/Wayseeker, RDC
  Navigator/Officer/Peacekeeper, Republic Diplomat, Shipwright (High Republic), Trader (High Republic).
- *Heroes on Both Sides*: Temple Guardian.
- The vault's own (older) Outlaw Tech (reSpec).

## Rules it applies (core rulebooks)

- **Characteristics**: 10 × the new rank, bought only during creation, maximum 5 at creation.
  - Dedication adds the characteristic you pick on its box.
- **Skills**: 5 × the new rank, plus 5 for a non-career skill. Rank 2 is the cap during creation.
  - Free ranks: 4 career skills plus 2 of the starting specialisation's skills (droids: 6 and 3), plus
    species ranks.
- **Talents**: 5 / 10 / 15 / 20 / 25 by row.
  - A box must be joined to the top row through boxes you own.
  - Ranked talents stack across trees.
  - Force talents warn when the character's Force rating is 0.
- **Specialisations**: the k-th costs 10 × k, plus 10 if it's outside the career. Universal ones count as
  in-career.
- **Derived stats**:
  - Wounds = species threshold + Brawn + 2 per Toughened rank.
  - Strain = species threshold + Willpower + 1 per Grit rank.
  - Soak = Brawn + worn armour + 1 per Enduring rank.
  - Defence = worn armour + 1 per Defensive rank.
  - Encumbrance threshold = 5 + Brawn. Worn armour counts 3 less.
- **Force powers and signature abilities**:
  - With a dataset tree, they're clickable trees: boxes span columns, costs come from the tree, and a box
    must join the base ability.
  - Force powers check the minimum Force rating.
  - Without tree data they fall back to a hand-priced list.
- **Not automated**:
  - Talents with other choices keep the choice as free text.

## Note properties it uses (test vault only)

The wiki and GM vaults stay clean copies of their wikis. These properties live only in the
[test vault](https://github.com/Doghouse-Mike/swrpgchargen-vault), and in `tools/chargen-props.json` here.
The plugin also carries them in its built-in data, so a vault whose notes lack them (a copy of the wiki or GM
vault) gets them anyway. Properties on a note win.

Two sets of note properties, written by the scripts in `tools/`:

- **Specialisation notes, 129 official trees**: `tree_links_down` (4 strings × 4 digits: row r joined to
  row r+1, per column) and `tree_links_right` (5 strings × 3 digits: column c joined to c+1, per row).
  - The data comes from OggDude's dataset (Septaris/OggDudes-Custom-Dataset-SW).
  - Every box of every official tree was checked against the vault's own tree. All 129 match.
  - The 65 homebrew and reSpec trees have no source data. The builder marks them "tree links unknown" and
    treats every neighbour as joined.
- **Species notes (96 official species)**:
  - `chargen_free_ranks`: one entry per free rank. `A | B` means choose one; `any non-career skill` is
    allowed.
  - `chargen_free_talents`: talents the species starts with.
  - `chargen_career_free_ranks` and `chargen_spec_free_ranks`: droids, 6 and 3.
  - `chargen_notes`: reminders such as Gank cybernetics, extra limbs and sub-species choices.
  - Most of these were extracted from the ability text. The hand-written cases are in
    `tools/apply_species.py` (`OVR`).

The vault is generated by fandom2obsidian, so a rebuild drops these properties. Put them back with:

```
python3 -I tools/chargen_props.py apply tools/chargen-props.json "<vault>"
python3 -I tools/chargen_props.py extract "<vault>" tools/chargen-props.json   # after changing them in a vault
```

To regenerate them from scratch:

```
python3 -I tools/trees.py   <OggDude DataCustom> "<vault>" trees.json
python3 -I tools/apply_trees.py trees.json "<vault>"
python3 -I tools/species.py "<vault>" species.json
python3 -I tools/apply_species.py species.json "<vault>"
python3 -I tools/keymap.py  <OggDude DataCustom> "<vault>" src/oggdude-keys.json   # OggDude key ↔ vault note map
```

## OggDude XML notes

- **Talents** export and import **by tree position**, using each specialisation's key layout from the
  dataset. Duplicate talents in a tree are therefore never confused.
- **Import** was tested on six real OggDude character files.
  - Unknown items become custom items.
  - Homebrew specialisations made in OggDude are skipped, with a warning.
  - If OggDude's "XP used" differs from the builder's total, the importer warns. In one 2016 file the
    gap was 5 XP that couldn't be explained.
- **Force powers and signature abilities with tree data** export and import box by box.
  - Zeroki, a real Force and Destiny sample, imports with its Move and Sense trees at exactly OggDude's
    XP.
- **Export limits**:
  - Hand-priced powers, custom items and attachment modifications aren't exported.
  - Items without an OggDude key are left out. The export lists everything that was left out.
- **Not yet tested**: whether RPG Sessions accepts the builder's XML.

## Privacy and network use

- **No network requests.** The plugin doesn't fetch anything, and has no telemetry, ads or accounts. The rules data
  is built in or read from your vault.
- **Links** on sheets can point to the official wiki or a wiki mirror (see *Link names to* in the settings). They
  only open in your browser when you click them. A portrait given as a web address is shown by Obsidian like any
  other image link.
- **Files outside the vault** are only read when you pick them yourself: a portrait from disk, a character or
  dataset to import. Exports are saved in the vault or downloaded, as you choose.

## Licence

The code is MIT, see [LICENSE](LICENSE). The built-in rules data (`src/bundled-data.ts`, inside `main.js`) is
from the Star Wars RPG (FFG) wiki and is CC BY-SA 3.0, see [DATA-LICENSE.md](DATA-LICENSE.md). Star Wars is ©
Lucasfilm Ltd.; game rules © Fantasy Flight Games / Edge Studio.

## Credits

- **Star Wars Adversaries** ([swa.stoogoff.com](https://swa.stoogoff.com),
  [source](https://github.com/stoogoff/sw-adversaries)) by Stoo Goff, nlx3647 and SkyJedi. The NPC import
  and export use its JSON format, and the example NPCs marked "based on Star Wars Adversaries" were copied from
  its database. The plugin doesn't ship that database: you import it yourself. The project has no licence, so
  its data stays its authors'.
- **Memory Cores and Motivators** by Matope ([SWRPG Community forum](https://forum.swrpgcommunity.com/t/memory-cores-and-motivators-a-book-for-droids/34)): the droid options in `Homebrew/Memory Cores and Motivators.md` in the test vault, used by the builder's droid option, and built into the plugin for vaults without that note.
- **OggDude's Character Generator** and the community dataset by
  [Septaris](https://github.com/Septaris/OggDudes-Custom-Dataset-SW): talent tree connections, Force power and
  signature ability trees, and the character file format.
- **reSpecialized Project** and **Fires of Resistance** (community homebrew, via their OggDude datasets).
- **[Star Wars RPG (FFG) wiki](https://star-wars-rpg-ffg.fandom.com)** on Fandom and its contributors: the source
  of the rules vault and the plugin's built-in rules data (CC BY-SA 3.0).
- Star Wars is © Lucasfilm Ltd. The Star Wars Roleplaying Game is published by Fantasy Flight Games / Edge
  Studio. This is an unofficial fan tool, not affiliated with or endorsed by either.

## Support

If you find this useful, and can spare the cash:

<a href='https://ko-fi.com/Y8Y41LC22H' target='_blank'><img height='36' style='border:0px;height:36px;' src='https://storage.ko-fi.com/cdn/kofi6.png?v=6' border='0' alt='Buy Me a Coffee at ko-fi.com' /></a>

I'll blow it on some combination of bike parts, nerd things, cameras, and music gear. Or food. [Food is good. ](https://www.youtube.com/watch?v=8bpTejGazqk). Alternatively, chuck some money at the poor buggers who's work I have shamelessly ripped off.

## Development

```
npm install
npm test          # wiki vault: $SWRPG_VAULT or ~/Documents/Star Wars RPG (FFG) Wiki; test vault: $SWRPG_CHARGEN_VAULT or ~/Work/swrpgchargen-vault; OGG_SAMPLES=<dir> adds real-file import tests
npm run build     # main.js
npx tsx tools/build-bundle.ts <swrpgchargen-vault> <FFG wiki vault>   # refresh the built-in rules data
npx tsx tools/check-links.ts <swrpgchargen-vault>                      # every sheet link, checked online
```

GitHub Actions runs the same lint, tests and build on every push, and weekly (`.github/workflows/test.yml`),
against fresh checkouts of the public SWRPG-Obsidian-Vault and swrpgchargen-vault repos. Tests that need private
files (OggDude zips and exports, a Star Wars Adversaries download) are skipped there.

Releases are built by GitHub Actions (`.github/workflows/release.yml`) when a version tag is pushed: bump
`manifest.json`, `package.json` and `versions.json`, commit, then `git tag -a 1.2.3 -m "release notes"` and
`git push origin 1.2.3`. Push `main` only once the release is published: the community directory reads the
version from `main`'s manifest and warns while no release matches it. The workflow checks the tag matches the manifest, lints, tests, builds and attaches
`main.js`, `manifest.json` and `styles.css` with build provenance, which anyone can check with
`gh attestation verify main.js --repo Doghouse-Mike/luck-of-the-droid`.

Tests:

- `npm test` covers the rules (XP costs, dice pools, derived stats, talent tree paths, creation caps, free
  ranks, Force rating, droids, armour), imports and exports, link modes and the built-in data. With the
  [chargen vault](https://github.com/Doghouse-Mike/swrpgchargen-vault) at `~/Work/swrpgchargen-vault` (or
  `$SWRPG_CHARGEN_VAULT`), it also re-renders every example character from the vault's notes and from the built-in
  data, and checks both match the saved sheets.
- `tools/check-links.ts` renders every example sheet with each link setting and checks each page exists, on the
  official wiki (through its API) and on the mirror.
- [`tools/in-app/`](tools/in-app/README.md) drives a real Obsidian on desktop and on an Android emulator:
  behaviour, layout, and five themes in light and dark.

`tools/build-bundle.ts` writes `src/bundled-data.ts`: the compendium built from the chargen vault's rules notes,
an index of the wiki's pages (for links to the wiki online or its mirror) and the droid upgrade notes, gzipped.
Rebuild it after the vaults update, then release.

Install by copying `main.js`, `manifest.json` and `styles.css` to `<vault>/.obsidian/plugins/luck-of-the-droid/`.
