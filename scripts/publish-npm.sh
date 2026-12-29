#!/bin/bash
# Publish Trust402 buyer SDK packages to npm.
#
# Usage:
#   ./scripts/publish-npm.sh                     # publish all packages (patch bump)
#   ./scripts/publish-npm.sh <bump>              # publish all, bump = patch|minor|major
#   ./scripts/publish-npm.sh <package> [bump]    # publish one package
#   ./scripts/publish-npm.sh --otp <code> ...    # pass npm OTP (otherwise prompted per package)
#
# Packages (dependency order):
#   @trust402/roles → @trust402/identity → @trust402/protocol → @trust402/tool-gate → @trust402/cli
#
# IMPORTANT: publish with `pnpm publish`, never `npm publish`.
# npm publish leaves `workspace:*` dependency specs in the published tarball,
# which npm install cannot resolve (EUNSUPPORTEDPROTOCOL). pnpm rewrites
# `workspace:*` to the real published version (such as "0.0.1" or "^0.0.1")
# at pack time. Before each publish we pack the tarball and assert no
# `workspace:` spec survives; the publish is aborted otherwise.
#
# Each package requires a one-time password (account 2FA, auth-and-writes).
# Provide it with --otp / $NPM_OTP for unattended runs, or let the script
# prompt once per package.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

ALL_PACKAGES=(
  "roles"
  "identity"
  "protocol"
  "tool-gate"
  "cli"
)

BUMP_PATTERN='^(patch|minor|major)$'

# ---------------------------------------------------------------------------
# Argument parsing
# ---------------------------------------------------------------------------

BUMP="patch"
TARGETS=()
OTP="${NPM_OTP:-}"
BUMP_SET=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --otp)
      OTP="$2"
      shift 2
      ;;
    --help|-h)
      sed -n '2,21p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      if [[ -z "$BUMP_SET" && "$1" =~ $BUMP_PATTERN ]]; then
        BUMP="$1"
        BUMP_SET=1
        shift
      elif [[ " ${ALL_PACKAGES[*]} " =~ " $1 " ]]; then
        TARGETS+=("$1")
        shift
      else
        echo "❌ Unknown argument or package: $1"
        echo "Packages: ${ALL_PACKAGES[*]}"
        echo "Bump: patch | minor | major"
        exit 1
      fi
      ;;
  esac
done

if [[ ${#TARGETS[@]} -eq 0 ]]; then
  TARGETS=("${ALL_PACKAGES[@]}")
fi

# ---------------------------------------------------------------------------
# Preflight checks
# ---------------------------------------------------------------------------

if ! npm whoami >/dev/null 2>&1; then
  echo "❌ Not logged into npm. Run: npm login --auth-type=web"
  exit 1
fi
echo "👤 npm user: $(npm whoami)"

if ! command -v pnpm >/dev/null 2>&1; then
  echo "❌ pnpm is required"
  exit 1
fi

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

TMP_PACK_DIR=""
cleanup_tmp_pack() {
  if [[ -n "$TMP_PACK_DIR" ]]; then
    rm -rf "$TMP_PACK_DIR"
  fi
}
trap cleanup_tmp_pack EXIT

pkg_name() {
  echo "@trust402/$1"
}

confirm_otp() {
  local pkg="$1"
  if [[ -n "$OTP" ]]; then
    echo "$OTP"
    return
  fi
  local code
  read -r -p "🔐 npm OTP for $(pkg_name "$pkg"): " -s code
  echo >&2
  echo "$code"
}

# Pack locally and fail loudly if any workspace:* spec survived into the
# tarball. This is the exact failure mode we hit with npm publish: npm install
# of the published package aborts with `Unsupported URL Type "workspace:"`.
assert_no_workspace_specs() {
  local pkg="$1"
  TMP_PACK_DIR="$(mktemp -d)"
  local tgz
  tgz="$(cd "packages/$pkg" && pnpm pack --pack-destination "$TMP_PACK_DIR" >/dev/null 2>&1 && ls "$TMP_PACK_DIR"/*.tgz | head -1)"
  if [[ -z "$tgz" ]]; then
    echo "❌ pack failed for $(pkg_name "$pkg")"
    exit 1
  fi
  local deps
  deps="$(tar -xOf "$tgz" package/package.json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const p=JSON.parse(s);console.log(JSON.stringify({...p.dependencies,...p.devDependencies,...p.peerDependencies,...p.optionalDependencies}))})")"
  if grep -q 'workspace:' <<<"$deps"; then
    echo "❌ $(pkg_name "$pkg") tarball still contains workspace: specs:"
    echo "   $deps"
    exit 1
  fi
  if tar -tzf "$tgz" | grep -Eq '(\.test\.|__fixtures__)'; then
    echo "❌ $(pkg_name "$pkg") tarball contains test or fixture files"
    tar -tzf "$tgz" | grep -E '(\.test\.|__fixtures__)' >&2
    exit 1
  fi
  echo "✅ $(pkg_name "$pkg") tarball has no workspace: specs or test/fixture files"
  rm -rf "$TMP_PACK_DIR"
  TMP_PACK_DIR=""
}

# Publish one package with OTP. version bump uses npm version (writes only the
# local package.json; the version bump is committed separately by the caller).
publish_one() {
  local pkg="$1"

  echo ""
  echo "── $(pkg_name "$pkg") ──"

  (cd "packages/$pkg" && npm version "$BUMP" --no-git-tag-version >/dev/null)
  local version
  version="$(node -p "require('./packages/$pkg/package.json').version")"

  # CLI prints its version via commander; keep it in sync with package.json.
  if [[ "$pkg" == "cli" ]]; then
    sed -i "s/\.version(\"[0-9][0-9.]*\")/.version(\"$version\")/" packages/cli/src/cli.ts
  fi

  echo "🔨 Building $(pkg_name "$pkg")@$version ..."
  rm -rf "packages/$pkg/dist" "packages/$pkg/tsconfig.tsbuildinfo"
  pnpm --filter "$(pkg_name "$pkg")" build

  assert_no_workspace_specs "$pkg"

  local otp
  otp="$(confirm_otp "$pkg")"

  echo "🚀 Publishing $(pkg_name "$pkg")@$version ..."
  (cd "packages/$pkg" && pnpm publish --otp "$otp" --no-git-checks --access public --loglevel warn)

  echo "✅ Published $(pkg_name "$pkg")@$version"
}

# ---------------------------------------------------------------------------
# Run
# ---------------------------------------------------------------------------

echo ""
echo "🚀 Publishing: ${TARGETS[*]}"
echo "Bump: $BUMP"

for pkg in "${TARGETS[@]}"; do
  publish_one "$pkg"
done

echo ""
echo "✅ Done"
echo ""
echo "⚠️  Version bumps were applied to packages/${TARGETS[0]}/package.json etc."
echo "   Review with git diff and commit them (the .swap/ledger.json change is unrelated — leave it out)."