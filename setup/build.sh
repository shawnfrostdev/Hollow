#!/bin/bash
# Makes "dist/Hollow Setup.command", one file that sets Hollow up on any Mac.
# setup/publish.sh passes the version. Without one, the file counts as older
# than anything published, so the Mac moves to the published version by itself.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="${1:-0}"
FILES="$(mktemp -d)"
trap 'rm -rf "$FILES"' EXIT
OUT="dist/Hollow Setup.command"

# Name each file to include, so .env and the cookies can never slip in.
mkdir -p "$FILES/api" dist
cp apps/api/requirements.txt apps/api/autostart.sh "$FILES/api/"
cp setup/update.sh setup/update.pub "$FILES/"
rsync -a --exclude=__pycache__ --include='*/' --include='*.py' --exclude='*' apps/api/app "$FILES/api/"
unzip -q apps/web/public/hollow-extension.zip -d "$FILES"
# The extension reloads itself when this number changes.
sed -i '' -E "s/\"version\":\"([0-9]+\.[0-9]+)\.[0-9]+\"/\"version\":\"\1.$VERSION\"/" "$FILES/hollow-extension/manifest.json"

{
  sed "s/^VERSION=0 /VERSION=$VERSION /" setup/setup.sh
  # Leave this Mac's user name out of the archive.
  COPYFILE_DISABLE=1 tar --uid 0 --gid 0 --uname root --gname wheel -czf - -C "$FILES" api hollow-extension update.sh update.pub | base64 -b 76
} >"$OUT"
chmod +x "$OUT"
echo "Made $OUT (version $VERSION)"
