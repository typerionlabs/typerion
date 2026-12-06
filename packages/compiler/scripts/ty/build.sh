#!/usr/bin/env bash
# Rebuild the pinned ty SDK and Wasm without host paths. See src/vendor/ty/SOURCE.
set -euo pipefail

revision=fbf83e2268b833326bb102dcc5e6830b20b0891d
rust_version=1.99.0
wasm_pack_version=0.13.1
wasm_opt_version=133
script_dir="$(cd "$(dirname "$0")" && pwd -P)"
vendor="$(git rev-parse --show-toplevel)/packages/compiler/src/vendor/ty"
mode="${1:-write}"
if [[ "$mode" != write && "$mode" != --check ]]; then
  printf 'Usage: bash packages/compiler/scripts/ty/build.sh [--check]\n' >&2
  exit 2
fi

[[ "$(wasm-pack --version)" == "wasm-pack $wasm_pack_version" ]]
[[ "$(wasm-opt --version)" == "wasm-opt version $wasm_opt_version" ]]
rustup target list --installed --toolchain "$rust_version" | grep -qx wasm32-unknown-unknown

work="$(mktemp -d "${TMPDIR:-/tmp}/ty-build.XXXXXXXX")"
trap 'rm -rf "$work"' EXIT
trap 'exit 1' INT TERM

git clone --quiet --filter=blob:none --no-checkout https://github.com/astral-sh/ruff.git "$work/source"
git -C "$work/source" checkout --quiet "$revision"
source_dir="$(realpath "$work/source")"
cargo_home="$(realpath "${CARGO_HOME:-$HOME/.cargo}")"
rustup_home="$(realpath "${RUSTUP_HOME:-$HOME/.rustup}")"
home="$(realpath "$HOME")"
# Encoded flags preserve paths containing spaces. Override inherited compiler flags.
flags=(
  "--remap-path-prefix=$home=/build"
  "--remap-path-prefix=$cargo_home=/cargo"
  "--remap-path-prefix=$rustup_home=/rustup"
  "--remap-path-prefix=$source_dir=/src"
)
export CARGO_ENCODED_RUSTFLAGS
CARGO_ENCODED_RUSTFLAGS="$(printf '%s\x1f' "${flags[@]}")"
CARGO_ENCODED_RUSTFLAGS="${CARGO_ENCODED_RUSTFLAGS%$'\x1f'}"
unset RUSTFLAGS CARGO_TARGET_DIR
export RUSTUP_TOOLCHAIN="$rust_version"
(
  cd "$source_dir"
  wasm-pack build crates/ty_wasm --release --target web --out-dir "$work/out" -- --locked
)

mv "$work/out/ty_wasm_bg.wasm" "$work/out/ty.wasm"
cp "$source_dir/LICENSE" "$work/out/LICENSE"
# Credit everything linked into the Wasm beyond the repository's own LICENSE: the typeshed stubs
# ty embeds, every crate, and the standard library. A crate whose archive ships no license text
# takes its upstream repository's text from licenses/<name>-<version>.
typeshed="$source_dir/crates/ty_vendored/vendor/typeshed"
{
  echo 'Licenses of the typeshed stubs, Rust crates and standard library linked into ty.wasm'
  echo
  echo 'Each crate is the crates.io release of that name and version. Crates from the'
  echo 'source repository, named in SOURCE, are covered by the LICENSE beside this file.'
  echo
  printf '# typeshed %s (Apache-2.0 AND MIT)\n\n## crates/ty_vendored/vendor/typeshed/LICENSE\n\n' "$(cat "$typeshed/source_commit.txt")"
  cat "$typeshed/LICENSE"
  printf '\n\n'
  bash "$script_dir/../rust-licenses.sh" "$source_dir" ty_wasm wasm32-unknown-unknown "$script_dir/licenses"
} > "$work/out/LICENSES"
printf '%s\n' "$revision" > "$work/out/COMMIT"
# Check the bytes, not `strings` lines, including paths in short or non-ASCII strings.
if LC_ALL=C grep -aEq '/Users/|/home/[^/[:space:]]+/|C:\\Users\\' "$work/out/ty.wasm"; then
  printf 'The rebuilt ty Wasm contains a home path.\n' >&2
  exit 1
fi
for file in ty.wasm ty_wasm.js ty_wasm.d.ts LICENSE LICENSES COMMIT; do
  if [[ "$mode" == --check ]]; then
    cmp "$work/out/$file" "$vendor/$file"
  else
    cp "$work/out/$file" "$vendor/$file"
  fi
done
shasum -a 256 "$work/out/ty.wasm"
