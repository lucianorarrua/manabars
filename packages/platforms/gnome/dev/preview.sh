#!/usr/bin/env bash
# Render the installed ManaBars extension to a PNG on GNOME Shell 50.
#
# GNOME 50 dropped the old nested-window mode (`--nested`), so there is no way to
# pop the shell into a window you can watch live. Instead we run a *headless*
# shell driving a virtual monitor — it loads and runs the extension exactly like
# a real session — and capture what it renders. The Screenshot D-Bus API is
# blocked in GNOME 50, so we record a few seconds via Screencast (dev/screencast.js
# keeps the D-Bus sender alive) and pull one frame out with GStreamer.
#
# Prereqs: build + install the extension first (see the README "Build" section):
#   pnpm --filter @manabars/gnome build
#   ln -sfn "$PWD/dist-ext" ~/.local/share/gnome-shell/extensions/manabars@lucianorarrua.github.io
#
# Usage:
#   pnpm --filter @manabars/gnome preview            # → manabars.png in cwd
#   OUT=/tmp/x.png SECS=6 pnpm --filter @manabars/gnome preview
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="${OUT:-$PWD/manabars.png}"
SECS="${SECS:-4}"
UUID="manabars@lucianorarrua.github.io"

for bin in dbus-run-session gnome-shell gjs gst-launch-1.0 gdbus; do
  command -v "$bin" >/dev/null || { echo "✗ missing '$bin' — install it and retry" >&2; exit 1; }
done

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "● launching headless shell (1400x900) …" >&2
dbus-run-session -- bash -c '
  set -e
  # A shell killed mid-run leaves this guard file, which silently disables every
  # extension (safe mode) on the next launch. Clear it so ours actually loads.
  rm -f "$XDG_RUNTIME_DIR/gnome-shell-disable-extensions"
  gnome-shell --headless --virtual-monitor 1400x900 >/dev/null 2>&1 &
  SP=$!
  for i in $(seq 1 30); do
    sleep 1
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
      --method org.freedesktop.DBus.Properties.Get org.gnome.Shell ShellVersion >/dev/null 2>&1 && break
  done
  sleep 4  # let the extension enable + run its first poll
  info=$(gdbus call --session --dest org.gnome.Shell.Extensions \
    --object-path /org/gnome/Shell/Extensions \
    --method org.gnome.Shell.Extensions.GetExtensionInfo "'"$UUID"'" 2>&1 \
    | tr "," "\n" | grep -E "state|error" | tr -d "\n")
  echo "● extension:${info}" >&2
  gjs "'"$HERE"'/screencast.js" "'"$TMP"'/cap" "'"$SECS"'" >&2
  kill $SP 2>/dev/null || true
'

echo "● extracting frame → $OUT" >&2
gst-launch-1.0 -q filesrc location="$TMP/cap.mp4" ! decodebin ! videoconvert \
  ! pngenc snapshot=true ! filesink location="$OUT"
echo "✓ wrote $OUT"
