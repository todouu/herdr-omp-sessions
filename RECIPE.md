# Spaces tree

The Spaces sidebar turns into a tree. Under each space row sit that space's OMP (oh-my-pi) sessions, newest first. Five show by default, the rest fold behind "Show N more". Hovering a session swaps its age for an archive button, and archived sessions live behind "Archived N" with a Restore button. At the right end of the space row, a `+` starts a new omp agent in that space and a chevron hides all of that space's sessions at once. Clicking a session shows the agent that already has it open (in any space); with none, it resumes the session in a new tab of that space.

![Spaces tree](preview.png)

## What you see

The mod is the shipped `spaces` sidebar plus a block of rows under each space. Everything else (avatars, git tail, worktree nesting, machine groups, drag to reorder, right-click menu, narrow rail) is unchanged from `spaces`.

Top to bottom, per space:

1. **Space row**: the shipped row. Colored avatar, name, git tail. Height 30px (28px for a nested worktree). Two 20px buttons end the row, 2px apart. A `+` (`plus.svg`, 12px) is always there. When the space has sessions, a chevron follows it (`chevron-down.svg` while the sessions show, `chevron-right.svg` while hidden, 11px). Both are `t.dim`; hover paints `t.raised` and `t.foreground`.
2. **Session rows**, up to 5: 24px high, `text_size(12)`, left padding 35px (52px under a worktree row), right padding 8px, 6px gap. The title is `t.muted`, truncated, and fills the row. A leading emoji in the title is drawn as a 14px color image, then 5px gap, then the rest of the title. The right end shows the age (`now`, `5m`, `3h`, `2d`, `1mo`) in `t.dim`, 11px. Hover paints `t.hover`.
3. **Link line**, 22px high, left padding `indent - 6`, 11px `t.dim` text. Shown only when it has something to say:
   - `Show N more` (N = sessions beyond 5) or `Show less`. It appears when there are more than 5 live sessions.
   - `Archived N` (N = archived sessions of this space) or `Back to sessions`. It appears when N > 0.

A space with no matching sessions draws just its row. A space on another machine never lists sessions: its files are not on this disk. The collapsed rail (sidebar narrower than 160px) draws the shipped numbered cells with no sessions.

## How it behaves

- **Which sessions belong to a space**: a session belongs to a space when its recorded `cwd` equals the live `cwd` of any terminal pane in the space's tabs. The space's own `folder` (where it was made) counts only while none of its terminals reports a `cwd`, because it goes stale once the terminals `cd` elsewhere. Match is exact; a session started in a subfolder does not show under the parent's space.
- **Order**: file modification time, newest first.
- **Click a session**: `openSession(w, s, cx)` looks for an agent that already has the session, in `cx.spawn`:
  1. `exec("sh", ["-c", FIND, "sh", s.path])`. `FIND` resolves `$1` with `readlink -f`, then for each `pgrep -x omp` checks whether an argument in `/proc/<pid>/cmdline` resolves to it (`--resume <file>`) or a link in `/proc/<pid>/fd/` points at it, and prints that process's `HC_TERMINAL_ID` from `/proc/<pid>/environ`. The first printed terminal that is in `agents()` wins.
  2. Else `listedAgent(w, s, this.sessions)`: an agent in `agents()` whose `title`, trimmed, equals `s.title` or ends with `" " + s.title` (omp titles its terminal `π <session title>`), and whose pane's `cwd` (from `panes()`) equals `s.cwd`; one in space `w` first. It only answers for the newest session with that title and folder (the first such in `this.sessions`, which is newest first); an older one returns null.
  3. A match runs `run("agent.focus", { terminal })`. With none: `run("tab.new", { space: w.id, name: <title>, folder: <cwd>, argv: [agent(), "--resume", <path>] })`, where `agent()` is the `agent` prop (default `omp`). A new tab opens in that space; the shown space does not change.
- **Hover a session**: the right-hand age becomes a 18px archive button (`mods/workspace-chrome/archive.svg`, 12px). Tooltip "Archive". Clicking it stops propagation (the session does not open) and adds the session id to the archived set. The session disappears from the list and the `Archived N` link appears.
- **Archived view**: `Archived N` flips the space into a list of only its archived sessions, titles in `t.dim`, no 5-row cap. The button reads "Restore" and removes the id from the archived set. `Back to sessions` returns. When the last archived session is restored the view falls back to the normal list.
- **More**: `Show N more` lists every live session of that space; `Show less` goes back to 5.
- **Hide**: the chevron on the space row hides every session row and link line of that space, leaving only the row; the chevron turns right and its tooltip reads "Show sessions" (otherwise "Hide sessions"). Clicking it again brings back the list exactly as it was, including "Show more" and the archived view. The button acts on mouse-down and stops the event, so it never selects the space or starts a drag to reorder. Spaces with no sessions have no chevron.
- **New agent**: the `+` on the space row (tooltip "New agent in this space") runs `run("tab.new", { space: w.id, folder, argv: [agent()] })`: a new tab in that space with a fresh agent (`omp` unless the `agent` prop says otherwise), in the folder the space is in now (`place(w, ps)`: its first terminal's live folder, else the folder it was made in). On a space of another machine `folder` is left out, so the machine's default folder is used. Like the chevron it acts on mouse-down and stops the event. It shows on every space, with or without sessions.
- **Persistence**: four sets in the mod's `localStorage`, JSON arrays: `sessions.archived` (session ids, global), `sessions.expanded` (space ids), `sessions.showArchived` (space ids), `sessions.hidden` (space ids). They survive restarts. Archiving never touches the session file.
- **Refresh**: a scan every 10 s. A scan is skipped while the window is not visible, except the first one. The age labels re-render every 60 s. A scan error is logged with `console.log`, the old list stays.
- **Agent statuses**: the session rows do not show working/blocked/done/idle. Status stays in the `agents` list and in the shipped space row.

## Built from

Clone the shipped mod, then add to the clone:

```sh
herdr-app do mod.clone '{"name":"spaces","as":"spaces-tree"}'
```

`mods/spaces-tree/mod.json`: `{ "place": "none", "title": "Spaces tree" }`. `main.js` is the clone's `main.js` (shipped `spaces` 0.1.18) with these additions. Nothing else is edited.

- **Imports**: add `image` to the `gpui-kit` import, `agents`, `home`, `appHome`, `checking` and `props` to the `herdr` import, and `import { readdir } from "fs/promises";`.
- **Constants and helpers** after `tone()`:
  - `VISIBLE = 5`.
  - `SCAN`, a shell script run through `exec("sh", ["-c", SCAN, "sh", dir])`. `dir` is `${home()}/.omp/agent/sessions`. It runs `find "$d" -mindepth 2 -maxdepth 2 -name '*.jsonl' -type f` (only directly under each project folder; deeper folders hold sub-agent sessions) and, per file, prints `==>\t<mtime>\t<path>` (`stat -c %Y`, falling back to `stat -f %m`) followed by `head -n 2` of the file.
  - `parseSessions(out)`: for each `==>` line start a record `{mtime, path, id, cwd, title}`; for each following JSON line, `type: "title"` sets `title` (trimmed), `type: "session"` sets `id` and `cwd`. Drop records without `id` or `cwd`. A missing title becomes `Untitled · <first 8 chars of id>`. Sort by `mtime` descending.
  - `ago(sec)` for the age labels (thresholds 60 s, 1 h, 1 day, 30 days).
  - `load(key)`: a `Set` from a JSON array in `localStorage`, empty on any error.
- **State in `init`**: `sessions`, `sessionsRaw`, `scanning`, `scanned`, `hovered` (`"<space id>:<session id>"` of the session row under the pointer), and the four sets `archived`, `expanded`, `showArchived`, `hidden`. At the end of `init`, unless `checking()`: call `refreshSessions(cx)`, then `cx.timer.every(10000, refreshSessions)` and `cx.timer.every(60000, cx => cx.notify())`.
- **Methods**:
  - `refreshSessions(cx)`: guard `this.scanning || (this.scanned && window()?.visible === false)`; run the scan in `cx.spawn`; only replace `sessions` and notify when stdout differs from the last one.
  - `sessionsOf(w, ps)`: the matching rule above. Returns `[]` when `w.machine` is set. `ps` is `panes()`, read once per render.
  - `flip(key, set, id, cx)`: toggle `id` in `set`, write the array back to `localStorage[key]`, `cx.notify()`.
  - `sessionRow(w, s, restore, indent, t)`: the 24px row. Element id `sess-<space>-<session>`, tooltip is the session's `cwd`, `on_hover` sets and clears `this.hovered` (key `<space id>:<session id>`) with `cx.notify()`. The archive button's id is `sess-arch-<space>-<session>`.
  - `sessionTitle(title, color)`: takes the title's leading emoji with the shipped `EMOJI` regex. With none, returns the plain truncated title div. Otherwise the file name is the emoji's code points in lowercase hex, VS16 (`fe0f`) dropped, joined by `-`, plus `.png` (`🗂️` is `1f5c2.png`). If `this.emojiFiles` has it, draws `image("mods/spaces-tree/emoji/<name>")` at `.size(14).flex_none()`; else the emoji as text. Then the rest of the title (leading space trimmed) in a truncating div. `init` fills `this.emojiFiles` once: `cx.spawn(async (cx) => { try { this.emojiFiles = new Set(await readdir(`${appHome()}/mods/spaces-tree/emoji`)); } catch { return; } cx.notify(); })`. `sessionRow` calls `sessionTitle(s.title, restore ? t.dim : t.muted)` for the title.
  - `newButton(w, ps, t)`: the `+`. `div().id("space-agent-<space>")`, 20px square, 4px radius, centered 12px `mods/workspace-chrome/plus.svg`, tooltip "New agent in this space". `on_mouse_down("left", …)` stops propagation, then calls `run("tab.new", { space: w.id, ...(folder ? { folder } : {}), argv: [agent()] })` with `folder = w.machine ? null : place(w, ps)`.
  - `foldButton(w, folded, t)`: the chevron. `div().id("sess-fold-<space>")`, 20px square, 4px radius, centered 11px chevron svg from `mods/workspace-chrome`. `on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.flip("sessions.hidden", this.hidden, w.id, cx); })`.
  - `withSessions(r, ps, t)` (with `{w, tree} = r`): builds `add = this.newButton(w, ps, t)`. When the space has no sessions, returns `this.row(r, t, add)`. Otherwise builds `this.row(r, t, h_flex().flex_none().gap(2).items_center().child(add).child(this.foldButton(w, folded, t)))`; if the space is in `hidden`, returns that row alone. Else returns a `v_flex().flex_none().pb(2)` holding the row, the session rows and the link line. It is one child per space, so the list's `scroll_to_item` indexes (`activeAt`) stay per space and need no change.
  - `row({w, i, g, tree}, t, tail = null)`: the shipped method with one new parameter. When `tail` is set, append it as the last child of the row's inner `h_flex()`, after the git tail.
- **One edit in `grouped(t, collapsed)`**: read `const ps = panes();` once and change `draw` to `collapsed ? this.compact(r, t) : this.withSessions(r, ps, t)`.
- **One edit in `render()`**: give the scrolling list container an id, `.id("space-list")`, and replace its `on_size_change` handler with one that remembers the last size (`this.listSize`) and calls `this.scroll.scroll_to_item(this.activeAt); cx.notify();` only when width or height differs from it, and `this.activeAt >= 0`.
- **Shipped parts used as is**: `workspace-chrome/archive.svg` for the button. It is Herdr's own file. The mod does ship art of its own: `emoji/`, 64 PNGs rendered from Noto Color Emoji (see Watch out), about 350 KB.
- **herdr functions**: `spaces()`, `panes()`, `agents()`, `run("tab.new", ...)`, `run("agent.focus", ...)`, `exec`, `home`, `appHome`, `window`, `checking`, `theme`, `localStorage`, plus `readdir` from `fs/promises` and `image` from `gpui-kit`. No new overlay or command.
- **Programs run**: `sh`, `find`, `stat`, `head` through `exec` every 10 s, and the shipped mod's own `git` and `hc` calls. It reads `~/.omp/agent/sessions`, outside its folder. A click on a session runs `sh` with `pgrep`, `readlink`, `tr` and `sed` over `/proc/<pid>/{cmdline,fd,environ}` of this user's `omp` processes. Clicking a session row with no agent, or a space's `+`, starts the `agent` program (`omp` by default).
- **The `agent` prop**: a module-level `const agent = () => { const a = props()?.agent; return typeof a === "string" && a.trim() ? a.trim() : "omp"; };`. It is one executable name or path; the mod adds the arguments (`--resume <file>` for a session). Set it on the layout block: `"content": { "mod": "spaces-tree", "props": { "agent": "o" } }`. A wrapper script must pass its arguments on (`exec omp "$@"`), or resuming a session loses the file. The name must resolve on herdr-core's `PATH`; an absolute path always works.

The repo ships the layout as `layouts/Herdr-omp.json`: the shipped `main` layout (0.1.18) with two differences. The block `"id": "spaces"` is set to `"content": { "mod": "spaces-tree" }`, and the root has `"toast": "desktop-toast"` (see below). Copy it to `~/.config/herdr-app/layouts/` and run `layout.switch {name: "Herdr-omp"}`; `ctrl-shift-l` cycles back. No `keys.json` entries are needed.

To build it by hand instead, clone the shipped layout and point its spaces block at the mod:

```sh
herdr-app do layout.clone '{"name":"main","as":"Herdr-omp"}'
```

In `layouts/Herdr-omp.json`, set the block with `"id": "spaces"` to `"content": { "mod": "spaces-tree" }` and add `"toast": "desktop-toast"` to the root, then `layout.switch {name: "Herdr-omp"}`.

### The `desktop-toast` mod

`mods/desktop-toast/` sends every Herdr notification (an agent needs you or finished, and every `notify()`) to the desktop's notification center instead of drawing it inside the window, so it shows when the window is not in front. Clicking the banner runs the notification's action (`agent.focus` for an agent), so Herdr shows that agent, and, with the GNOME Shell extension [Activate Window By Title](https://github.com/lucaswerkmeister/activate-window-by-title) installed, brings the Herdr window to the front (see Watch out). The layout root's `"toast": "desktop-toast"` chooses it in place of the shipped `toast`; delete that line to go back. Two files: `mod.json` is `{ "place": "none", "title": "Desktop toast" }`, `main.js` default-exports `class DesktopToast extends View` using `View, div, image` from `gpui-kit`, `v_flex, h_flex` from `gpui-base`, and `exec, props, closeOverlay, run, theme, appHome, checking` from `herdr`.

- **`init`**: returns at once when `checking()`. Otherwise reads `props()` (`title, body, level, icon, action, overlay`): urgency 2 and a 16000 ms timeout for level `error`, else urgency 1 and 8000 ms; the icon is `icon` (a relative path is resolved against `appHome()`) or the theme icon `herdr-app`. The body is XML-escaped (`&`, `<`, `>`), because GNOME renders it as markup; the title is passed as is, because GNOME shows it as plain text.
- **Helper**: `exec("python3", ["-c", NOTIFY, title, body, icon, urgency, timeout, actionName, actionArgsJson])`. The `NOTIFY` script forks; the parent waits on a pipe and exits 0 once the child has posted, or 1 with the error on stderr. The child calls `setsid`, points fds 0-2 at `/dev/null`, then calls `org.freedesktop.Notifications.Notify` through `gi` (`Gio`/`GLib`) with app name `Herdr`, the urgency hint, and, when the notification has an action, the action pair `default` / `Open`. It subscribes to `ActionInvoked` and `NotificationClosed` for its notification id. On `ActionInvoked` with `default` it runs `herdr-app do <actionName> '<actionArgsJson>'`, then calls `activateByWmClass("herdr-app")` on bus name `org.gnome.Shell`, path `/de/lucaswerkmeister/ActivateWindowByTitle`, interface `de.lucaswerkmeister.ActivateWindowByTitle` (2 s timeout; any error is ignored, so without the extension the window just stays where it is), and quits. It also quits when the notification closes or after 1800 s. Because the child holds no pipe open, `exec` returns at once, the toast overlay closes, and the click still works after `exec`'s 30 s limit.
- **Run**: on exit code 0 the mod calls `closeOverlay(props().overlay)`.
- **Fallbacks**: if the helper fails (no `python3` or `gi`, no session bus), it logs with `console.log` and runs `notify-send -a Herdr -u <critical|normal> -t <ms> [-i icon] -- title body`, a reminder with no click. If that fails too, `render()` draws the shipped toast layout inside the window (a `t.popover` row, 18px side padding, status dot or icon, 13px semibold title, 12px `t.muted` body, click runs the action and closes). Without a failure `render()` returns an empty `div().size_full()`.
- **Assumes** a notification daemon on the session bus that supports actions, `python3` with `gi` (python3-gi), and `herdr-app` on the helper's `PATH` (`~/.local/bin`). Raising the window also needs the GNOME Shell extension Activate Window By Title (checked with version 15). Built and checked against GNOME Shell 50.1 on Linux. Tried only on GNOME.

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
- **Emoji with a VS16 render as line icons.** Herdr's text renderer ignores `font_family("Noto Color Emoji")`, and so do removing VS16 and adding zero-width characters (all tried; identical output). Emoji written as symbol + `U+FE0F` (☸️ ⌨️ 🖥️ 🗂️ 🏷️ 🗑️ 🛡️) fall back to a monochrome symbol font such as Noto Sans Symbols2, while single-codepoint emoji such as 🔔 stay in color. So titles are drawn with `image()` from bundled PNGs.
- **Making the PNGs.** With PIL: `ImageFont.truetype("/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf", 109)` (the only size that font accepts), draw the emoji on a transparent 160x160 canvas with `embedded_color=True`, crop to `getbbox()`, save as `<codepoints without fe0f, joined by "-">.png`. The set shipped here was collected from the titles of the author's sessions. An emoji with no PNG still draws as text, so a new one shows as a line icon until its file is added.
- **The PNG list loads asynchronously.** `readdir` resolves after the first render, so the mod must `cx.notify()` when it does; otherwise the titles keep the text emoji until something else redraws.
- **The list must not re-scroll on every render.** The shipped `on_size_change` handler calls `scroll_to_item(activeAt)` unconditionally, and without a stable `.id()` it reports the initial size again after each re-render. Each 10 s scan that changed something and each 60 s age refresh then pulled the list back to the active space, so scrolling down through an expanded list snapped back after a while. Keep the id and the size comparison from the render edit above.
- **An idle omp does not hold its session file open.** It opens the file only to write, so the `/proc/<pid>/fd` check finds busy agents and ones started with `--resume <file>`, but misses an idle agent started with plain `omp`. The title match in `listedAgent` covers that case. Several session files can share a title and folder (resumed or forked sessions); matching only the newest keeps a click on an old one from jumping to the agent of a newer one. Only this machine's processes are looked at, so an agent on another machine is not found and a click resumes the session here.
- **Hot reload does not follow symlinks.** With `mods/spaces-tree/main.js` linked from another folder (a dotfiles repo), editing the link's target does not reload the mod; Herdr keeps running the old code. `touch -h mods/spaces-tree/main.js` (the link itself) reloads it.
- **The chevron must act on mouse-down.** The space row selects on mouse-up and starts reordering on mouse-down. A plain `on_click` on the button would still let the row see the press.
- **Key hover by space and session, not session alone.** Two spaces with the same folder list the same session. A hover key of only the session id made the archive button show on both rows at once.
- **Buttons on the row must act on mouse-down, both of them.** The `+` has the same constraint as the chevron: the row selects on mouse-up and starts reordering on mouse-down, so an `on_click` button would still select the space.
- **`+` on a remote space.** The local folder may not exist on the other machine, so `folder` is omitted there. Without `omp` on that machine's `PATH` the new tab's terminal exits with an error.
- **`notify-send -A` fails on Ubuntu, so the mod calls D-Bus itself.** `notify-send` 0.8.8 prints "Actions are not supported by this notifications server" although gnome-shell lists `actions` in `GetCapabilities`. `dbus-monitor` shows why: the AppArmor profile of `notify-send` is denied `GetCapabilities` (`AccessDenied`, "An AppArmor policy prevents this sender..."), so libnotify assumes no actions. A python3 process is not confined that way, so the helper can post with actions and read `ActionInvoked`. This is the same reason munza's better-alerts, which runs `notify-send -A`, does not click through on this machine.
- **Only a Shell extension can raise the window (GNOME 50, Wayland).** GNOME's focus-stealing prevention lets only gnome-shell, or an app holding an activation token it issued, raise a window; the mod API has no way to hand the token from the banner click to Herdr. Tried and dropped: (1) `window.activate_window()` from the mod raised it only some of the time, and when GNOME refused it showed a "Herdr is ready" banner instead. (2) A second `herdr-app` started with `XDG_ACTIVATION_TOKEN` did not raise it. (3) The hint `desktop-entry: herdr-app` made GNOME raise the app, but the cursor spun after each click and "Herdr is ready" still appeared. `org.gnome.Shell.Eval` is disabled, and `wmctrl`/`xdotool` do not reach Wayland windows. Activate Window By Title runs inside gnome-shell, so its `activateByWmClass` is not refused. Note that it lets any process of the same user raise any window by title or class.

## Done when

- `herdr-app check mods/spaces-tree` exits 0.
- `herdr-app status` shows no errors after `layout.switch {name: "Herdr-omp"}`.
- A space whose folder has OMP sessions shows up to 5 of them under its row, newest first, with ages on the right. A space with none looks exactly like the shipped one.
- With more than 5 sessions, `Show N more` lists them all and `Show less` returns to 5.
- Hovering a session shows the archive button; clicking it removes the row and adds `Archived 1` to the space. `Archived 1` lists it, the button now restores it, and `Back to sessions` returns.
- After a restart of the app the archived set and the expanded spaces are the same.
- Clicking the chevron on a space with sessions removes its session rows and link line and turns the chevron right. Clicking again restores them. The space is not selected and not dragged, and the state survives an app restart.
- Clicking `+` on a space opens a new tab in that same space running `omp` in the folder of the space's first terminal. The space is not selected and not dragged. The `+` shows on spaces with no sessions too.
- Leaving a list scrolled down for over a minute, with `Show N more` open, does not move it back to the top.
- Clicking a session whose agent is in the agents list (working or idle, in this space or another) shows that agent's tab and opens no new tab.
- Clicking a session no agent has open opens a new tab in that space running `omp --resume <that session's file>`.
- Dragging a space row, right-clicking it and switching spaces still work as in the shipped sidebar.
- A session title starting with `🗂️`, `🏷️`, `⌨️` or `🖥️` shows a color emoji, not a line icon.
- A space whose terminals have moved to another folder lists only sessions of the folders they are in now, not those of the folder it was created in.
- With `"toast": "desktop-toast"` in the layout root, a notification posted from a mod (`notify({ title: "a <b> & c", body: "x" })`) reaches the desktop as a call to `org.freedesktop.Notifications.Notify` with app name `Herdr` and the title unescaped (`dbus-monitor "interface='org.freedesktop.Notifications'"` shows it).
- With a notification that has an action, the helper process stays alive (`pgrep -af 'python3 -c'`) and sending `ActionInvoked(<id>, "default")` makes it run `herdr-app do <action> <args>`, then call `activateByWmClass "herdr-app"` on `org.gnome.Shell` (`dbus-monitor` shows the call; with the extension it returns `true`); it then exits. A stub `herdr-app` on `PATH` that logs its arguments shows this without touching Herdr.
- With the extension installed and Herdr behind another window, clicking a real banner switches Herdr to that agent and brings its window to the front.
- `herdr-app check mods/desktop-toast` exits 0.
