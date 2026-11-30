// Notifications in the desktop's own notification center (notify-send), not only inside the window.
// Chosen with the layout root's `"toast": "desktop-toast"`. Clicking the banner runs the notification's
// action (e.g. go to the agent), like the shipped toast. If notify-send can't run, the notification is
// drawn inside the window as the shipped toast does.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, props, closeOverlay, run, theme, appHome, checking } from "herdr";

const URGENCY = { error: "critical", warning: "normal", success: "normal", info: "normal" };
const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };
const SHOW_MS = 8000;

// GNOME renders the body as markup (a literal < or & would swallow text), but the title is plain text.
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export default class DesktopToast extends View {
  init(_props, cx) {
    this.fallback = false;
    if (checking()) return;
    const p = props() ?? {};
    const args = ["-a", "Herdr", "-u", URGENCY[p.level] ?? "normal", "-t", String(p.level === "error" ? SHOW_MS * 2 : SHOW_MS)];
    if (typeof p.icon === "string" && p.icon) args.push("-i", p.icon.startsWith("/") ? p.icon : `${appHome()}/${p.icon}`);
    // With an action, notify-send waits for the banner to close and prints the action's name if it was clicked.
    if (p.action?.name) args.push("-A", "default=Open", "--wait");
    args.push("--", String(p.title ?? ""), esc(p.body));
    cx.spawn(async (cx) => {
      try {
        const r = await exec("notify-send", args, { timeout: 600000 });
        if (r.code !== 0) throw new Error(r.stderr.trim() || `exit ${r.code}`);
        if (p.action?.name && r.stdout.trim() === "default") run(p.action.name, p.action.args ?? {});
        closeOverlay(p.overlay);
      } catch (e) {
        console.log(`desktop-toast: notify-send failed, showing in the window: ${e?.message ?? e}`);
        this.fallback = true;
        cx.notify();
      }
    });
  }

  render() {
    if (!this.fallback) return div().size_full();
    const t = theme();
    const p = props() ?? {};
    return h_flex().id("toast").size_full().px(18).gap(12).items_center().bg(t.popover).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => {
        if (p.action?.name) run(p.action.name, p.action.args ?? {});
        closeOverlay(p.overlay);
      })
      .child(p.icon ? image(p.icon).w(18).h(18).flex_none() : div().size(8).rounded(4).flex_none().bg(t[DOT[p.level] ?? "accent"]))
      .child(v_flex().flex_1().overflow_hidden()
        .child(div().truncate().font_semibold().text_size(13).text_color(t.foreground).child(String(p.title ?? "").split("\n", 1)[0]))
        .when(Boolean(p.body), (el) => el.child(div().truncate().text_size(12).text_color(t.muted).child(String(p.body).split("\n", 1)[0]))));
  }
}
