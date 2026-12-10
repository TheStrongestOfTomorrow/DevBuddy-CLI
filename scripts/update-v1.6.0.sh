#!/usr/bin/env bash
# devbuddy-update: v1.6.0 — big batch: completions, termux checks, shell hardening, updater pin, doctor --fix
# v1.6.1 fix: was `npm install -g repo@1.6.0` (parsed as FILE PATH → ENOENT). Use github:#v tag.

set -e

TARGET_VERSION="${1:-1.6.0}"
REPO="TheStrongestOfTomorrow/DevBuddy-CLI"

echo "[devbuddy-update] updating to v${TARGET_VERSION}"

# npm 12+ blocks github: installs unless allow-git=all
ALLOW_GIT="$(npm config get allow-git 2>/dev/null || true)"
case "$ALLOW_GIT" in
  true|false) npm config delete allow-git >/dev/null 2>&1 || true; ALLOW_GIT="" ;;
esac
if [ "$ALLOW_GIT" != "all" ]; then
  npm config set allow-git all >/dev/null 2>&1 || true
fi

# Try github: specifier first (pinned tag), then tarball fallback — both need no manual step
if npm install -g "github:${REPO}#v${TARGET_VERSION}" 2>/dev/null; then
  true
else
  echo "[devbuddy-update] github: install failed — trying tarball fallback…"
  npm install -g "https://github.com/${REPO}/archive/refs/tags/v${TARGET_VERSION}.tar.gz"
fi

NEW_VERSION=$(devbuddy --version 2>/dev/null || echo "unknown")
echo "[devbuddy-update] installed version: ${NEW_VERSION}"
echo "[devbuddy-update] new in v1.6.0: shell completions (devbuddy completion bash|zsh|fish), termux doctor checks, agent shell hardening"
