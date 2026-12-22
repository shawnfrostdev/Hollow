#!/bin/bash
# Sends the committed version of Hollow to every Mac it is installed on.
# They pick it up within four hours, or at the next login. Describe the version
# in CHANGELOG.md first, under "## [number] - date".
set -euo pipefail
cd "$(dirname "$0")/.."

OWNER="shawnfrostdev"
REPO="$OWNER/Hollow"
# Never commit this key. Without it, other Macs refuse updates and each needs
# setting up by hand again.
KEY="$HOME/.config/hollow/update-key.pem"

fail() { echo "$1" >&2; exit 1; }

[ -f "$KEY" ] || fail "The signing key is missing: $KEY"
[ -z "$(git status --porcelain)" ] || fail "Commit your changes first."
[ "$(gh api user -q .login)" = "$OWNER" ] || fail "Sign in to GitHub as $OWNER first (gh auth switch)."

[ "$(gh api "repos/$REPO/commits/main" -q .sha)" = "$(git rev-parse HEAD)" ] || fail "Push main to GitHub first."

if ! last="$(gh api "repos/$REPO/releases/latest" -q .tag_name 2>&1)"; then
  # Only a clear "not found" means that this is the first release.
  [[ "$last" == *"HTTP 404"* ]] && last=v0
fi
[[ "$last" =~ ^v[0-9]+$ ]] || fail "Could not read the last version: $last"
version=$((${last#v} + 1))
notes="$(awk -v head="## [$version]" 'index($0, head) == 1 { on = 1; next } /^## |^\[/ { on = 0 } on' CHANGELOG.md)"
[ -n "${notes//[[:space:]]/}" ] || fail "Describe version $version in CHANGELOG.md first."

echo "Running the tests…"
(cd apps/api && .venv/bin/python -m pytest -q)
(cd apps/extension && npm run --silent typecheck && npm test --silent)
for script in setup/*.sh apps/api/autostart.sh; do bash -n "$script"; done

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
(cd apps/extension && npm run --silent build >/dev/null)
unzip -q apps/web/public/hollow-extension.zip -d "$WORK"
diff -r apps/extension/dist/chrome-mv3 "$WORK/hollow-extension" >/dev/null ||
  fail "The packaged extension is out of date. Run npm run package in apps/extension, then commit."


setup/build.sh "$version"
cp "dist/Hollow Setup.command" "$WORK/hollow-setup.command"
echo "$version" >"$WORK/version"
/usr/bin/openssl dgst -sha256 -sign "$KEY" -out "$WORK/hollow-setup.command.sig" "$WORK/hollow-setup.command"
/usr/bin/openssl dgst -sha256 -verify setup/update.pub -signature "$WORK/hollow-setup.command.sig" \
  "$WORK/hollow-setup.command" >/dev/null || fail "The signing key does not match setup/update.pub."

gh release create "v$version" --repo "$REPO" --target "$(git rev-parse HEAD)" \
  --title "Hollow $version" --notes "$notes" \
  "$WORK/hollow-setup.command" "$WORK/hollow-setup.command.sig" "$WORK/version"
echo "Published version $version. Other Macs will have it within four hours."
echo "To update this Mac too, run: apps/api/autostart.sh install"
