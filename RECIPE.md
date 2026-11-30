# Spaces tree

The Spaces sidebar turns into a tree. Under each space row sit that space's OMP (oh-my-pi) sessions, newest first. Five show by default, the rest fold behind "Show N more". Hovering a session swaps its age for an archive button, and archived sessions live behind "Archived N" with a Restore button. Clicking a session resumes it in a new tab of that space.

![Spaces tree](preview.png)

## What you see

The mod is the shipped `spaces` sidebar plus a block of rows under each space. Everything else (avatars, git tail, worktree nesting, machine groups, drag to reorder, right-click menu, narrow rail) is unchanged from `spaces`.

Top to bottom, per space:

1. **Space row**: the shipped row. Colored avatar, name, git tail. Height 30px (28px for a nested worktree).
2. **Session rows**, up to 5: 24px high, `text_size(12)`, left padding 35px (52px under a worktree row), right padding 8px, 6px gap. The title is `t.muted`, truncated, and fills the row. The right end shows the age (`now`, `5m`, `3h`, `2d`, `1mo`) in `t.dim`, 11px. Hover paints `t.hover`.
3. **Link line**, 22px high, left padding `indent - 6`, 11px `t.dim` text. Shown only when it has something to say:
   - `Show N more` (N = sessions beyond 5) or `Show less`. It appears when there are more than 5 live sessions.
   - `Archived N` (N = archived sessions of this space) or `Back to sessions`. It appears when N > 0.

A space with no matching sessions draws just its row. A space on another machine never lists sessions: its files are not on this disk. The collapsed rail (sidebar narrower than 160px) draws the shipped numbered cells with no sessions.

## How it behaves

- **Which sessions belong to a space**: a session belongs to a space when its recorded `cwd` equals the live `cwd` of any terminal pane in the space's tabs, or equals the space's `folder`. Match is exact; a session started in a subfolder does not show under the parent's space.
- **Order**: file modification time, newest first.
- **Click a session**: `run("tab.new", { space: w.id, name: <title>, folder: <cwd>, argv: ["omp", "--resume", <path>] })`. A new tab opens in that space; the shown space does not change.
- **Hover a session**: the right-hand age becomes a 18px archive button (`mods/workspace-chrome/archive.svg`, 12px). Tooltip "Archive". Clicking it stops propagation (the session does not open) and adds the session id to the archived set. The session disappears from the list and the `Archived N` link appears.
- **Archived view**: `Archived N` flips the space into a list of only its archived sessions, titles in `t.dim`, no 5-row cap. The button reads "Restore" and removes the id from the archived set. `Back to sessions` returns. When the last archived session is restored the view falls back to the normal list.
- **Fold**: `Show N more` lists every live session of that space; `Show less` goes back to 5.
- **Persistence**: three sets in the mod's `localStorage`, JSON arrays: `sessions.archived` (session ids, global), `sessions.expanded` (space ids), `sessions.showArchived` (space ids). They survive restarts. Archiving never touches the session file.
- **Refresh**: a scan every 10 s. A scan is skipped while the window is not visible, except the first one. The age labels re-render every 60 s. A scan error is logged with `console.log`, the old list stays.
- **Agent statuses**: the session rows do not show working/blocked/done/idle. Status stays in the `agents` list and in the shipped space row.

## Built from

Clone the shipped mod, then add to the clone:

```sh
herdr-app do mod.clone '{"name":"spaces","as":"spaces-tree"}'
```

`mods/spaces-tree/mod.json`: `{ "place": "none", "title": "Spaces tree" }`. `main.js` is the clone's `main.js` (shipped `spaces` 0.1.18) with these additions. Nothing else is edited.

- **Imports**: add `home` and `checking` to the `import {...} from "herdr"` line.
- **Constants and helpers** after `tone()`:
  - `VISIBLE = 5`.
  - `SCAN`, a shell script run through `exec("sh", ["-c", SCAN, "sh", dir])`. `dir` is `${home()}/.omp/agent/sessions`. It runs `find "$d" -mindepth 2 -maxdepth 2 -name '*.jsonl' -type f` (only directly under each project folder; deeper folders hold sub-agent sessions) and, per file, prints `==>\t<mtime>\t<path>` (`stat -c %Y`, falling back to `stat -f %m`) followed by `head -n 2` of the file.
  - `parseSessions(out)`: for each `==>` line start a record `{mtime, path, id, cwd, title}`; for each following JSON line, `type: "title"` sets `title` (trimmed), `type: "session"` sets `id` and `cwd`. Drop records without `id` or `cwd`. A missing title becomes `Untitled · <first 8 chars of id>`. Sort by `mtime` descending.
  - `ago(sec)` for the age labels (thresholds 60 s, 1 h, 1 day, 30 days).
  - `load(key)`: a `Set` from a JSON array in `localStorage`, empty on any error.
- **State in `init`**: `sessions`, `sessionsRaw`, `scanning`, `scanned`, `hovered` (session id under the pointer), and the three sets `archived`, `expanded`, `showArchived`. At the end of `init`, unless `checking()`: call `refreshSessions(cx)`, then `cx.timer.every(10000, refreshSessions)` and `cx.timer.every(60000, cx => cx.notify())`.
- **Methods**:
  - `refreshSessions(cx)`: guard `this.scanning || (this.scanned && window()?.visible === false)`; run the scan in `cx.spawn`; only replace `sessions` and notify when stdout differs from the last one.
  - `sessionsOf(w, ps)`: the matching rule above. Returns `[]` when `w.machine` is set. `ps` is `panes()`, read once per render.
  - `flip(key, set, id, cx)`: toggle `id` in `set`, write the array back to `localStorage[key]`, `cx.notify()`.
  - `sessionRow(w, s, restore, indent, t)`: the 24px row. Element id `sess-<space>-<session>`, tooltip is the session's `cwd`, `on_hover` sets and clears `this.hovered` with `cx.notify()`.
  - `withSessions({w, tree}, row, ps, t)`: returns `row` unchanged when the space has no sessions; otherwise a `v_flex().flex_none().pb(2)` holding the row, the session rows and the link line. It is one child per space, so the list's `scroll_to_item` indexes (`activeAt`) stay per space and need no change.
- **One edit in `grouped(t, collapsed)`**: read `const ps = panes();` once and change `draw` to `collapsed ? this.compact(r, t) : this.withSessions(r, this.row(r, t), ps, t)`.
- **Shipped parts used as is**: `workspace-chrome/archive.svg` for the button. It is Herdr's own file, so the mod ships no art.
- **herdr functions**: `spaces()`, `panes()`, `run("tab.new", ...)`, `exec`, `home`, `window`, `checking`, `theme`, `localStorage`. No new overlay or command.
- **Programs run**: `sh`, `find`, `stat`, `head` through `exec` every 10 s, and the shipped mod's own `git` and `hc` calls. It reads `~/.omp/agent/sessions`, outside its folder. Clicking a row starts `omp`.

To use it, clone a layout and point its spaces block at the mod:

```sh
herdr-app do layout.clone '{"name":"main","as":"main-tree"}'
```

In `layouts/main-tree.json`, set the block with `"id": "spaces"` to `"content": { "mod": "spaces-tree" }`. `layout.switch {name: "main-tree"}` shows it; `ctrl-shift-l` cycles back. No `keys.json` entries are needed.

## Watch out

- **A clone is never updated.** When Herdr updates the shipped `spaces`, `spaces-tree` keeps the old code. Re-clone and redo the additions to pick up changes.
- **Do not scan deeper than `-maxdepth 2`.** `<session>/local/*.jsonl` holds sub-agent sessions; listing them floods the tree.
- **Do not read whole session files.** Real session files reach megabytes. Only the first two lines (title record, session record) are needed; `head -n 2` keeps one scan under 0.5 s for ~125 files.
- **The title record may be missing** (older sessions): the first line is then the session record. Parse by `type`, not by line number.
- **`SCAN` is a `String.raw` template.** `${1:-...}` would be a JS substitution, so the script writes `\${1:-...}` and `.replace("\\$", "$")` restores it. Passing the script through `exec("sh", ["-c", SCAN, "sh", dir])` makes `$1` the sessions folder.
- **First scan must run while hidden windows are possible.** If the first scan is skipped because `window()?.visible === false`, the list stays empty until the window shows. The guard therefore applies only after `scanned` is true.
- **`herdr-app check` runs `init()` for real.** Keep scans and timers behind `if (!checking())`. The check still prints a warning that the mod called `hc`; that comes from the shipped git code and is expected.
- **Spaces that share a folder share sessions.** Two spaces in `/tmp` both list every session started in `/tmp`; a catch-all folder such as `/tmp` or `~` can have dozens (the fold exists for this).
- **Archive is a view filter only.** Ids live in the mod's `localStorage`; deleting that storage brings every session back. Archived ids are global, not per space.
- **Remote spaces list nothing.** There is no scan on other machines.
- **The mod is sized for the sidebar** and draws nothing useful in a narrow rail. Opening it as a dialog works but shows only the space list from this mod.
- **Assumes** OMP stores sessions under `~/.omp/agent/sessions/<project>/<timestamp>_<id>.jsonl` and that `omp --resume <path>` takes a file path. Both hold for OMP 19.2.1. Without `omp` on `PATH`, a click opens a tab whose terminal exits with an error toast.

## Done when

- `herdr-app check mods/spaces-tree` exits 0.
- `herdr-app status` shows no errors after `layout.switch {name: "main-tree"}`.
- A space whose folder has OMP sessions shows up to 5 of them under its row, newest first, with ages on the right. A space with none looks exactly like the shipped one.
- With more than 5 sessions, `Show N more` lists them all and `Show less` returns to 5.
- Hovering a session shows the archive button; clicking it removes the row and adds `Archived 1` to the space. `Archived 1` lists it, the button now restores it, and `Back to sessions` returns.
- After a restart of the app the archived set and the expanded spaces are the same.
- Clicking a session opens a new tab in that space running `omp --resume <that session's file>`.
- Dragging a space row, right-clicking it and switching spaces still work as in the shipped sidebar.
