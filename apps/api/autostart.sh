#!/bin/bash
# Keeps the Hollow API running in the background on this Mac, from login on.
#
#   ./autostart.sh install   set it up, or update it after changing the code
#   ./autostart.sh stop      stop it until the next login (frees port 8000)
#   ./autostart.sh start     start it again
#   ./autostart.sh status    say whether it is running
#   ./autostart.sh remove    undo everything
set -euo pipefail

LABEL="com.hollow.api"
SOURCE="$(cd "$(dirname "$0")" && pwd)"
# A copy, because macOS stops background programs from reading the Desktop.
HOME_DIR="$HOME/Library/Application Support/Hollow"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/Hollow.log"
DOMAIN="gui/$(id -u)"
URL="http://127.0.0.1:8000/health"

running() { curl -sf -m 2 "$URL" 2>/dev/null | grep -q hollow-api; }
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
  [ -x "$HOME_DIR/.venv/bin/python" ] || python3.12 -m venv "$HOME_DIR/.venv"
  echo "Installing packages…"
  # Upgrade, because the sites change and old versions of yt-dlp stop working.
  "$HOME_DIR/.venv/bin/pip" install -q --disable-pip-version-check --upgrade -r "$SOURCE/requirements.txt"

  stop
  rm -rf "$HOME_DIR/app"
  cp -R "$SOURCE/app" "$HOME_DIR/app"
  (umask 077 && copy_settings)
  write_plist
  start
}

remove() {
  stop
  rm -f "$PLIST" "$LOG"
  rm -rf "$HOME_DIR"
  echo "Hollow no longer starts by itself."
}

case "${1:-}" in
  install | start | remove) "$1" ;;
  stop) stop && echo "Hollow is stopped until you next log in." ;;
  status) if running; then echo "Hollow is running."; else echo "Hollow is not running."; exit 1; fi ;;
  *) sed -n '2,9s/^# \{0,1\}//p' "$0"; exit 1 ;;
esac
