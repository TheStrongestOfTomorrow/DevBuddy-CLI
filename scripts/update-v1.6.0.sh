#!/usr/bin/env bash
# devbuddy-update: v1.6.0 — big batch: completions, termux checks, shell hardening, updater pin, doctor --fix

set -e

TARGET_VERSION="${1:-1.6.0}"
REPO="TheStrongestOfTomorrow/DevBuddy-CLI"

echo "[devbuddy-update] updating to v${TARGET_VERSION}"
npm install -g "${REPO}@${TARGET_VERSION}"

NEW_VERSION=$(devbuddy --version 2>/dev/null || echo "unknown")
echo "[devbuddy-update] installed version: ${NEW_VERSION}"
echo "[devbuddy-update] new in v1.6.0: shell completions (devbuddy completion bash|zsh|fish), termux doctor checks, agent shell hardening"
