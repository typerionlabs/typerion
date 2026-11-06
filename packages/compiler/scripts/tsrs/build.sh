#!/usr/bin/env bash
# Builds the tsrs WebAssembly checker from a pinned release, with this directory's patch applied, and vendors
# the module and its JavaScript host into packages/compiler/src/vendor/tsrs. The build is reproducible: the
# same release, patch, Rust and binaryen give the same bytes, so the vendored files are exactly what this
# script writes.
#
# usage: packages/compiler/scripts/tsrs/build.sh [--check]
#   --check  builds into a temporary directory and fails when any vendored file differs from the build.
# needs: git, node, python3, rustup with the toolchain the release pins and its wasm32-wasip1 target, and
#        binaryen's wasm-opt at WASM_OPT_VERSION (brew install binaryen). It installs nothing: a missing tool
#        fails with the command that adds it.
#
# The artifacts are committed so the repo builds without a Rust toolchain. To update them, bump TSRS_TAG and
# re-run. When the patch no longer applies, rebase it onto the new release.
#
# language-service.patch adds a language service session to the wasm module and its JavaScript host, for the
# editor's hover, completions, signature help, go to definition, find references, quick fixes and rename,
# and a check that emits on the kept program. Upstream's wasm build exposes only one-shot tsc runs.
set -euo pipefail

TSRS_REPO='https://github.com/oxc-project/tsrs.git'
TSRS_TAG='v0.18.0'
# Another binaryen optimizes differently, so the module's bytes would change with it.
WASM_OPT_VERSION='133'
VENDORED_FILES=(COMMIT LICENSE NOTICE core.d.ts core.js tsrs.wasm)

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
vendor_dir="$(cd -- "$script_dir/../../src/vendor/tsrs" && pwd)"
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

mode="${1:-build}"
case "$mode" in
  build) out_dir="$vendor_dir" ;;
  --check) out_dir="$work_dir/out" ;;
  *) echo "usage: $0 [--check]" >&2; exit 2 ;;
esac

fail() {
  echo "error: $1" >&2
  exit 1
}

for tool in git node python3 rustup wasm-opt; do
  command -v "$tool" >/dev/null || fail "$tool is not on PATH."
done
wasm_opt_version="$(wasm-opt --version | sed -n 's/^wasm-opt version \([0-9]*\).*/\1/p')"
[ "$wasm_opt_version" = "$WASM_OPT_VERSION" ] ||
  fail "wasm-opt is version $wasm_opt_version, and a byte-exact build needs $WASM_OPT_VERSION."

git clone --quiet --filter=blob:none --branch "$TSRS_TAG" "$TSRS_REPO" "$work_dir/tsrs" 2>/dev/null
git -C "$work_dir/tsrs" apply "$script_dir/language-service.patch"

# The release pins its Rust version in rust-toolchain.toml, and the build needs that toolchain's wasm target.
toolchain="$(sed -n 's/^channel = "\(.*\)"/\1/p' "$work_dir/tsrs/rust-toolchain.toml")"
rustup target list --installed --toolchain "$toolchain" 2>/dev/null | grep -qx 'wasm32-wasip1' ||
  fail "Rust $toolchain with wasm32-wasip1 is missing. Add it with: rustup toolchain install --profile minimal $toolchain && rustup target add wasm32-wasip1 --toolchain $toolchain"

mkdir -p "$out_dir"
# cargo finds the workspace from the current directory, so the build runs inside the clone.
(cd "$work_dir/tsrs" && OUT="$out_dir/tsrs.wasm" tools/wasm/build.sh)

for file in core.js core.d.ts; do
  cp "$work_dir/tsrs/npm/tsrs-wasm/$file" "$out_dir/$file"
done
cp "$work_dir/tsrs/LICENSE" "$work_dir/tsrs/NOTICE" "$out_dir/"
git -C "$work_dir/tsrs" rev-parse HEAD > "$out_dir/COMMIT"

if [ "$mode" = build ]; then
  echo "vendored tsrs $TSRS_TAG into $vendor_dir"
  exit 0
fi
status=0
for file in "${VENDORED_FILES[@]}"; do
  cmp -s "$out_dir/$file" "$vendor_dir/$file" || { echo "differs from a fresh build: $file" >&2; status=1; }
done
[ "$status" = 0 ] && echo "the vendored tsrs matches a fresh build of $TSRS_TAG"
exit "$status"
