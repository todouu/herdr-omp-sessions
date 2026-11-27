// OMP sessions: the omp sessions of the shown space (or all of them), newest first.
// Click one to resume it in a new tab. Meant as a sidebar block under `spaces`.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, home, spaces, panes, run, theme, props, window, checking } from "herdr";

const MAX_ROWS = 100;
const NARROW = 120; // below this width (the sidebar's rail) nothing readable fits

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

function parse(out) {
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

const base = (path) => path.replace(/\/+$/, "").split("/").pop() || "/";

export default class OmpSessions extends View {
  init(_props, cx) {
    this.sessions = [];
    this.raw = null;
    this.loaded = false;
    this.error = null;
    this.busy = false;
    this.width = Infinity;
    // The person's last choice wins; props.scope ("all" | "space") is the first one.
    this.all = (localStorage.getItem("scope") ?? props()?.scope) === "all";
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(10000, (cx) => this.refresh(cx));
    cx.timer.every(60000, (cx) => cx.notify()); // the "5m" labels age
  }

  dir() {
    return props()?.dir ?? `${home()}/.omp/agent/sessions`;
  }

  refresh(cx) {
    if (this.busy || (this.loaded && window()?.visible === false)) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      let changed = !this.loaded;
      try {
        const r = await exec("sh", ["-c", SCAN, "sh", this.dir()]);
        if (r.code !== 0) throw new Error(r.stderr.trim() || `exit ${r.code}`);
        if (r.stdout !== this.raw) {
          this.raw = r.stdout;
          this.sessions = parse(r.stdout);
          changed = true;
        }
        if (this.error) { this.error = null; changed = true; }
      } catch (e) {
        const msg = String(e?.message ?? e);
        if (msg !== this.error) { this.error = msg; changed = true; }
      }
      this.busy = false;
      this.loaded = true;
      if (changed) cx.notify();
    });
  }

  // Sessions to list, and why the list may be empty.
  rows() {
    if (this.all) return { list: this.sessions, note: "No sessions found" };
    const sp = spaces().find((s) => s.active);
    if (!sp) return { list: [], note: "No space shown" };
    if (sp.machine) return { list: [], note: `Sessions on ${sp.machine} are not listed` };
    const tabs = new Set(sp.tabs.map((x) => x.id));
    const here = new Set(panes().filter((p) => tabs.has(p.tab) && p.cwd).map((p) => p.cwd));
    if (sp.folder) here.add(sp.folder);
    return { list: this.sessions.filter((s) => here.has(s.cwd)), note: "No sessions in this space's folder" };
  }

  open(s) {
    run("tab.new", { name: s.title, folder: s.cwd, argv: ["omp", "--resume", s.path] });
  }

  row(s, t) {
    const meta = this.all ? `${ago(s.mtime)} · ${base(s.cwd)}` : ago(s.mtime);
    return v_flex()
      .id(`omp-${s.id}`)
      .flex_none()
      .px(8)
      .py(5)
      .rounded(8)
      .cursor_pointer()
      .hover((x) => x.bg(t.hover))
      .tooltip(s.cwd)
      .on_click(() => this.open(s))
      .child(div().truncate().text_color(t.foreground).child(s.title))
      .child(div().truncate().text_size(11.5).text_color(t.dim).child(meta));
  }

  render() {
    const t = theme();
    const root = v_flex()
      .id("omp-sessions")
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .text_size(13)
      .on_size_change((size, cx) => {
        if (size.width !== this.width) { this.width = size.width; cx.notify(); }
      });
    if (this.width < NARROW) return root;

    const { list, note } = this.rows();
    const shown = list.slice(0, MAX_ROWS);
    const body = this.error
      ? [div().px(8).py(6).text_size(12).text_color(t.blocked).child(this.error)]
      : !this.loaded
        ? [div().px(8).py(6).text_size(12).text_color(t.dim).child("Loading…")]
        : shown.length
          ? shown.map((s) => this.row(s, t))
          : [div().px(8).py(6).text_size(12).text_color(t.dim).child(note)];

    return root
      .child(
        h_flex().h(31).flex_none().pl(16).pr(10).items_center().justify_between().text_size(11.5).text_color(t.dim)
          .child("OMP sessions")
          .child(
            div().id("omp-scope").px(6).py(2).rounded(4).cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => {
                this.all = !this.all;
                localStorage.setItem("scope", this.all ? "all" : "space");
                cx.notify();
              })
              .child(this.all ? "All" : "This space"),
          ),
      )
      .child(v_flex().flex_1().min_h(0).px(8).pb(14).overflow_y_scrollbar().mode("always").children(body));
  }
}
