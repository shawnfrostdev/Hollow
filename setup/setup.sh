#!/bin/bash
# Hollow Setup: installs everything Hollow needs on this Mac and starts it.
#
# After that Hollow updates itself. To undo it: bash "Hollow Setup.command" remove
# This file is made by setup/build.sh, which adds the app itself at the end.
set -euo pipefail

VERSION=0 # set by setup/build.sh
MODE="${1:-install}"
EXTENSION="$HOME/Hollow Extension"
HOME_DIR="$HOME/Library/Application Support/Hollow"
UPDATER="com.hollow.update"
UPDATER_PLIST="$HOME/Library/LaunchAgents/$UPDATER.plist"
DOMAIN="gui/$(id -u)"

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
  [ "$MODE" != update ] || fail "This version needs Homebrew. Run the setup file by hand."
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
  fi
  # Copy first and swap after, so Chrome never sees half an extension.
  rm -rf "$EXTENSION.new"
  cp -R "$FILES/hollow-extension" "$EXTENSION.new"
  rm -rf "$EXTENSION"
  mv "$EXTENSION.new" "$EXTENSION"
}

install_updater() {
  # Moved into place, because the running updater may be what started this.
  cp "$FILES/update.sh" "$HOME_DIR/update.sh.new"
  mv "$HOME_DIR/update.sh.new" "$HOME_DIR/update.sh"
  cp "$FILES/update.pub" "$HOME_DIR/update.pub"
  cp "$FILES/api/autostart.sh" "$HOME_DIR/autostart.sh.new"
  mv "$HOME_DIR/autostart.sh.new" "$HOME_DIR/autostart.sh"
  cat >"$UPDATER_PLIST" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$UPDATER</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>$HOME_DIR/update.sh</string></array>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>14400</integer>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/HollowUpdate.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/HollowUpdate.log</string>
</dict>
</plist>
XML
  echo "$VERSION" >"$HOME_DIR/version"
  # An update runs inside the updater, so it must not restart it.
  [ "$MODE" = update ] || launchctl bootstrap "$DOMAIN" "$UPDATER_PLIST"
}

[ "$(uname)" = Darwin ] || fail "This setup is for Macs only."
FILES="$(mktemp -d)"
trap 'rm -rf "$FILES"' EXIT
sed '1,/^__FILES__$/d' "$0" | base64 -D | tar -xzf - -C "$FILES" ||
  fail "This setup file is damaged. Copy it to this Mac again."

if [ "$MODE" = remove ]; then
  "$FILES/api/autostart.sh" remove
  [ ! -f "$EXTENSION/manifest.json" ] || rm -rf "$EXTENSION"
  echo "Now remove Hollow in chrome://extensions too."
  exit 0
fi

load_brew || true
if [ "$MODE" = update ]; then
  install_tools
  "$FILES/api/autostart.sh" update
  install_extension
  install_updater
  exit 0
fi

# Stop the updater, so the two never change the same files at once.
launchctl bootout "$DOMAIN/$UPDATER" 2>/dev/null || true
install_tools
say "Setting up Hollow"
"$FILES/api/autostart.sh" install
install_extension
install_updater

say "Almost done. Chrome only lets you do the last part yourself:"
cat <<TEXT
  1. In Chrome, open  chrome://extensions
  2. Turn on "Developer mode" at the top right, and leave it on.
  3. Click "Load unpacked" and choose the "Hollow Extension" folder in your
     home folder. (If Hollow is already there, click its reload arrow.)
  4. Refresh any open YouTube, Instagram or Pinterest tabs.

Hollow now starts by itself whenever you log in, and keeps itself up to date. You can close this window.
TEXT
open -R "$EXTENSION" || true
open -a "Google Chrome" "chrome://extensions" || true
exit 0
__FILES__
