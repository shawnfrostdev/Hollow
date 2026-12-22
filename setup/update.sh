#!/bin/bash
# Checks for a new version of Hollow and installs it. macOS runs this at login
# and every four hours. setup/setup.sh puts it in place.
set -euo pipefail

URL="https://github.com/shawnfrostdev/Hollow/releases/latest/download"
HOME_DIR="$HOME/Library/Application Support/Hollow"

get() { curl -fsSL --retry 3 --connect-timeout 15 --max-time 300 "$URL/$1" -o "$2"; }
say() { echo "$(date '+%Y-%m-%d %H:%M') $1"; }
saved() { cat "$HOME_DIR/$1" 2>/dev/null || echo 0; }

main() {
  local latest result=0
  FILES="$(mktemp -d)"
  trap 'rm -rf "$FILES"' EXIT

  get version "$FILES/version" || { say "Could not check for updates."; exit 0; }
  latest="$(cat "$FILES/version")"
  [[ "$latest" =~ ^[0-9]{1,6}$ ]] || { say "The version number makes no sense."; exit 1; }

  if [ "$latest" -gt "$(saved version)" ] && [ "$latest" != "$(saved failed-version)" ]; then
    get hollow-setup.command "$FILES/setup"
    get hollow-setup.command.sig "$FILES/setup.sig"
    # Only the owner's key can sign an update, so a stolen GitHub login is not enough.
    /usr/bin/openssl dgst -sha256 -verify "$HOME_DIR/update.pub" \
      -signature "$FILES/setup.sig" "$FILES/setup" >/dev/null ||
      { say "Version $latest is not signed by Hollow's owner. Ignored."; exit 1; }
    # The number inside is signed too, so an old version cannot pose as a new one.
    grep -q "^VERSION=$latest " "$FILES/setup" || { say "Version $latest is mislabelled. Ignored."; exit 1; }
    say "Installing version $latest."
    bash "$FILES/setup" update || result=$?
    [ "$result" != 3 ] || echo "$latest" >"$HOME_DIR/failed-version"
    [ "$result" = 0 ] && say "Version $latest is installed." || say "Version $latest was not installed."
  elif [ -z "$(find "$HOME_DIR/packages-updated" -mtime -1 2>/dev/null)" ]; then
    # The sites change often, and old versions of yt-dlp stop working.
    "$HOME_DIR/autostart.sh" refresh
  fi
}

# In a function, because an update replaces this file while it runs.
main
exit
