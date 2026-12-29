# In-app tests (desktop and Android)

Scripts that drive a real Obsidian over its debugging port: the plugin's behaviour, layout and theme checks.
The rules themselves are covered by `npm test`; these check what the unit tests can't see.

## Rigs

- **Desktop**: a private Obsidian with its own profile, so it never touches your everyday vaults. Run it inside a
  headless compositor so no window appears, with the debugger on port 9334:

  ```sh
  WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 WLR_RENDERER=pixman sway -c <config with: output HEADLESS-1 resolution 1600x1000> &
  WAYLAND_DISPLAY=<its socket> obsidian-electron /usr/lib/obsidian/app.asar \
    --user-data-dir=<rig profile> --remote-debugging-port=9334 --ozone-platform=wayland --disable-gpu
  ```

  Register the test vaults in `<rig profile>/obsidian.json` (`{"vaults": {"<id>": {"path": …, "open": true}}}`).
  Reading view only renders in a visible window: make the window under test full screen (`swaymsg '[title="- full -"] fullscreen enable'`).
- **Android**: an emulator (Android 15 x86_64 image) with Obsidian's APK from its GitHub releases. Obsidian's
  web view accepts the debugger: `adb forward tcp:9333 localabstract:webview_devtools_remote_$(adb shell pidof md.obsidian)`.
- **Vaults**: *standalone* (the plugin and the example characters, no rules notes: built-in data, links to the
  wiki online) and *full* (a copy of swrpgchargen-vault: its own notes, links within the vault).
- **Themes**: copy theme folders (`theme.css` + `manifest.json`) into each vault's `.obsidian/themes/`.

## Scripts

| Script | What it does |
|---|---|
| `cdp.mjs '<js>'` or `cdp.mjs @file.js '<preamble>'` | Runs code in Obsidian and prints the result. `CDP_PORT` (default 9333), `CDP_MATCH` picks a window by title. |
| `suite.js` | Behaviour: data source and link mode, settings page, every character and tab, buying and refunding skills and talents, locked talents, gear, saving, the hand-edit prompt and rev b copy, exports, dice icons. Also reports console errors, horizontal overflow and controls cut off by their table cell. Needs a preamble: `const EXPECT = { fromVault: false, linkMode: "fandom" };` |
| `report.py <result.json>` | Summarises a suite result. |
| `layout.js` | One theme and mode (`const THEME = "Minimal", MODE = "dark";`): overflow and text contrast across the builder's tabs. |
| `show.js` | Puts Obsidian in a state for a screenshot (`const SHOW = "talents";`, or skills, gear, sheet, sheet2, npc, dice). |
| `shot.mjs out.png` | Screenshot over the debugger (desktop). |
| `matrix.sh desktop\|mobile` | Five themes (default, Minimal, AnuPpuccin, Things, Blue Topaz) × dark/light: layout pass plus screenshots. |
| `push-plugin` | Copies the build into the emulator's test vault and reloads the plugin. |

Example:

```sh
CDP_PORT=9334 CDP_MATCH="- standalone -" node cdp.mjs @suite.js 'const EXPECT = { fromVault: false, linkMode: "fandom" };' > r.json
python3 report.py r.json
```

Since Obsidian 1.16, Settings opens in its own window (an `about:blank` debugger target): reach it with
`CDP_MATCH="Settings - <vault>"`, and screenshot it with `grim` on the headless output.

The suite works on copies (`Characters/zz Suite …`) and deletes them afterwards, but run it on test vaults only.
