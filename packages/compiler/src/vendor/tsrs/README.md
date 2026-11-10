# tsrs

[tsrs](https://github.com/oxc-project/tsrs) is TypeScript 7's checker ported to Rust, built as
WebAssembly. Every file here but this one is exactly what `bun run tsrs:build` writes, so edit the build,
never these files:

- `tsrs.wasm`: built from release `v0.23.0`, commit `fc38431` (the full hash is in `COMMIT`), with
  `packages/compiler/scripts/tsrs/language-service.patch`, which adds a language service session.
- `core.js` and `core.d.ts`: the module's JavaScript host, from the same build.

`bun run tsrs:build --check` builds afresh and fails when any file here differs. It needs the Rust
toolchain the release pins, with its `wasm32-wasip1` target, and binaryen's `wasm-opt` 133. The script
names whatever is missing.

Licence: Apache-2.0 (`LICENSE`). tsrs is a derivative of TypeScript, and `NOTICE` carries both projects'
notices.
