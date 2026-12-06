#!/bin/bash
set -euo pipefail

# Print the license and notice texts of everything a Rust package links into a WebAssembly module:
# each crate `cargo tree` resolves for the target, the Rust standard library with the crates it links,
# and on WASI the C library the toolchain links in. The package's own license ships beside the module,
# so it is left out.
#
# usage: rust-licenses.sh <workspace> <package> <target> [<overrides>]
#   <overrides> holds upstream texts as <name>-<version> for crates whose archives ship none.
# A workspace crate with no license file of its own is covered by the repository's LICENSE, which
# ships beside the module. Each crate heading reads `# <name> <version> (<SPDX expression>)`.
if [[ $# -lt 3 || $# -gt 4 ]]; then
  echo 'usage: rust-licenses.sh <workspace> <package> <target> [<overrides>]' >&2
  exit 2
fi
workspace=$(cd "$1" && pwd -P)
package=$2
target=$3
overrides=${4:-}
cargo_home=${CARGO_HOME:-$HOME/.cargo}
cd "$workspace"
temp=$(mktemp -d "${TMPDIR:-/tmp}/rust-licenses.XXXXXXXX")
trap 'rm -rf "$temp"' EXIT

# Prints a crate's heading, then its license and notice files, its upstream text from <overrides>,
# or a pointer to the repository's LICENSE for a workspace crate.
print_crate() {
  local name=$1 version=$2 license=$3 dir=$4 files file
  if [[ -z "$license" ]]; then
    echo "$name $version names no license, so the build can't credit it." >&2
    exit 1
  fi
  printf '# %s %s (%s)\n\n' "$name" "$version" "$license"
  files=$(cd "$dir" && find . -maxdepth 1 -type f \( -iname 'licen[cs]e*' -o -iname 'copying*' -o -iname 'unlicense*' -o -iname 'notice*' \) | sed 's|^\./||' | LC_ALL=C sort)
  if [[ -n "$files" ]]; then
    while read -r file; do
      printf '## %s\n\n' "$file"
      cat "$dir/$file"
      printf '\n\n'
    done <<< "$files"
  elif [[ -n "$overrides" && -f "$overrides/$name-$version" ]]; then
    printf '## LICENSE (upstream repository)\n\n'
    cat "$overrides/$name-$version"
    printf '\n\n'
  elif [[ "$dir" == "$workspace"/* ]]; then
    printf '## LICENSE (source repository)\n\n'
    printf 'The source repository'\''s LICENSE, shipped beside the module, covers this crate.\n\n'
  else
    echo "$name $version ships no license text. Add its upstream text as <overrides>/$name-$version." >&2
    exit 1
  fi
}

# Prints `url` under a `## <title>` heading.
print_url() {
  local title=$1 url=$2
  printf '## %s\n\n' "$title"
  curl --fail --silent --show-error --location "$url"
  printf '\n\n'
}

# The crates `cargo tree` resolves for the target, without build scripts, proc macros or dev crates.
cargo tree --locked -p "$package" --target "$target" --edges normal,no-proc-macro --prefix none --format '{p}|{l}' \
  | sed 's/ (\*)$//' | LC_ALL=C sort -u > "$temp/crates"
while IFS='|' read -r spec license; do
  name=${spec%% *}
  version=${spec#* v}
  version=${version%% *}
  if [[ "$name" == "$package" ]]; then
    continue
  fi
  if [[ "$spec" == *' ('*')' ]]; then
    dir=${spec#* (}
    dir=${dir%)}
  else
    dirs=("$cargo_home"/registry/src/*/"$name-$version")
    dir=${dirs[0]}
  fi
  print_crate "$name" "$version" "$license" "$dir"
done < "$temp/crates"

# The standard library comes prebuilt with the toolchain. Its own crates share the Rust project's
# license. The crates.io crates it links are those the target's sysroot holds a library for, less
# the ones only tests and proc macros link.
rust_version=$(rustc -vV)
commit=$(sed -n 's/^commit-hash: //p' <<< "$rust_version")
release=$(sed -n 's/^release: //p' <<< "$rust_version")
rust_raw="https://raw.githubusercontent.com/rust-lang/rust/$commit"
printf '# rust-std %s (MIT OR Apache-2.0)\n\n' "$release"
for file in COPYRIGHT LICENSE-APACHE LICENSE-MIT library/compiler-builtins/LICENSE.txt; do
  print_url "$file (rust-lang/rust at $commit)" "$rust_raw/$file"
done
curl --fail --silent --show-error --location "$rust_raw/library/Cargo.lock" -o "$temp/std.lock"
sysroot_lib="$(rustc --print sysroot)/lib/rustlib/$target/lib"
if [[ ! -d "$sysroot_lib" ]]; then
  echo "The toolchain has no standard library for $target." >&2
  exit 1
fi
find "$sysroot_lib" -maxdepth 1 -name 'lib*.rlib' | sed -E 's|.*/lib(.*)-[0-9a-f]+\.rlib$|\1|' | LC_ALL=C sort -u > "$temp/std-libs"
awk '/^\[\[package\]\]/ { if (name != "" && source != "") print name, version, checksum; name = version = source = checksum = "" }
  /^name = / { name = $3 } /^version = / { version = $3 } /^source = / { source = $3 } /^checksum = / { checksum = $3 }
  END { if (name != "" && source != "") print name, version, checksum }' "$temp/std.lock" | tr -d '"' > "$temp/std-crates"
while read -r name version checksum; do
  case "$name" in
    getopts | rustc-literal-escaper) continue ;;
  esac
  if ! grep -qx "${name//-/_}" "$temp/std-libs"; then
    continue
  fi
  dirs=("$cargo_home"/registry/src/*/"$name-$version")
  dir=${dirs[0]}
  if [[ ! -d "$dir" ]]; then
    curl --fail --silent --show-error --location "https://static.crates.io/crates/$name/$name-$version.crate" -o "$temp/$name.crate"
    printf '%s  %s\n' "$checksum" "$temp/$name.crate" | shasum -a 256 -c - > /dev/null
    tar -xzf "$temp/$name.crate" -C "$temp"
    dir="$temp/$name-$version"
  fi
  print_crate "$name" "$version" "$(sed -n 's/^license = "\(.*\)"$/\1/p' "$dir/Cargo.toml")" "$dir"
done < "$temp/std-crates"

# A WASI module links the toolchain's self-contained wasi-libc, from the wasi-sdk release Rust's
# dist builder names.
if [[ -f "$sysroot_lib/self-contained/libc.a" ]]; then
  sdk=$(curl --fail --silent --show-error --location "$rust_raw/src/ci/docker/host-x86_64/dist-various-2/Dockerfile" \
    | grep -oE 'wasi-sdk-[0-9]+' | LC_ALL=C sort -u)
  if [[ $(wc -l <<< "$sdk") -ne 1 ]]; then
    echo "Rust's dist builder names no single wasi-sdk release: $sdk" >&2
    exit 1
  fi
  git clone --quiet --bare --filter=blob:none --depth 1 --branch "$sdk" https://github.com/WebAssembly/wasi-sdk.git "$temp/wasi-sdk"
  libc_commit=$(git -C "$temp/wasi-sdk" ls-tree HEAD src/wasi-libc | awk '{ print $3 }')
  libc_raw="https://raw.githubusercontent.com/WebAssembly/wasi-libc/$libc_commit"
  printf '# wasi-libc %s (Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT)\n\n' "$sdk"
  for file in LICENSE LICENSE-APACHE LICENSE-APACHE-LLVM LICENSE-MIT libc-top-half/musl/COPYRIGHT libc-bottom-half/cloudlibc/LICENSE fts/musl-fts/COPYING; do
    print_url "$file (WebAssembly/wasi-libc at $libc_commit)" "$libc_raw/$file"
  done
fi
