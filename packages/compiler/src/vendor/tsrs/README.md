# tsrs

[tsrs](https://github.com/oxc-project/tsrs) is TypeScript 7's checker ported to Rust, built as
WebAssembly. These files are vendored unchanged from Typerion's proof of concept:

- `tsrs.wasm`: built from release `v0.18.0`, commit `5f92808` (the full hash is in `COMMIT`), with a
  patch that adds a language service session. The proof of concept's `scripts/tsrs/` holds the build
  script and the patch.
- `core.js` and `core.d.ts`: the module's JavaScript host, from the same build.

Licence: Apache-2.0 (`LICENSE`). tsrs is a derivative of TypeScript, and `NOTICE` carries both projects'
notices.
