#!/usr/bin/env bash
# devbuddy-update: v1.6.1 — hotfix: updater now handles npm 12 EALLOWGIT + fixes pinned github:#v syntax
set -e
TARGET_VERSION="${1:-1.6.1}"
REPO="TheStrongestOfTomorrow/DevBuddy-CLI"
echo "[devbuddy-update] updating to v${TARGET_VERSION}"
ALLOW_GIT="$(npm config get allow-git 2>/dev/null || true)"
case "$ALLOW_GIT" in true|false) npm config delete allow-git >/dev/null 2>&1 || true; ALLOW_GIT="" ;; esac
if [ "$ALLOW_GIT" != "all" ]; then npm config set allow-git all >/dev/null 2>&1 || true; fi
if npm install -g "github:${REPO}#v${TARGET_VERSION}" 2>/dev/null; then true
else echo "[devbuddy-update] github: install failed — trying tarball…"; npm install -g "https://github.com/${REPO}/archive/refs/tags/v${TARGET_VERSION}.tar.gz"; fi
NEW_VERSION=$(devbuddy --version 2>/dev/null || echo "unknown")
echo "[devbuddy-update] installed version: ${NEW_VERSION}"
