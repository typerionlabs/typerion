# @typerionlabs/lua

LuaRocks packages for Lua cells. The compiler, runtime and editor use it to resolve a notebook's
LuaRocks pins into its lock, and to load the locked modules' source.

```ts
const {prepare} = createLuaPackageResolver(fetch, store);
const {resolved, sources} = await prepare(lock);
```

## Rules

- Source rocks come from the `rocks-moonscript-org/moonrocks-mirror` on jsDelivr, then raw GitHub.
  Dependencies resolve for Lua 5.4, backtracking across candidate versions.
- The lock records each archive's SHA-256, its module paths and every installed file's SHA-256.
  Loading recomputes them all and refuses any mismatch.
- Only pure-Lua `builtin` builds install. The parser evaluates static rockspec data and never runs
  package code. Native or Teal builds, external dependencies, patches, links in archives and other
  build systems are refused. `rock.ts` has the full list.

## Sources and licenses

Version matching and `builtin` discovery follow LuaRocks' `core/vers.lua` and `build/builtin.lua`, from
the [LuaRocks project](https://github.com/luarocks/luarocks) under the MIT license. ZIP and gzip
decoding use `fflate` (MIT), and Lua parsing uses `luaparse` (MIT).
