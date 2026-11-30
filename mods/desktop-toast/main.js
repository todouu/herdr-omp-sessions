// Notifications in the desktop's own notification center, not only inside the window.
// Chosen with the layout root's `"toast": "desktop-toast"`. Clicking the banner runs the notification's
// action (e.g. go to the agent), the way munza's better-alerts does: a detached helper waits for the click
// and runs `herdr-app do <action>` itself, so the toast overlay closes at once. The helper is python3 + gi
// calling org.freedesktop.Notifications.Notify directly, because on Ubuntu AppArmor stops notify-send from
// reading the server's capabilities and `notify-send -A` then prints "Actions are not supported" (see
// RECIPE.md, "Watch out"). Without python3 + gi it falls back to a plain notify-send reminder, and if that
// fails too the notification is drawn inside the window as the shipped `toast` does.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, props, closeOverlay, run, theme, appHome, checking } from "herdr";

const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };
const SHOW_MS = 8000;
// How long the helper waits for a click on a banner that has gone to the notification list.
const WAIT_S = 1800;

// GNOME renders the body as markup (a literal < or & would swallow text), but the title is plain text.
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// argv: title, body, icon, urgency (1 normal, 2 critical), timeout ms, action name ("" for none),
// action args as JSON. The parent posts the notification and exits 0 (or 1 with the reason on stderr);
// the forked child, detached from the pipes exec reads, waits for a click on "default" and runs
// `herdr-app do <action> <args>`. It then asks the GNOME Shell extension "Activate Window By Title"
// to raise the herdr-app window; without the extension that call fails and is ignored (the window
// stays where it is, because GNOME on Wayland refuses an app raising itself). It quits when the
// notification closes or after WAIT_S seconds.
const NOTIFY = String.raw`
import os, subprocess, sys
title, body, icon, urgency, timeout, name, args = sys.argv[1:8]
r, w = os.pipe()
if os.fork():
    os.close(w)
    err = os.read(r, 65536).decode(errors="replace")
    sys.stderr.write(err)
    sys.exit(1 if err else 0)
os.close(r)
os.setsid()
null = os.open(os.devnull, os.O_RDWR)
for fd in (0, 1, 2):
    os.dup2(null, fd)
try:
    from gi.repository import Gio, GLib
    bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
    loop = GLib.MainLoop()
    state = {"id": 0}
    def on_signal(conn, sender, path, iface, signal, params, data):
        v = params.unpack()
        if v[0] != state["id"]:
            return
        if signal == "ActionInvoked":
            if name and v[1] == "default":
                subprocess.run(["herdr-app", "do", name, args])
                try:
                    bus.call_sync("org.gnome.Shell", "/de/lucaswerkmeister/ActivateWindowByTitle", "de.lucaswerkmeister.ActivateWindowByTitle",
                        "activateByWmClass", GLib.Variant("(s)", ("herdr-app",)), GLib.VariantType("(b)"), Gio.DBusCallFlags.NONE, 2000, None)
                except Exception:
                    pass
            loop.quit()
        elif signal == "NotificationClosed":
            loop.quit()
    bus.signal_subscribe(None, "org.freedesktop.Notifications", None, "/org/freedesktop/Notifications", None, Gio.DBusSignalFlags.NONE, on_signal, None)
    actions = ["default", "Open"] if name else []
    hints = {"urgency": GLib.Variant("y", int(urgency))}
    res = bus.call_sync("org.freedesktop.Notifications", "/org/freedesktop/Notifications", "org.freedesktop.Notifications", "Notify",
        GLib.Variant("(susssasa{sv}i)", ("Herdr", 0, icon, title, body, actions, hints, int(timeout))),
        GLib.VariantType("(u)"), Gio.DBusCallFlags.NONE, -1, None)
    state["id"] = res.unpack()[0]
except Exception as e:
    os.write(w, str(e).encode())
    os._exit(1)
os.close(w)
if name:
    GLib.timeout_add_seconds(${WAIT_S}, loop.quit)
    loop.run()
`;

export default class DesktopToast extends View {
  init(_props, cx) {
    this.fallback = false;
    if (checking()) return;
    const p = props() ?? {};
    const level = p.level === "error" ? "error" : "normal";
    const timeout = String(level === "error" ? SHOW_MS * 2 : SHOW_MS);
    const title = String(p.title ?? "");
    const body = esc(p.body);
    const action = p.action?.name ? String(p.action.name) : "";
    const icon = typeof p.icon === "string" && p.icon ? (p.icon.startsWith("/") ? p.icon : `${appHome()}/${p.icon}`) : "";
    cx.spawn(async (cx) => {
      try {
        const args = ["-c", NOTIFY, title, body, icon || "herdr-app", level === "error" ? "2" : "1", timeout, action, JSON.stringify(p.action?.args ?? {})];
        const r = await exec("python3", args);
        if (r.code !== 0) throw new Error(r.stderr.trim() || `exit ${r.code}`);
        closeOverlay(p.overlay);
        return;
      } catch (e) {
        console.log(`desktop-toast: python3 notifier failed, trying notify-send: ${e?.message ?? e}`);
      }
      try {
        const args = ["-a", "Herdr", "-u", level === "error" ? "critical" : "normal", "-t", timeout];
        if (icon) args.push("-i", icon);
        args.push("--", title, body);
        const r = await exec("notify-send", args);
        if (r.code !== 0) throw new Error(r.stderr.trim() || `exit ${r.code}`);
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
