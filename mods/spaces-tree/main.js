// Workspace spaces: stable colored avatars, worktrees under their checkout,
// grouped by machine when more than one is known. After a space's name, the repo
// its first terminal is in now, only where unusual: branch, ahead/behind. Agent state lives in the agents list, not here. Click to
// switch, right-click for its menu, drag to reorder.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, machines, panes, agents, run, openOverlay, exec, hc, theme, shared, setShared, watchFolder, window, layout, home, appHome, checking, props } from "herdr";
import { readdir } from "fs/promises";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const rowHeight = ({ tree }) => (tree ? 28 : 30);
const RAIL_CELL = 32;
// A space's name and its git tail never shrink below this, so a short one ("api")
// stays readable instead of turning into an ellipsis next to a long branch.
const SIDE_MIN = 48;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (two git runs each). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

// What a stored color name looks like on an avatar (the same in every mod
// that draws space avatars): one strong color per hue, light and dark alike.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

// Keep the whole leading emoji in the avatar (same rule in spaces and picker).
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;
function spaceAvatar(name) {
  return EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?");
}

// A space speaks up only when something in it needs you.
export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(t, status) {
  return t[status] ?? t.unknown;
}

// OMP sessions listed under each space (see withSessions).
const VISIBLE = 5; // sessions shown per space before "Show N more"

// One line per session file: "==>\t<mtime>\t<path>", then its first two lines
// (the title record, then the session record). Directly under each project folder only:
// deeper folders hold sub-agent sessions.
const SCAN = String.raw`
d="\${1:-$HOME/.omp/agent/sessions}"
[ -d "$d" ] || exit 0
find "$d" -mindepth 2 -maxdepth 2 -name '*.jsonl' -type f -exec sh -c '
for f; do
  m=$(stat -c %Y -- "$f" 2>/dev/null || stat -f %m -- "$f" 2>/dev/null)
  printf "==>\t%s\t%s\n" "$m" "$f"
  head -n 2 -- "$f"
done' sh {} +
`.replace("\\$", "$");

function parseSessions(out) {
  const list = [];
  let cur = null;
  for (const line of out.split("\n")) {
    if (line.startsWith("==>\t")) {
      const rest = line.slice(4);
      const i = rest.indexOf("\t");
      cur = { mtime: Number(rest.slice(0, i)) || 0, path: rest.slice(i + 1), id: null, cwd: null, title: null };
      list.push(cur);
    } else if (cur && line.startsWith("{")) {
      let rec;
      try { rec = JSON.parse(line); } catch { continue; }
      if (rec.type === "title" && typeof rec.title === "string") cur.title = rec.title.trim();
      else if (rec.type === "session") { cur.id = rec.id; cur.cwd = rec.cwd; }
    }
  }
  return list
    .filter((s) => s.id && s.cwd)
    .map((s) => ({ ...s, title: s.title || `Untitled · ${String(s.id).slice(0, 8)}` }))
    .sort((a, b) => b.mtime - a.mtime);
}

function ago(sec) {
  const d = Math.max(0, Date.now() / 1000 - sec);
  if (d < 60) return "now";
  if (d < 3600) return `${Math.floor(d / 60)}m`;
  if (d < 86400) return `${Math.floor(d / 3600)}h`;
  if (d < 86400 * 30) return `${Math.floor(d / 86400)}d`;
  return `${Math.floor(d / 86400 / 30)}mo`;
}

const load = (key) => {
  try { return new Set(JSON.parse(localStorage.getItem(key) ?? "[]")); } catch { return new Set(); }
};

// The program a session's resume and a space's + start: the block's `agent` prop (a layout's
// `"props": {"agent": "o"}`), else omp. One executable name or path; its arguments are added here.
const agent = () => {
  const a = props()?.agent;
  return typeof a === "string" && a.trim() ? a.trim() : "omp";
};

// Prints the Herdr terminal (HC_TERMINAL_ID) of every running omp that has the session file $1
// open or was started with it (`--resume <file>`), so a click can show that agent instead of
// resuming the session a second time. A wrapper that `exec`s omp keeps the name omp. /proc fd links
// are already real paths; $1 may go through a symlinked sessions folder, so it is resolved first.
const FIND = String.raw`
want=$(readlink -f "$1") || exit 0
for p in $(pgrep -x omp); do
  hit=
  for a in $(tr '\0' '\n' < /proc/$p/cmdline 2>/dev/null); do
    [ "$(readlink -f "$a" 2>/dev/null)" = "$want" ] && hit=1 && break
  done
  if [ -z "$hit" ]; then
    for f in /proc/$p/fd/*; do
      [ "$(readlink "$f" 2>/dev/null)" = "$want" ] && hit=1 && break
    done
  fi
  [ -n "$hit" ] && tr '\0' '\n' < /proc/$p/environ | sed -n 's/^HC_TERMINAL_ID=//p'
done`;

// An agent in the agents list showing this session: omp sets its terminal title to the session
// title behind a status glyph ("π 🗂️ HERDR: ..."), in the session's folder. omp does not keep the
// session file open between writes, so FIND misses idle agents; this catches them. Several sessions
// can share a title and folder (resumed or forked ones), so only the newest of them counts: the
// running agent writes its own file last. Same space first.
function listedAgent(w, s, sessions) {
  const newest = sessions.find((x) => x.title === s.title && x.cwd === s.cwd);
  if (newest && newest.path !== s.path) return null;
  const cwd = new Map(panes().map((p) => [p.terminal, p.cwd]));
  const hits = agents().filter((a) => {
    const t = (a.title ?? "").trim();
    return (t === s.title || t.endsWith(` ${s.title}`)) && cwd.get(a.address) === s.cwd;
  });
  return (hits.find((a) => a.space === w.id) ?? hits[0])?.address ?? null;
}

export default class Spaces extends View {
  init(_props, cx) {
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Map(); // local repos' pending folder watches
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.scroll = ScrollHandle.new(); // the list's position: the active space is brought into view through it
    this.activeAt = -1; // the active space's place among the list's children (headers and rows), -1 when not drawn
    this.machines = [];
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    this.sessions = []; // every omp session on disk, newest first
    this.sessionsRaw = null;
    this.scanning = false;
    this.scanned = false;
    this.hovered = null; // the session row under the pointer: its archive button shows
    this.archived = load("sessions.archived"); // session ids hidden from the lists
    this.expanded = load("sessions.expanded"); // space ids showing every session, not just VISIBLE
    this.showArchived = load("sessions.showArchived"); // space ids listing their archived sessions
    // Color emoji bitmaps shipped in ./emoji (<codepoints>.png). Listed once; a title's emoji without a file stays text.
    this.emojiFiles = new Set();
    cx.spawn(async (cx) => {
      try { this.emojiFiles = new Set(await readdir(`${appHome()}/mods/spaces-tree/emoji`)); } catch { return; }
      cx.notify();
    });
    this.hidden = load("sessions.hidden"); // space ids whose sessions are fully folded away
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => this.refreshMachines(cx));
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
    if (!checking()) {
      this.refreshSessions(cx);
      cx.timer.every(10000, (cx) => this.refreshSessions(cx));
      cx.timer.every(60000, (cx) => cx.notify()); // the "5m" labels age
    }
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now)) cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && !this.folded.has(JSON.parse(k)[0]) && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repoName(repo);
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w) {
    // A popup is as tall as its items; height is only the most.
    openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: w.id } } });
  }

  orderingDue(now) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => machines().some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  ordered() {
    const sp = spaces(), ps = panes();
    const ready = (w) => this.shown.has(w.id) || where(w, ps) in this.git || Date.now() - (this.born[w.id] ??= Date.now()) > 1500;
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);
    const list = sp.map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null }));
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: null });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      const kids = list.filter((k) => nested(k) && k.g.repo === r.g.repo);
      kids.forEach((k, n) => out.push({ ...k, tree: n === kids.length - 1 ? "└─" : "├─" }));
    }
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const order = sp.map(w => w.id);
    const target = out.map(r => r.w.id);
    const key = JSON.stringify([order, target, machines()]);
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(Date.now())) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < out.length; i++) {
        const from = order.indexOf(out[i].w.id);
        if (from === i) continue;
        run("space.move", { id: out[i].w.id, index: i + 1 });
        moved.add(out[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return out.filter(r => this.shown.has(r.w.id));
  }

  refreshSessions(cx) {
    if (this.scanning || (this.scanned && window()?.visible === false)) return;
    this.scanning = true;
    cx.spawn(async (cx) => {
      let changed = false;
      try {
        const r = await exec("sh", ["-c", SCAN, "sh", `${home()}/.omp/agent/sessions`]);
        if (r.code !== 0) throw new Error(r.stderr.trim() || `exit ${r.code}`);
        if (r.stdout !== this.sessionsRaw) {
          this.sessionsRaw = r.stdout;
          this.sessions = parseSessions(r.stdout);
          changed = true;
        }
      } catch (e) {
        console.log(`omp sessions scan failed: ${e?.message ?? e}`);
      }
      this.scanning = false;
      this.scanned = true;
      if (changed) cx.notify();
    });
  }

  // Sessions started in a folder this space's terminals are in now. The folder the space was made in
  // counts only while it has no terminal with a known folder: it goes stale once the terminals cd elsewhere.
  // Spaces on another machine list none: their sessions are not on this disk.
  sessionsOf(w, ps) {
    if (w.machine) return [];
    const tabs = new Set(w.tabs.map((x) => x.id));
    const here = new Set(ps.filter((p) => tabs.has(p.tab) && p.cwd).map((p) => p.cwd));
    if (!here.size && w.folder) here.add(w.folder);
    return this.sessions.filter((s) => here.has(s.cwd));
  }

  flip(key, set, id, cx) {
    set.has(id) ? set.delete(id) : set.add(id);
    localStorage.setItem(key, JSON.stringify([...set]));
    cx.notify();
  }

  // A title's leading emoji is drawn from a bundled color PNG. As text, an emoji written as symbol + VS16
  // (\u2638\uFE0F, \u2328\uFE0F, \u{1F5A5}\uFE0F) falls back to a monochrome symbol font and shows as a line icon.
  // An emoji without a file is drawn as text.
  sessionTitle(title, color) {
    const emoji = EMOJI.exec(title)?.[0];
    if (!emoji) return div().flex_1().min_w(0).truncate().text_color(color).child(title);
    const name = [...emoji].map((c) => c.codePointAt(0)).filter((c) => c !== 0xfe0f).map((c) => c.toString(16)).join("-") + ".png";
    const icon = this.emojiFiles.has(name)
      ? image(`mods/spaces-tree/emoji/${name}`).size(14).flex_none()
      : div().flex_none().child(emoji);
    return h_flex().flex_1().min_w(0).gap(5).items_center()
      .child(icon)
      .child(div().flex_1().min_w(0).truncate().text_color(color).child(title.slice(emoji.length).trimStart()));
  }

  // Shows the agent already showing this session if there is one (any space): first the omp that
  // has its file, else one in the agents list with its title and folder. Else resumes it in a new
  // tab of this space.
  openSession(w, s, cx) {
    cx.spawn(async () => {
      let terminal = null;
      try {
        const r = await exec("sh", ["-c", FIND, "sh", s.path]);
        const live = new Set(agents().map((a) => a.address));
        if (r.code === 0) terminal = r.stdout.split("\n").map((x) => x.trim()).find((x) => live.has(x)) ?? null;
      } catch {}
      terminal ??= listedAgent(w, s, this.sessions);
      if (terminal) run("agent.focus", { terminal });
      else run("tab.new", { space: w.id, name: s.title, folder: s.cwd, argv: [agent(), "--resume", s.path] });
    });
  }

  sessionRow(w, s, restore, indent, t) {
    const key = `${w.id}:${s.id}`; // the same session can sit under two spaces that share a folder
    const hot = this.hovered === key;
    return h_flex()
      .id(`sess-${w.id}-${s.id}`)
      .h(24)
      .flex_none()
      .pl(indent)
      .pr(8)
      .gap(6)
      .items_center()
      .rounded(6)
      .text_size(12)
      .cursor_pointer()
      .hover((x) => x.bg(t.hover))
      .tooltip(s.cwd)
      .on_hover((over, cx) => {
        if (over) this.hovered = key;
        else if (this.hovered === key) this.hovered = null;
        cx.notify();
      })
      .on_click((_e, cx) => this.openSession(w, s, cx))
      .child(this.sessionTitle(s.title, restore ? t.dim : t.muted))
      .child(hot
        ? div().id(`sess-arch-${w.id}-${s.id}`).flex_none().size(18).flex().items_center().justify_center().rounded(4)
            .text_color(t.muted).hover((x) => x.bg(t.raised).text_color(t.foreground))
            .tooltip(restore ? "Restore" : "Archive")
            .on_click((_e, cx) => { cx.stop_propagation(); this.flip("sessions.archived", this.archived, s.id, cx); })
            .child(svg("mods/workspace-chrome/archive.svg").size(12))
        : div().flex_none().text_size(11).text_color(t.dim).child(ago(s.mtime)));
  }

  // The + left of the chevron: starts an omp agent as a new tab of that space, in the folder the space is in now.
  // Like the chevron it acts on press and stops it, so the row never selects or starts a drag.
  newButton(w, ps, t) {
    return div().id(`space-agent-${w.id}`).flex_none().size(20).flex().items_center().justify_center().rounded(4)
      .text_color(t.dim).hover((x) => x.bg(t.raised).text_color(t.foreground))
      .tooltip("New agent in this space")
      .on_mouse_down("left", (_e, cx) => {
        cx.stop_propagation();
        const folder = w.machine ? null : place(w, ps);
        run("tab.new", { space: w.id, ...(folder ? { folder } : {}), argv: [agent()] });
      })
      .child(svg("mods/workspace-chrome/plus.svg").size(12));
  }

  // The chevron at the right end of a space row: folds that space's sessions away, or brings them back.
  // It acts on press and stops it, so the row's own press (select, drag to reorder) never sees it.
  foldButton(w, folded, t) {
    return div().id(`sess-fold-${w.id}`).flex_none().size(20).flex().items_center().justify_center().rounded(4)
      .text_color(t.dim).hover((x) => x.bg(t.raised).text_color(t.foreground))
      .tooltip(folded ? "Show sessions" : "Hide sessions")
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.flip("sessions.hidden", this.hidden, w.id, cx); })
      .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11));
  }

  // A space row with its omp sessions below it: VISIBLE newest, the rest behind "Show N more",
  // archived ones behind "Archived N". One child, so the list's scroll indexes stay per space.
  withSessions(r, ps, t) {
    const { w, tree } = r;
    const all = this.sessionsOf(w, ps);
    const add = this.newButton(w, ps, t);
    if (!all.length) return this.row(r, t, add);
    const folded = this.hidden.has(w.id);
    const row = this.row(r, t, h_flex().flex_none().gap(2).items_center().child(add).child(this.foldButton(w, folded, t)));
    if (folded) return row;
    const gone = all.filter((s) => this.archived.has(s.id)).length;
    const archivedView = this.showArchived.has(w.id) && gone > 0;
    const list = all.filter((s) => this.archived.has(s.id) === archivedView);
    const open = this.expanded.has(w.id);
    const shown = open || archivedView ? list : list.slice(0, VISIBLE);
    const indent = tree ? 52 : 35;
    const link = (id, label, fn) => div().id(`${id}-${w.id}`).px(6).py(1).rounded(4).text_size(11).text_color(t.dim)
      .cursor_pointer().hover((x) => x.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => fn(cx)).child(label);
    const links = [];
    if (!archivedView && list.length > VISIBLE) {
      links.push(link("sess-more", open ? "Show less" : `Show ${list.length - VISIBLE} more`,
        (cx) => this.flip("sessions.expanded", this.expanded, w.id, cx)));
    }
    if (gone > 0) {
      links.push(link("sess-arch", archivedView ? "Back to sessions" : `Archived ${gone}`,
        (cx) => this.flip("sessions.showArchived", this.showArchived, w.id, cx)));
    }
    return v_flex().flex_none().pb(2)
      .child(row)
      .children(shown.map((s) => this.sessionRow(w, s, archivedView, indent, t)))
      .when(links.length > 0, (el) => el.child(h_flex().h(22).flex_none().pl(indent - 6).gap(4).items_center().children(links)));
  }

  // The rows, under a header per machine once one isn't this computer.
  grouped(t, collapsed) {
    const rows = this.ordered();
    const ps = panes();
    const draw = (r) => (collapsed ? this.compact(r, t) : this.withSessions(r, ps, t));
    // Where the active space's row lands among the children this returns: the list scrolls by its direct
    // children, and machine headers, login notes and loading rows count too.
    this.activeAt = -1;
    let before = 0;
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const loading = m => {
      const layout = machines().find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || spaces().some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (!remote.length) {
      if (loading(null) && !rows.length) return [loadingRow(null)];
      this.activeAt = rows.findIndex(r => r.w.active);
      return rows.map(draw);
    }
    const machineNames = [null, ...remote];
    return machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const head = h_flex().id(`machine-${m ?? "local"}`).h(26).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(6).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
          folded ? this.folded.delete(m) : this.folded.add(m);
          localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
      if (!collapsed && rebuilt) { before += 1; return [head]; }
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      const items = [cell(head), ...guidance, ...(folded ? [] : mine.length ? mine.map(draw) : [loading(m) ? loadingRow(m) : cell(empty)])];
      const first = folded ? -1 : mine.findIndex(r => r.w.active);
      if (first >= 0) this.activeAt = before + 1 + guidance.length + first;
      before += items.length;
      return items;
    });
  }

  // Only what's unusual, after the name: "herdr \u00b7 spike \u21912 \u21931". The repo or
  // branch goes when the name already says it (a worktree is named after its branch),
  // and master/main go: nearly every space is on one. When the row is full, it
  // and the name both start from their text's width and give way in proportion.
  gitTail(g, tree, name, t) {
    const raw = g.branch ?? "detached";
    const fullName = name.toLowerCase();
    const emoji = EMOJI.exec(name)?.[0];
    const label = emoji ? name.slice(emoji.length).trim().toLowerCase() : fullName;
    const same = (a) => {
      const text = a.toLowerCase();
      return text === fullName || text === label;
    };
    const branch = same(raw) || raw === "master" || raw === "main" ? "" : raw;
    const repo = tree || same(g.name) ? "" : g.name;
    const where = [repo, branch].filter(Boolean).join(" \u00b7 ");
    return h_flex()
      .flex_auto()
      .min_w(where ? SIDE_MIN : 0)
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(11.5)
      .text_color(t.dim)
      .when(Boolean(where), (el) => el.child(div().min_w(0).truncate().child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`\u2193${g.behind}`)));
  }

  row({ w, i, g, tree }, t, tail = null) {
    const on = w.active;
    const fromIndex = this.pressed === null ? -1 : spaces().findIndex(s => s.id === this.pressed);
    const colors = shared("space.colors") ?? {};
    const color = colors[w.id] ?? "ansi6";
    const fill = color.startsWith("#") ? color : (MARK[color] ?? t[color]);
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .px(8)
      .h(rowHeight({ tree }))
      .flex_none()
      .justify_center()
      .rounded(8)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((_e, cx) => {
        const source = spaces().find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.pressed !== null && this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === w.id && from !== w.id) {
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === w.id) run("space.select", { id: w.id });
        cx.notify();
      })
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          .when(!tree, el => el.child(h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").child(spaceAvatar(w.name))))
          .child(div().flex_initial().min_w(SIDE_MIN).truncate().text_color(t.foreground).child(w.name))
          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1())
          .when(Boolean(tail), (el) => el.child(tail)),
      );
  }

  compact({ w, i }, t) {
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: w.id }))
      .child(div().text_color(w.active ? t.foreground : t.muted).child(String(i + 1)))
      .child(div().absolute().right(5).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  render() {
    const t = theme();
    const collapsed = narrow();
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    const ids = new Set(sp.map(p => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    const list = this.grouped(t, collapsed);
    // Bring the active space into view when it, or its place in the list, changes; a row already in view stays put.
    const active = sp.find(p => p.active)?.id;
    if (active !== this.revealed || this.activeAt !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0) this.scroll.scroll_to_item(this.activeAt);
    }
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .child(h_flex().h(31).pl(16).pr(10).items_center().justify_between().text_size(11.5).text_color(t.dim)
        .when(collapsed, el => el.pl(0).pr(0).justify_center())
        .when(!collapsed, el => el.child("Spaces"))
        .child(div().id("space-new").size(26).flex_none().flex().items_center().justify_center().rounded(6).hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => run("space.new")).child(svg("mods/workspace-chrome/plus.svg").size(14))))
      .child(v_flex().id("space-list").flex_1().min_h(0).px(collapsed ? 0 : 8).pb(14).overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        // A block above (another mod's) growing, or the window resizing, shrinks this list and can push the active space out.
        // Only a real size change re-reveals: the handler also reports the initial size, and a re-render must not scroll.
        .on_size_change((size, cx) => {
          const last = this.listSize;
          this.listSize = size;
          if (last && (last.width !== size.width || last.height !== size.height) && this.activeAt >= 0) {
            this.scroll.scroll_to_item(this.activeAt);
            cx.notify();
          }
        })
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; cx.notify(); })
        .children(list));
  }
}
