#!/usr/bin/env bash
# DevBuddy CLI installer — works on Linux, macOS, and Termux.
#
# v1.5.2 rewrite. The old installer had three failure modes (seen on Termux):
#   1. `npm install -g .` SYMLINKS the global package to the source folder —
#      deleting the temp clone afterwards left a dangling `devbuddy` bin
#      ("command not found"). We now `npm pack` and install the TARBALL,
#      which copies files into the global prefix.
#   2. It `cd`'d into the temp dir, deleted it, then ran npm from the
#      now-deleted CWD → "ENOENT: process.cwd failed ... uv_cwd". This
#      version never changes the main shell's CWD (subshells only).
#   3. The version probe fell back to a hardcoded "v1.3.0" when both
#      probes failed. The version is now read from the cloned package.json
#      before anything is cleaned up.
#
# Env overrides (mainly for tests/forks):
#   DEVBUDDY_REPO_URL     git source (default: the GitHub repo; a local path
#                         works too and is cloned without --depth)
#   DEVBUDDY_TARBALL_URL  source archive used when git is unavailable

set -euo pipefail

REPO_URL="${DEVBUDDY_REPO_URL:-https://github.com/TheStrongestOfTomorrow/DevBuddy-CLI.git}"
TARBALL_URL="${DEVBUDDY_TARBALL_URL:-https://github.com/TheStrongestOfTomorrow/DevBuddy-CLI/archive/refs/heads/main.tar.gz}"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js >= 18 is required." >&2
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split(\".\")[0]")"
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "Error: Node.js >= 18 is required. Found $(node --version)." >&2
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "Error: npm is required." >&2
  exit 1
fi

echo "Installing DevBuddy CLI..."

# Older README advice said `npm config set allow-git true`; npm >= 12
# rejects the boolean (wants all|none|root) and warns on EVERY npm call.
# Clean the bad value and ensure git installs are allowed — update fallbacks
# use `github:user/repo#vX.Y.Z` which requires allow-git all.
ALLOW_GIT="$(npm config get allow-git 2>/dev/null || true)"
case "$ALLOW_GIT" in
  true|false)
    npm config delete allow-git >/dev/null 2>&1 || true
    echo "Note: removed invalid 'allow-git=$ALLOW_GIT' from your npm config (npm >= 12 wants all|none|root)."
    ALLOW_GIT=""
    ;;
esac
if [ "$ALLOW_GIT" != "all" ]; then
  npm config set allow-git all >/dev/null 2>&1 || true
fi

# Capture npm's global prefix NOW, while the CWD is valid and before any
# cleanup — the PATH hint at the end must not call npm again.
NPM_PREFIX="$(npm config get prefix 2>/dev/null || true)"
if [ -z "$NPM_PREFIX" ] || [ "$NPM_PREFIX" = "undefined" ]; then
  NPM_PREFIX="${PREFIX:-/usr/local}"
fi

TMP_DIR="$(mktemp -d)"
# The main shell never cd's into TMP_DIR, so this trap is always safe.
trap 'rm -rf "$TMP_DIR"' EXIT

if command -v git >/dev/null 2>&1; then
  echo "Cloning repository..."
  case "$REPO_URL" in
    http*|git@*|ssh://*) git clone --depth 1 "$REPO_URL" "$TMP_DIR/devbuddy" ;;
    *) git clone "$REPO_URL" "$TMP_DIR/devbuddy" ;;
  esac
else
  echo "Downloading source archive..."
  curl -fsSL "$TARBALL_URL" -o "$TMP_DIR/devbuddy.tar.gz"
  mkdir -p "$TMP_DIR/devbuddy"
  tar -xzf "$TMP_DIR/devbuddy.tar.gz" -C "$TMP_DIR/devbuddy" --strip-components=1
fi

# Read the real version from the source before anything is cleaned up.
PKG_VERSION="$(node -p "require(process.argv[1]).version" "$TMP_DIR/devbuddy/package.json" 2>/dev/null || echo "unknown")"

# Pack, then install the TARBALL. `npm install -g <folder>` symlinks the
# folder (npm >= 5) — the temp clone gets deleted, so the install must be
# a real copy. Installing from a tarball copies. No `npm install` needed
# in the clone: the global install fetches the runtime deps itself.
echo "Packing..."
TARBALL="$( (cd "$TMP_DIR/devbuddy" && npm pack --silent 2>/dev/null || true) | tail -n 1)"
if [ -z "$TARBALL" ] || [ ! -f "$TMP_DIR/devbuddy/$TARBALL" ]; then
  echo "Error: npm pack failed — cannot build the package tarball." >&2
  exit 1
fi
npm install -g "$TMP_DIR/devbuddy/$TARBALL"

# Termux extra insurance: write a direct exec wrapper into $PREFIX/bin so
# the command works even if npm's relative bin link misbehaves.
GLOBAL_ROOT="$(npm root -g 2>/dev/null || echo "")"
PACKAGE_BIN=""
if [ -n "$GLOBAL_ROOT" ]; then
  if [ -f "$GLOBAL_ROOT/@thestrongestoftomorrow/devbuddy/bin/devbuddy.js" ]; then
    PACKAGE_BIN="$GLOBAL_ROOT/@thestrongestoftomorrow/devbuddy/bin/devbuddy.js"
  elif [ -f "$GLOBAL_ROOT/devbuddy/bin/devbuddy.js" ]; then
    PACKAGE_BIN="$GLOBAL_ROOT/devbuddy/bin/devbuddy.js"
  fi
fi

if [ -n "${PREFIX:-}" ] && [ -d "$PREFIX/bin" ] && [ -n "$PACKAGE_BIN" ]; then
  TERMUX_BIN="$PREFIX/bin/devbuddy"
  rm -f "$TERMUX_BIN"
  # \$@ must stay literal in the GENERATED wrapper — an unescaped "$@"
  # expands at install time (to ""), so every `devbuddy <cmd>` used to
  # launch the bare REPL and die on the onboarding gate.
  cat << WRAPPER > "$TERMUX_BIN"
#!/usr/bin/env sh
exec node "$PACKAGE_BIN" "\$@"
WRAPPER
  chmod +x "$TERMUX_BIN"
fi

hash -r 2>/dev/null || true

echo ""
echo "✓ DevBuddy CLI installed successfully!"
echo "Version: v$(devbuddy --version 2>/dev/null || echo "$PKG_VERSION")"

if ! command -v devbuddy >/dev/null 2>&1; then
  echo ""
  echo "Note: 'devbuddy' is not on PATH yet. Add npm's global bin dir:"
  echo "  export PATH=\"$NPM_PREFIX/bin:\$PATH\""
  echo "(persist that in ~/.bashrc or ~/.zshrc)"
fi

echo "Run 'devbuddy onboard' to get started."
