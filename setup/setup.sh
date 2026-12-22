#!/bin/bash
# Hollow Setup: installs everything Hollow needs on this Mac and starts it.
#
# Run it again to update. To undo it: bash "Hollow Setup.command" remove
# This file is made by setup/build.sh, which adds the app itself at the end.
set -euo pipefail

EXTENSION="$HOME/Hollow Extension"

say() { printf '\n\033[1m%s\033[0m\n' "$1"; }
fail() { printf '\n%s\n' "$1" >&2; exit 1; }

load_brew() {
  local brew
  for brew in "$(command -v brew || true)" /opt/homebrew/bin/brew /usr/local/bin/brew; do
    if [ -n "$brew" ] && [ -x "$brew" ]; then eval "$("$brew" shellenv)"; return 0; fi
  done
  return 1
}

install_tools() {
  local missing=()
  command -v python3.12 >/dev/null || missing+=(python@3.12)
  command -v ffmpeg >/dev/null && command -v ffprobe >/dev/null || missing+=(ffmpeg)
  command -v node >/dev/null || missing+=(node)
  if [ ${#missing[@]} -gt 0 ]; then
    say "Installing ${missing[*]}. This can take a few minutes."
    need_brew
    brew install "${missing[@]}"
  fi
  if [ ! -d "/Applications/Google Chrome.app" ] && [ ! -d "$HOME/Applications/Google Chrome.app" ]; then
    say "Installing Google Chrome"
    need_brew
    brew install --cask google-chrome
  fi
}

need_brew() {
  load_brew && return 0
  say "Installing Homebrew first. Type this Mac's password when it asks; nothing shows as you type."
  local installer
  installer="$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)" ||
    fail "Could not download Homebrew. Check the internet connection and run this again."
  /bin/bash -c "$installer"
  load_brew || fail "Homebrew was not installed. Run this file again."
}

install_extension() {
  if [ -e "$EXTENSION" ]; then
    [ -f "$EXTENSION/manifest.json" ] || fail "\"$EXTENSION\" holds something else. Move it, then run this again."
    rm -rf "$EXTENSION"
  fi
  cp -R "$FILES/hollow-extension" "$EXTENSION"
}

[ "$(uname)" = Darwin ] || fail "This setup is for Macs only."
FILES="$(mktemp -d)"
trap 'rm -rf "$FILES"' EXIT
sed '1,/^__FILES__$/d' "$0" | base64 -D | tar -xzf - -C "$FILES" ||
  fail "This setup file is damaged. Copy it to this Mac again."

if [ "${1:-}" = remove ]; then
  "$FILES/api/autostart.sh" remove
  [ ! -f "$EXTENSION/manifest.json" ] || rm -rf "$EXTENSION"
  echo "Now remove Hollow in chrome://extensions too."
  exit 0
fi

load_brew || true
install_tools
say "Setting up Hollow"
"$FILES/api/autostart.sh" install
install_extension

say "Almost done. Chrome only lets you do the last part yourself:"
cat <<TEXT
  1. In Chrome, open  chrome://extensions
  2. Turn on "Developer mode" at the top right.
  3. Click "Load unpacked" and choose the "Hollow Extension" folder in your
     home folder. (If Hollow is already there, click its reload arrow.)
  4. Refresh any open YouTube, Instagram or Pinterest tabs.

Hollow now starts by itself whenever you log in. You can close this window.
TEXT
open -R "$EXTENSION" || true
open -a "Google Chrome" "chrome://extensions" || true
exit 0
__FILES__
