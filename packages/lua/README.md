# @typerionlabs/lua

LuaRocks packages for Lua cells. This package resolves a notebook's LuaRocks pins into its lock, then
loads the locked modules' source for the runtime. The compiler, runtime and editor use it.

- `createLuaPackageResolver(fetch, store)` resolves the lock's LuaRocks roots and their dependencies
  for Lua 5.4.
- `loadLuaPackageFiles(environment, fetch, store)` returns the source of every locked module.
- `listLuaPackageVersions` lists a package's versions on the mirror.

## Resolving

The resolver reads source rocks from the official `rocks-moonscript-org/moonrocks-mirror` on jsDelivr,
then from raw GitHub. It records each source archive's SHA-256, its module paths and a SHA-256 for each
installed file.

- Resolution backtracks across candidate versions. When a later package fails, its own error
  propagates, not wrapped under packages selected earlier.
- A saved closure is checked and reused until its root pins change.
- Loading checks the archive, derives its installed files and module providers again, and compares
  every file hash and provider with the lock before it returns any source.

## What installs

The installer accepts static rockspec data and LuaRocks `builtin` builds that install Lua modules,
including `build.install.lua`. It reads source folders, nested ZIP archives, and plain or gzip tar
archives inside source rocks.

Tar extraction installs regular files. It skips folders and global pax headers, and applies per-file
pax paths and sizes and GNU long names. It refuses links, GNU long-link records, sparse files and any
other entry it can't represent, rather than leaving them out.

The installer refuses:

- function calls and other executable rockspec expressions it doesn't support
- native or Teal compilation
- external and build dependencies
- platform-specific requirements
- install directives for anything but Lua, patches, and other build systems

These are limits of this installer. A refused rock doesn't necessarily contain compiled code.

## Reading rockspecs

The parser never runs package code. It evaluates static literals, local bindings, concatenation,
equality, short-circuit expressions, conditional table-field assignments, and string formatting
limited to `%s` and `%%`.

## Sources and licenses

Version comparison and prefix constraints follow LuaRocks' `core/vers.lua`, and automatic `builtin`
discovery follows `build/builtin.lua`. Both come from the
[LuaRocks project](https://github.com/luarocks/luarocks), under the MIT license. ZIP and gzip
decoding use `fflate` (MIT), and Lua parsing uses `luaparse` (MIT).
