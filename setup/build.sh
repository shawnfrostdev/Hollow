#!/bin/bash
# Makes "dist/Hollow Setup.command", one file that sets Hollow up on any Mac.
# Run `npm run package` in apps/extension first if the extension changed.
set -euo pipefail
cd "$(dirname "$0")/.."

FILES="$(mktemp -d)"
trap 'rm -rf "$FILES"' EXIT
OUT="dist/Hollow Setup.command"

# Name each file to include, so .env and the cookies can never slip in.
mkdir -p "$FILES/api" dist
cp apps/api/requirements.txt apps/api/autostart.sh "$FILES/api/"
rsync -a --include='*/' --include='*.py' --exclude='*' apps/api/app "$FILES/api/"
unzip -q apps/web/public/hollow-extension.zip -d "$FILES"

{ cat setup/setup.sh; COPYFILE_DISABLE=1 tar -czf - -C "$FILES" api hollow-extension | base64 -b 76; } >"$OUT"
chmod +x "$OUT"
echo "Made $OUT"
