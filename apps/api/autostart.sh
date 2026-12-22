#!/bin/bash
# Keeps the Hollow API running in the background on this Mac, from login on.
#
#   ./autostart.sh install   set it up, or update it after changing the code
#   ./autostart.sh stop      stop it until the next login (frees port 8000)
#   ./autostart.sh start     start it again
#   ./autostart.sh status    say whether it is running
#   ./autostart.sh refresh   get the latest yt-dlp and gallery-dl
#   ./autostart.sh remove    undo everything
set -euo pipefail

LABEL="com.hollow.api"
SOURCE="$(cd "$(dirname "$0")" && pwd)"
# A copy, because macOS stops background programs from reading the Desktop.
HOME_DIR="$HOME/Library/Application Support/Hollow"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/Hollow.log"
# Installed by setup/setup.sh on other Macs.
UPDATER="com.hollow.update"
DOMAIN="gui/$(id -u)"
URL="http://127.0.0.1:8000/health"

running() { [[ "$(curl -sf -m 2 "$URL" 2>/dev/null)" == *hollow-api* ]]; }
loaded() { launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; }

stop() {
  loaded || return 0
  launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
  for _ in $(seq 40); do loaded || return 0; sleep 0.25; done
  echo "Hollow did not stop." >&2
  return 1
}

start() {
  [ -f "$PLIST" ] || { echo "Not installed. Run: $0 install" >&2; return 1; }
  loaded && running && { echo "Hollow is already running."; return 0; }
  stop
  if lsof -nP -iTCP:8000 -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Something else is using port 8000. Stop it, then run: $0 start" >&2
    return 1
  fi
  launchctl bootstrap "$DOMAIN" "$PLIST"
  for _ in $(seq 60); do
    running && { echo "Hollow is running."; return 0; }
    sleep 0.5
  done
  echo "Hollow did not start. See $LOG" >&2
  return 1
}

# Copy .env, and the cookie files it names, so nothing points at the Desktop.
copy_settings() {
  [ -f "$SOURCE/.env" ] || return 0
  local line name file copy
  while IFS= read -r line || [ -n "$line" ]; do
    name="${line%%=*}"
    file="${line#*=}"
    if [[ "$name" == *_COOKIES_FILE && -n "$file" ]]; then
      [[ "$file" == /* ]] || file="$SOURCE/$file"
      copy="$HOME_DIR/$name.txt"
      # yt-dlp refreshes the copy, so only replace it with a newer original.
      if [ ! -f "$copy" ] || [ "$file" -nt "$copy" ]; then cp "$file" "$copy"; fi
      chmod 600 "$copy"
      line="$name=$copy"
    fi
    printf '%s\n' "$line"
  done <"$SOURCE/.env" >"$HOME_DIR/.env"
}

write_plist() {
  mkdir -p "$(dirname "$PLIST")" "$(dirname "$LOG")"
  cat >"$PLIST" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$HOME_DIR/.venv/bin/python</string>
    <string>-m</string><string>uvicorn</string><string>app.main:app</string>
    <string>--host</string><string>127.0.0.1</string>
    <string>--port</string><string>8000</string>
    <string>--log-level</string><string>warning</string>
  </array>
  <key>WorkingDirectory</key><string>$HOME_DIR</string>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>$TOOLS:/usr/bin:/bin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
XML
  plutil -lint -s "$PLIST"
}

# Make a second copy of the packages, so a failed update leaves the first alone.
prepare_packages() {
  cd "$HOME_DIR"
  rm -rf .venv.new
  if [ -x .venv/bin/python ]; then
    cp -cR .venv .venv.new 2>/dev/null || { rm -rf .venv.new; cp -R .venv .venv.new; }
  else
    python3.12 -m venv .venv.new
  fi
  .venv.new/bin/python -m pip install -q --disable-pip-version-check --upgrade "$@"
}

# Restarting cuts off downloads, so give them ten minutes to finish.
wait_until_idle() {
  for _ in $(seq 60); do
    lsof -nP -iTCP:8000 -sTCP:ESTABLISHED >/dev/null 2>&1 || return 0
    sleep 10
  done
  echo "Hollow is busy downloading. Trying again later."
  return 1
}

# Start using the .new copies. Go back to the old ones if Hollow won't start.
switch() {
  local part
  cd "$HOME_DIR"
  stop
  for part in .venv app; do
    [ -e "$part.new" ] || continue
    rm -rf "$part.old"
    [ ! -e "$part" ] || mv "$part" "$part.old"
    mv "$part.new" "$part"
  done
  if start; then
    rm -rf .venv.old app.old
    touch packages-updated
    return 0
  fi
  [ -e .venv.old ] || [ -e app.old ] || return 1
  echo "Going back to the version that worked." >&2
  stop
  for part in .venv app; do
    [ ! -e "$part.old" ] || { rm -rf "$part"; mv "$part.old" "$part"; }
  done
  touch packages-updated # try newer packages tomorrow, not every four hours
  start
  return 3
}

refresh() {
  local before
  before="$("$HOME_DIR/.venv/bin/python" -m pip freeze)"
  prepare_packages yt-dlp gallery-dl
  if [ "$before" = "$(.venv.new/bin/python -m pip freeze)" ]; then
    rm -rf .venv.new
    touch packages-updated
    return 0
  fi
  wait_until_idle
  switch
}

# The same as install, but it lets downloads finish first.
update() { install wait_until_idle; }

install() {
  local tool
  TOOLS=""
  for tool in python3.12 ffmpeg ffprobe node; do
    command -v "$tool" >/dev/null || { echo "Missing $tool. Install it with Homebrew first." >&2; return 1; }
    tool="$(dirname "$(command -v "$tool")")"
    case ":$TOOLS:" in *":$tool:"*) ;; *) TOOLS="${TOOLS:+$TOOLS:}$tool" ;; esac
  done

  mkdir -p "$HOME_DIR"
  chmod 700 "$HOME_DIR"
  echo "Installing packages…"
  # Upgrade, because the sites change and old versions of yt-dlp stop working.
  prepare_packages -r "$SOURCE/requirements.txt"
  rm -rf "$HOME_DIR/app.new"
  cp -R "$SOURCE/app" "$HOME_DIR/app.new"
  ${1:-true}
  (umask 077 && copy_settings)
  write_plist
  switch
}

remove() {
  launchctl bootout "$DOMAIN/$UPDATER" 2>/dev/null || true
  rm -f "$HOME/Library/LaunchAgents/$UPDATER.plist" "$HOME/Library/Logs/HollowUpdate.log"
  stop
  rm -f "$PLIST" "$LOG"
  rm -rf "$HOME_DIR"
  echo "Hollow no longer starts by itself."
}

case "${1:-}" in
  install | update | refresh | start | remove) "$1" ;;
  stop) stop && echo "Hollow is stopped until you next log in." ;;
  status) if running; then echo "Hollow is running."; else echo "Hollow is not running."; exit 1; fi ;;
  *) sed -n '2,10s/^# \{0,1\}//p' "$0"; exit 1 ;;
esac
