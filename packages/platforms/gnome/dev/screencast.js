// Persistent Screencast client for the headless preview (see dev/preview.sh).
//
// GNOME 50 blocks the Screenshot D-Bus API, so we capture via Screencast — but
// the shell ties a recording to the *lifetime of the D-Bus sender*. `gdbus call`
// exits the instant it returns, so the shell aborts with "Sender has vanished".
// This client holds one connection open for the whole recording instead.
//
// argv: <templateWithoutExtension> <durationSeconds>
const { Gio, GLib } = imports.gi;

const template = ARGV[0];
const dur = parseInt(ARGV[1] || "4", 10);
const bus = Gio.DBus.session;

const DEST = "org.gnome.Shell.Screencast";
const PATH = "/org/gnome/Shell/Screencast";
const IFACE = "org.gnome.Shell.Screencast";

const [ok, path] = bus
  .call_sync(DEST, PATH, IFACE, "Screencast",
    new GLib.Variant("(sa{sv})", [template, {}]),
    null, Gio.DBusCallFlags.NONE, -1, null)
  .deepUnpack();
print(`START ok=${ok} path=${path}`);
if (!ok) imports.system.exit(1);

const loop = GLib.MainLoop.new(null, false);
GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, dur, () => {
  bus.call_sync(DEST, PATH, IFACE, "StopScreencast", null, null,
    Gio.DBusCallFlags.NONE, -1, null);
  loop.quit();
  return GLib.SOURCE_REMOVE;
});
loop.run();
print(`FILE ${path}`);
