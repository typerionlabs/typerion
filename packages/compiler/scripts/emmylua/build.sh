#!/bin/bash
set -euo pipefail

# Build or compare the checked-in artifacts. Requires Rust 1.98.0, its
# wasm32-unknown-unknown target, wasm-bindgen-cli 0.2.130, curl, tar and patch.
mode=${1:-build}
if [[ "$mode" != build && "$mode" != --check ]] || [[ $# -gt 1 ]]; then
  echo 'usage: bash packages/compiler/scripts/emmylua/build.sh [--check]' >&2
  exit 2
fi
script_dir=$(cd "$(dirname "$0")" && pwd -P)
vendor_dir="$script_dir/../../src/vendor/emmylua"
work=/tmp/typerion-emmylua-build
if ! mkdir "$work"; then
  echo "The EmmyLua build directory already exists: $work" >&2
  exit 1
fi
work=$(cd "$work" && pwd -P)
trap 'rm -rf "$work"' EXIT

rustc_version=$(rustc -vV)
if [[ "$rustc_version" != *'commit-hash: 88d9e12ae178fab0fb5cc050a94da85685d449ea'* ]]; then
  echo 'Rust 1.98.0 (88d9e12ae178fab0fb5cc050a94da85685d449ea) is required.' >&2
  exit 1
fi
if [[ "$(wasm-bindgen --version)" != 'wasm-bindgen 0.2.130' ]]; then
  echo 'wasm-bindgen-cli 0.2.130 is required.' >&2
  exit 1
fi

fetch_crate() {
  local name=$1 version=$2 checksum=$3
  curl --fail --silent --show-error --location "https://static.crates.io/crates/$name/$name-$version.crate" -o "$work/$name.crate"
  printf '%s  %s\n' "$checksum" "$work/$name.crate" | shasum -a 256 -c -
  tar -xzf "$work/$name.crate" -C "$work"
}
fetch_crate emmy_lsp_types 0.1.0 26665b92804455ec49a563cf85f2f631c1d7a9e1aa6bc5791529762448fd7f40
fetch_crate emmylua_code_analysis 0.25.1 9eb1712458e4cbf7b2e102e24cf451d129503c53c61280d8a772984c123f41ea
# The crate archives and checked-out patch can use different line endings.
# Normalize both before applying the patch so Git's text conversion is harmless.
for file in emmy_lsp_types-0.1.0/src/uri.rs emmylua_code_analysis-0.25.1/src/vfs/file_uri_handler.rs emmylua_code_analysis-0.25.1/src/profile/mod.rs emmylua_code_analysis-0.25.1/src/semantic/infer/infer_call/mod.rs emmylua_code_analysis-0.25.1/src/compilation/analyzer/lua/metatable.rs emmylua_code_analysis-0.25.1/Cargo.toml; do
  tr -d '\r' < "$work/$file" > "$work/normalized"
  mv "$work/normalized" "$work/$file"
done
tr -d '\r' < "$script_dir/analyzer-wasm.patch" > "$work/analyzer-wasm.patch"
(cd "$work" && patch -p1 < analyzer-wasm.patch)
mkdir -p "$work/checker/src" "$work/out"
cp "$script_dir/Cargo.toml" "$script_dir/Cargo.lock" "$work/checker/"
cp "$script_dir/src/"*.rs "$script_dir/src/"*.lua "$work/checker/src/"
# Remove host-specific source paths from panic and diagnostic strings.
sysroot=$(rustc --print sysroot)
export RUSTFLAGS="--remap-path-prefix=$work=/build --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=$sysroot=/rust"
(cd "$work/checker" && cargo build --locked --release --target wasm32-unknown-unknown)
wasm-bindgen "$work/checker/target/wasm32-unknown-unknown/release/lua_checker_probe.wasm" --target web --out-dir "$work/out" --out-name checker
for file in checker.d.ts checker_bg.wasm.d.ts; do
  grep -vE '^/\* (tslint:disable|eslint-disable) \*/$' "$work/out/$file" > "$work/out/$file.tmp"
  mv "$work/out/$file.tmp" "$work/out/$file"
done
if LC_ALL=C grep -aEq '/Users/|/home/[^/[:space:]]+/|C:\\Users\\' "$work/out/checker_bg.wasm"; then
  echo 'The rebuilt EmmyLua Wasm contains a home path.' >&2
  exit 1
fi
# Credit every crate linked into the Wasm with the license and notice files its source ships.
# A crate whose archive ships none takes its upstream repository's text from licenses/<name>-<version>.
cargo_home=${CARGO_HOME:-$HOME/.cargo}
(cd "$work/checker" && cargo tree --locked --offline --target wasm32-unknown-unknown --edges normal,no-proc-macro --prefix none --format '{p}|{l}') \
  | sed 's/ (\*)$//' | LC_ALL=C sort -u > "$work/crates"
{
  echo 'Licenses of the Rust crates linked into checker_bg.wasm'
  echo
  echo 'Each crate is the crates.io release of that name and version. SOURCE names the'
  echo 'patches applied to emmy_lsp_types and emmylua_code_analysis.'
  echo
} > "$work/out/LICENSES"
while IFS='|' read -r package license; do
  name=${package%% *}
  version=${package#* v}
  version=${version%% *}
  if [[ "$name" == lua-checker-probe ]]; then
    continue
  fi
  if [[ -z "$license" ]]; then
    echo "$name $version names no license, so the build can't credit it." >&2
    exit 1
  fi
  if [[ "$package" == *' ('*')' ]]; then
    dir=${package#* (}
    dir=${dir%)}
  else
    dirs=("$cargo_home"/registry/src/*/"$name-$version")
    dir=${dirs[0]}
  fi
  files=$(cd "$dir" && find . -maxdepth 1 -type f \( -iname 'licen[cs]e*' -o -iname 'copying*' -o -iname 'unlicense*' -o -iname 'notice*' \) | sed 's|^\./||' | LC_ALL=C sort)
  printf '# %s %s (%s)\n\n' "$name" "$version" "$license" >> "$work/out/LICENSES"
  if [[ -n "$files" ]]; then
    while read -r file; do
      printf '## %s\n\n' "$file" >> "$work/out/LICENSES"
      cat "$dir/$file" >> "$work/out/LICENSES"
      printf '\n\n' >> "$work/out/LICENSES"
    done <<< "$files"
  elif [[ -f "$script_dir/licenses/$name-$version" ]]; then
    printf '## LICENSE (upstream repository)\n\n' >> "$work/out/LICENSES"
    cat "$script_dir/licenses/$name-$version" >> "$work/out/LICENSES"
    printf '\n\n' >> "$work/out/LICENSES"
  else
    echo "$name $version ships no license text. Add its upstream text as licenses/$name-$version." >&2
    exit 1
  fi
done < "$work/crates"
mkdir -p "$vendor_dir"
for file in checker.js checker.d.ts checker_bg.wasm checker_bg.wasm.d.ts LICENSES; do
  if [[ "$mode" == --check ]]; then
    cmp "$work/out/$file" "$vendor_dir/$file" || { echo "differs from fresh build: $file" >&2; exit 1; }
  else
    cp "$work/out/$file" "$vendor_dir/$file"
  fi
done
