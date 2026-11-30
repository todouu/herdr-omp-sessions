# Herdr omp

A Herdr layout whose Spaces sidebar is a tree. Under each space sit its [OMP](https://github.com/can1357/oh-my-pi) sessions, newest first. Five show by default and the rest fold behind "Show N more". Hover a session to archive it, click one to go to its agent, or to resume it in a new tab of that space when no agent has it open.

![Herdr omp](preview.png)

## Install

Paste this into your agent running in Herdr:

```
Read ~/.config/herdr-app/AGENTS.md, then add this layout: https://github.com/todouu/herdr-omp-sessions
```

The agent copies `mods/spaces-tree/`, `mods/desktop-toast/` and `layouts/Herdr-omp.json` into `~/.config/herdr-app/`, runs `herdr-app check`, and switches to the layout. Your own layout stays as it was; `ctrl-shift-l` switches back, and deleting the copied items removes it.

### By hand

```sh
git clone https://github.com/todouu/herdr-omp-sessions
cd herdr-omp-sessions
cp -r mods/spaces-tree mods/desktop-toast ~/.config/herdr-app/mods/
cp layouts/Herdr-omp.json ~/.config/herdr-app/layouts/
herdr-app check ~/.config/herdr-app/mods/spaces-tree
herdr-app check ~/.config/herdr-app/mods/desktop-toast
herdr-app do layout.switch '{"name":"Herdr-omp"}'
```

## What it does

- **Session tree.** A session belongs to a space when its working folder equals the live folder of one of the space's terminals (the folder the space was made in counts only while no terminal reports one).
- **Fold.** Five sessions per space, `Show N more` / `Show less` for the rest. The chevron at the right end of a space row hides all of that space's sessions.
- **Archive.** Hover a session and click the archive button. `Archived N` lists them, where the same button restores. Archiving only hides the session in the sidebar; the session file is never touched.
- **New agent.** The `+` on a space row starts a new `omp` tab in that space, in the folder its first terminal is in.
- **Resume.** Clicking a session shows the agent that already has it open, in any space, if the agents list has one. Otherwise it runs `omp --resume <file>` in a new tab of that space.
- **Color emoji.** Titles start with an emoji; they are drawn from 64 bundled PNGs because Herdr's text renderer shows many of them (☸️ 🗂️ 🖥️) as line icons.
- **System notifications.** Herdr's notifications (an agent needs you or finished) go to the desktop's notification center instead of the in-window toast. Clicking one runs its action, so Herdr switches to that agent. To also bring the Herdr window to the front, install the GNOME Shell extension [Activate Window By Title](https://github.com/lucaswerkmeister/activate-window-by-title); without it GNOME on Wayland keeps the window where it is. If the notification can't be posted, the in-window toast is used as before.

## Requirements

- Herdr app (built against the shipped `spaces` mod 0.1.18).
- `omp` on `PATH`, with sessions under `~/.omp/agent/sessions/<project>/*.jsonl`. To start something else (a wrapper that injects keys, say), see "Another command" below.
- `sh`, `find`, `stat`, `head` (the mod scans session files through them every 10 s).
- `python3` with `gi` (python3-gi) and a notification daemon for system notifications, plus `notify-send` as a reminder-only fallback. Without them the notification is shown in the window as before. Tried on GNOME 50 only.
- Optional: the GNOME Shell extension Activate Window By Title, so a click on a notification brings Herdr to the front. A new extension loads after you log out and back in on Wayland. It lets any of your programs raise a window by title or class over D-Bus.

## Another command

`+` and Resume start `omp`. To start a wrapper instead, set the `agent` prop on the `spaces` block of `~/.config/herdr-app/layouts/Herdr-omp.json`:

```json
"content": { "mod": "spaces-tree", "props": { "agent": "o" } }
```

The value is one executable name or path (no arguments). The mod adds its own: `--resume <file>` for a session, nothing for `+`. The wrapper must pass its arguments through (`exec omp "$@"`) and be on herdr-core's `PATH`; use an absolute path otherwise.

## System notifications off

`desktop-toast` is chosen by the `"toast": "desktop-toast"` line in the root of `~/.config/herdr-app/layouts/Herdr-omp.json`. Delete that line to get Herdr's own in-window notifications back.

## Notes

- Sessions of spaces on another machine are not listed; their files are not on this disk.
- Archive state lives in the mod's `localStorage` and is global per session, not per space.
- `spaces-tree` is a clone of Herdr's `spaces` mod and is not updated when Herdr updates its own.
- Full build brief for another agent: [RECIPE.md](RECIPE.md).
