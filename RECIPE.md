# OMP sessions

A list of your omp (Oh My Pi) coding sessions inside Herdr, newest first. Each row is a session's title and how long ago it was last touched. Click a row and the session resumes in a new tab, in the folder it was started in. It can sit under the Spaces list in the sidebar, fill a pane, or open as a dialog from the command palette.

![OMP sessions](preview.png)

## What you see

One column, filled with the theme's `chrome` color, text 13px.

1. **Header**, 31px tall, 16px left padding, 10px right. Left: `OMP sessions` (11.5px, `dim`). Right: a small button showing the current scope, `This space` or `All` (same size and color; background `hover` and text `foreground` on hover, 6px horizontal / 2px vertical padding, 4px radius).
2. **List**, scrolls vertically with an always-visible scrollbar, 8px side padding, 14px bottom padding. At most 100 rows. Each row is two lines:
   - the session title in `foreground`, 13px, one line, truncated with an ellipsis. Titles keep their leading emoji (`🛠 API: Fix pagination in orders endpoint`).
   - below it, 11.5px `dim`: the age, plus the project folder's name after ` · ` when the scope is `All` (`10m · shop-api`). In `This space` scope only the age shows.
   Rows have 8px side and 5px vertical padding, 8px radius, and a `hover` background on hover. Hovering shows the session's full working folder as a tooltip.
3. **Empty and error lines** replace the rows, in 12px with 8px side and 6px vertical padding: `Loading…` (`dim`) before the first scan ends; a scan error in `blocked` color; otherwise a `dim` note: `No sessions found` (All), `No sessions in this space's folder`, `No space shown`, or `Sessions on <machine> are not listed` when the shown space is on another machine.

Ages: under 1 minute `now`, then `Nm`, `Nh`, `Nd` (under 30 days), `Nmo`.

A session with no title record shows `Untitled · ` plus the first 8 characters of its id.

The screenshot shows eight fabricated sessions from five projects (`shop-api`, `web-app`, `infra`, `tools`, `notes`), scope `All`, in a mod pane.

## How it behaves

- **Agent status:** none. The mod does not read `agents()`, so working, blocked, done and idle look the same. It lists session files, not running terminals.
- **Click a row:** runs `tab.new` with the session title as the tab name, the session's folder as `folder`, and `argv: ["omp", "--resume", "<path to the .jsonl>"]`. The new tab becomes the shown one.
- **Click the scope button:** toggles `This space` / `All`. The choice is saved in `localStorage` (`scope`) and wins over the `scope` prop on later opens.
- **This space scope** keeps sessions whose working folder equals the shown space's `folder` or the live `cwd` of any pane in that space's tabs (exact match, no parent or child folders). A space on another machine lists nothing.
- **Refresh:** a scan on start, then every 10 s. Scans never overlap. After the first scan, scans are skipped while `window().visible` is false. The list redraws only when the scan output changed. A separate 60 s timer redraws so ages stay current.
- **Narrow:** under 120px wide (the sidebar's rail) the block draws only its background.
- **Palette:** `OMP sessions` (search words: omp sessions resume history) runs `mod.open`, which shows the mod as a 420×560 dialog. Esc closes it.
- **Props** (all optional): `dir` is the sessions folder (default `<home>/.omp/agent/sessions`). `scope` is `"all"` or `"space"` (default `"space"`).

## Built from

No layout, no `keys.json`, no shipped mod. One mod folder, `mods/omp-sessions/`, with two files.

`mod.json`:

```json
{
  "place": "none",
  "title": "OMP sessions",
  "overlay": { "kind": "dialog", "width": 420, "height": 560 },
  "palette": [
    { "title": "OMP sessions", "command": "mod.open", "args": { "name": "omp-sessions" }, "words": "omp sessions resume history" }
  ]
}
```

`main.js` default-exports `class OmpSessions extends View`. Imports: `View, div` from `gpui-kit`; `v_flex, h_flex` from `gpui-base`; `exec, home, spaces, panes, run, theme, props, window, checking` from `herdr`. No other files, no art.

**Where the data is.** omp writes one file per session at `~/.omp/agent/sessions/<project>/<timestamp>_<id>.jsonl`, where `<project>` is the folder path with `/` turned into `-`. Only the first two lines matter:

```json
{"type":"title","v":1,"title":"🛠 API: Fix pagination","source":"auto","updatedAt":"…","pad":"…"}
{"type":"session","version":3,"id":"01a2…","timestamp":"…","cwd":"/home/me/shop-api"}
```

The title line may be missing (then `Untitled`). Keep only sessions that have `session.id` and `session.cwd`. Sort by file mtime, newest first. Folders deeper than `<project>/` hold sub-agent sessions: do not list them.

**Scanning.** One `exec("sh", ["-c", SCAN, "sh", dir])` per refresh, so it never reads files from JavaScript. `SCAN` finds the files with `find "$d" -mindepth 2 -maxdepth 2 -name '*.jsonl' -type f`, and for each prints `==>\t<mtime>\t<path>` followed by `head -n 2` of the file. mtime comes from `stat -c %Y`, falling back to `stat -f %m` (macOS). A missing folder exits 0 with no output. The parser walks the output line by line: a `==>` line starts a record, `{`-lines are `JSON.parse`d inside try/catch and fill title or id/cwd. Compare the raw output with the last one and skip re-parsing when equal.

**Calls used:** `exec`, `home()`, `spaces()` (active space: `folder`, `machine`, `tabs[].id`), `panes()` (`tab`, `cwd`), `props()`, `window()?.visible`, `checking()`, `theme()` (`chrome`, `foreground`, `dim`, `hover`, `blocked`), and `run("tab.new", {...})`. Timers: `cx.timer.every(10000, …)` and `cx.timer.every(60000, cx => cx.notify())`. Size: `.id("omp-sessions").on_size_change(…)` on the root, storing `size.width` and calling `cx.notify()` only when it changes.

**In a sidebar.** Add a block after `spaces` in a cloned layout's `sidebar-lists` column:

```json
{ "id": "omp-sessions", "type": "block", "size": { "weight": 1 }, "min": 90, "content": { "mod": "omp-sessions" } }
```

Shipped layouts are read-only: `herdr-app do layout.clone '{"name":"main","as":"my-main"}'` first.

## Watch out

- **Stuck on `Loading…`.** The first build skipped every scan while `window()?.visible` was false, and a mod pane can start before the window reports visible, so the list never loaded. The guard must be `this.loaded && window()?.visible === false`: always run the first scan.
- **`checking()`.** `init` runs for real during `herdr-app check`. Return before starting the scan and timers when `checking()` is true.
- **`$` in the scan script.** `SCAN` is a `String.raw` template, so `${1:-$HOME/...}` would be read as a JavaScript interpolation. It is written `\${1:-…}` and `.replace("\\$", "$")` restores the first one. Check by printing `SCAN`: it must start with `d="${1:-$HOME/.omp/agent/sessions}"`.
- **Why `exec`.** `fs/promises` has no `stat`, so mtimes come from the shell. `bun` is not on PATH inside `exec`; nothing here needs it.
- **Cost.** 125 session files scan in about 0.4 s (35 ms on the demo folder). The 100-row cap limits only drawing, not the scan.
- **Assumptions.** `omp` is on PATH in the shell Herdr starts tabs with; sessions are on this computer (remote spaces get a note, not a list); `sh`, `find` and `head` exist. The `This space` filter compares exact folders, so a session started in a subfolder of the space's folder is only in `All`.
- **Not done.** No search box, no delete or rename, no live running-state marker, and the list is not tied to a session's open tab: clicking a session that already runs opens a second tab for it.
- **Preview data.** `preview.png` was made from a fabricated folder, not real sessions. Create `<demo>/<project>/<ts>_<id>.jsonl` files with the two lines above (titles such as `🛠 API: Fix pagination in orders endpoint`, `🔔 ALRT: Tune alert thresholds for checkout`, `🐛 BUG: Debug flaky login test`; one file with no title line), then open `herdr-app do tab.new --mod omp-sessions --props '{"dir":"<demo>","scope":"all"}'`.
- **Not rendered in the sidebar.** The preview is a mod pane. The sidebar block above follows the shipped `spaces`/`agents` blocks but was not shown in the author's window.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/omp-sessions` prints `check passed`.
- Opened with `props {"dir": "<demo folder>", "scope": "all"}`, the pane shows the header `OMP sessions` with an `All` button, rows newest first, each with `<age> · <project>` below the title, and `Untitled · <first 8 id chars>` for the file with no title line. `Loading…` is gone within a few seconds.
- With `dir` pointing at a folder that does not exist, the list shows `No sessions found`, not an error.
- Clicking the `All` button switches it to `This space`, shows only sessions whose folder is the shown space's folder or one of its panes' folders, and survives closing and reopening the mod.
- Clicking a row opens a new tab named after the session, and `herdr-app ls` shows its terminal running `omp --resume <that file>` in the session's folder.
- The command palette lists `OMP sessions` and opens it as a dialog.
- Narrowed under 120px, the block shows an empty `chrome`-colored column.
- Adding a new `.jsonl` file under `dir` makes its row appear within about 10 s.
