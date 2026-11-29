# Agent notes

Living conventions for this repo. Keep each rule short, and ask whether a new habit belongs here or in
`README.md`. `CONTEXT.md` is the glossary: use its terms in code, comments and commits.

## Purpose

This is Typerion's open core: the notebook format, its checkers, the runtime, the design system, the
editor, and a local app that creates, saves and runs notebooks in the browser. It also publishes
`@typerionlabs/check` and `@typerionlabs/typerion`.

Typerion's hosted service builds on this repo: it includes it as a git submodule and extends it, and
every rule here applies there too.

- **Core never knows who extends it.** No cloud imports, no `isHosted` checks. An extension plugs in
  through the extension points core defines: the store interface, the route, panel and menu slots, and the
  MCP tool list.
- **Nothing operational enters core:** moderation rules, providers, internal hosts, costs or abuse
  handling.
- **Plans and decisions live in Notion,** not in this repo. Code and its comments carry their own why.
- **Nothing about a maintainer's own setup:** no real machine or tailnet names, addresses, usernames
  or home paths in code, tests, docs or fixtures. Use generic ones, such as `mac.tail1234.ts.net`, and
  `milo` when a person's name is needed. A license's attribution is the exception.
- **Typerion looks, feels and behaves as it does today.** This repo is a clean rebuild of a working product, not a new app: keep its design, interactions, shortcuts and hard-won fixes, and improve the architecture underneath.

## Product principles

- **No leaky abstractions.** Authors write plain code in their language and never handle Typerion's
  machinery. When an author would have to do the right thing by hand, Typerion owns it in a shared
  layer.
- **Simple and unsurprising.** An API reads the way an author would guess it, its defaults are the
  common case, and it behaves the same in TypeScript, Python and R.
- **One look, feel and tone.** Anything new matches what exists: tokens, focus, spacing, light and
  dark, and short plain copy.
- **Accessible and touch-first by default,** never an option.
- **A clear error over a silent no-op.** An option that can't work says so and names what would.
- **Performance is a feature.** Pages load fast and still, with no layout shift, and stay on par with today's Lighthouse scores. Run heavy measurements once things are steady, not after every change.
- **Prefer the non-regrettable step.** Choose what can be undone or extended, and say which choices
  can't be.

## Toolchain

- **Vite+ (`vp`)** for checks, tests and builds, always through a `package.json` script: run
  `bun run <script>`, never `vp` directly, and never `bun test` (that's Bun's own runner). **Bun** for
  installs (`bun install`). Prefer the Bun or `vp` equivalent of any `npm`/`npx` command in upstream docs.
- **Latest stable versions** of every tool and library.
- **Validation, in two layers.**
  - **In your session, test what you changed.** After each meaningful chunk of work run, shortest
    first, stopping at the first failure:
    1. `bun run check`: format, lint, typecheck.
    2. `bun run comment-fmt:check`.
    3. The test files you added or edited, and the existing files that directly exercise the same
       component. One browser, unless the change is about another.
    4. `bun run fallow:audit`, with zero findings.
  - **The full run belongs to CI.** Every package's tests, its consumers, both apps' end-to-end suites
    and every browser run when a change reaches `main`. Do not run them in a session. A failure there
    gets a fix of its own.
  - **Run wider yourself only** when changing dependencies, the lockfile, root config or shared
    tooling: then `bun run test`.
- How to run the whole set by hand, and what each suite covers, is in `docs/development.md`.
- **Before every commit, review the change against this bar:**
  - Every test can fail for a real reason. Delete tests for cases that can't happen.
  - Comments say why, never restate the code, and follow **Comments** below.
  - A review finds no correctness, test-coverage, security or convention problems.

## Fallow

We run fallow strictly. A finding means reduce: delete dead code, merge a duplicate that must change in step (copies meant to diverge are fine, per **Components and reuse**), simplify the
function. Never suppress to make it pass.

- Exceptions live only in `.fallowrc.jsonc`, each with its reason as a config comment. Never an inline
  `fallow-ignore` in source.
- No baselines. Lean hard toward resolving a finding. Add an exception only when it truly makes sense, with its reason, and mention it in the report.

## TypeScript

- `type` over `interface`.
- `undefined` over `null`. Use `??` only to default `null`/`undefined`, and `||` only for booleans.
  Treating `''` or `0` as absent belongs in a named helper.
- Export only what another file imports. Module-private by default.
- `readonly T[]` for data passed through or read.
- Optional props (`prop?:`) where callers often omit the key; required `T | undefined` for internal
  call sites.
- No bare boolean parameters. Name the variants with a string-literal union.
- Shared types used in many places live in a workspace's `src/types/` modules, grouped by domain. No
  god files, and no one-type-per-file sprawl either.

## Imports and boundaries

Lint and the type checker enforce these, so a violation fails `bun run check`.

- **Within a workspace, import as `#/…`** (`#/*` → `./src/*`), with the `.ts`/`.tsx` suffix. No relative
  paths between `src/` files.
- **Across workspaces, import the package by name,** and only what its `exports` lists.
- `import type` for type-only imports.
- **Dependencies flow one way:** `format` and `python` underlie `compiler` and `runtime`. `python` owns
  the pinned Python loader, package resolver and wheel contract. `library` uses `format` and the
  compiler's resolver types. Apps and the CLI compose its resolver, so `compiler` and `runtime` never
  import `library`. `editor` builds on the compiler, runtime and `ui`; the apps build on `editor`.
  `runtime` may read `ui`'s plain-data `./palette` and its font files, never its components. A package
  declares what it imports in its `package.json`, and never a package above it.
- **A package exists only with two or more consumers, or a deploy boundary.** Otherwise it's a folder.

## File layout

Use 3-line section blocks, sentence case with a period:

```
/*
 * Section name.
 */
```

Order, omitting unused sections and never adding empty ones:

1. **Types.**, **Constants.**, **Schemas.**, **Inferred types.**
2. The entry: **Components.**, **Styles.**, **Recipes.**, **Config.**, **Script.**, **Store.** (a
   store's setup), **Slice.** (a slice, with **Selectors.** directly below it), or the exported
   factory or function.
3. **Hooks.**: every hook the module defines. A hook never sits under **Helpers.**
4. **Helpers.**: exported helpers first, then private ones, always last.

A lean single-export file needs no sections. A blank line sits above and below every section block,
so a block never touches code.

- **Tests:** a module with logic has one colocated `{module}.test.ts`, with sections Types.,
  Constants., Tests., Helpers. A module that needs both a Node and a browser suite adds
  `{module}.browser.test.ts` beside it. A module with no logic of its own (re-exports, types, config) needs
  none. Behavior tested at a higher layer still gets a unit test when its logic can fail on its own.
- A module's touch suite uses `{module}.touch.test.tsx` in a browser that starts as a touch screen.
- **Test support** shared across suites is `{name}.fixture.ts`, colocated with its domain.

## Comments

- **Why, not what.** Drop a comment that restates the code, the name, the type, or a convention that
  holds everywhere (sentence case, the design system's look).
- **A comment carries its own why,** never a pointer to `AGENTS.md` or a Notion page.
- **State intent positively,** and layer once: put the shared why on the constant or type, not on
  every caller.
- **Describe a thing by what it is,** never by what uses it today.
- **JSDoc** on exports and non-trivial helpers when the contract isn't obvious. One crisp line is often
  enough. No JSDoc on module-private types.
- **`@sideEffect`** flags every non-pure function in a short clause ("Writes D1.", "Mutates `cell`.").
  Pure functions get none.
- Backtick identifiers in comments. Short sentences; avoid semicolons and em dashes.
- `comment-fmt` enforces the formatting.

## Naming

- **Boolean values** start with `is`, `has`, `can` or `should`: `isOpen`, `hasError`, `canPublish`.
  Never a bare adjective or state noun (`enabled`, `open`).
- **Those words name values, never functions.** A function starts with a verb, and one that returns
  a boolean follows it with the question: `checkIsOpen()`, `readHasJournal()`, `computeIsOverBudget()`,
  `parseIsEnabled()`, `selectIsOpen`, `useIsOnline`. The one exception is a type guard:
  `isCell(value): value is Cell`.
- **Pick the verb for what the function does.** For example, `check` inspects, `compute` or `calc`
  works a value out, `read` fetches, `parse` interprets and `find` searches. Use any of these where
  it fits, and any other verb that says it better: the list is neither required nor complete. What to
  avoid is reaching for one verb, such as `check`, out of habit when another describes the function.
- Name a thing for what it is, not where it lives.
- Context-readable locals: `cellId`, not `id` or `x`, outside tiny scopes.
- A `.tsx` whose entry is a component is PascalCase, named for that component. Framework-named files
  (routes) are exempt.
- Module-scope functions are `function` declarations. Arrows live inside closures.
- No `forEach`: use `for…of` or array helpers. Always brace blocks. No nested ternaries.

## Design system and styling

We use **Panda CSS v2** exactly as its docs recommend. When a choice isn't covered here, follow
Panda's docs; don't invent a pattern.

- **Prefer real cached or recorded content.** Use a skeleton only for an unknown answer with a
  noticeable wait, and the empty state when emptiness is known. Each component owns its pending
  form, shares its real layout rules and tests that the swap moves nothing.

- **Tokens:** a palette under `theme.tokens`, plus role-named semantic tokens with a value for every
  mode (`_dark`, `_osDark`, `_highContrast`, `_moreContrast`). Whole alternative palettes use `themes`
  and `defineThemeContract`. A new raw value is a design-system change and goes in the tokens.
- **`ui` is the design system.** Its components use config recipes and slot recipes. Apps consume it
  through `designSystem`, built with `panda lib`; never hand-add a preset, `importMap` or
  `buildinfo`.
- **Static extraction:** no dynamic values in `css()`. A runtime value goes through a CSS variable set
  with `style`.
- **React Aria states:** our `_hover` and `_focus` conditions match `data-hovered` and `data-focused`,
  so touch devices never get sticky hover.
- **`styled-system` is generated** per package and gitignored. `ui` builds first.
- **Lint:** `@pandacss/eslint-plugin` runs through Oxlint `jsPlugins`, with each rule listed:
  `no-dynamic-styling`, `no-invalid-token-paths`, `file-not-included`, `no-invalid-nesting`,
  `extraction-diagnostics`, `prefer-token`, `no-primitive-token`.
- **Ask the Panda MCP server** (`.mcp.json`) for tokens, recipes and patterns before styling
  anything.
- Panda v2 is pinned, with its MCP server at the same version. Read the changelog before every
  upgrade.

## Components and reuse

- **The React Compiler memoizes for us.** Write plain components with no manual `useMemo`,
  `useCallback` or `memo`, and keep to its rules (no reading refs during render); lint enforces them.
- **Prefer WET to DRY, with judgment.** A second copy is fine while the two may still diverge.
  Extract when copies must change together, or on the third use. Go DRY at once for design-system
  primitives, tokens, and anything that must never drift, such as validation or security checks.
  Before adding a component, search `ui` and the editor.
- **`ui` owns every primitive.** Each wraps React Aria, even when the wrapper is thin, and fixes our
  defaults once: touch targets, focus rings, the tooltip on an icon-only control. Callers pass only
  what varies.
- **Compose, don't configure.** Props such as `variant`, `size` and `tone` change how a component
  looks, never what it does. When something needs its own structure, behavior or accessibility
  contract, make it a component that renders the primitive and sets what it needs. Do not add another
  value to the primitive's props. A specific component contains a general one.
- **One icon component:** `<Icon glyph={…} label="…" />`. Pass the glyph itself, so only used icons
  ship.
- **Lint bans,** outside `ui`: importing `react-aria-components`, raw SVG icons, and raw colors.
- **Buttons:** one family. Icon-only only for a universal glyph (×, ⋯, ▶, a gear) or a control
  repeated on every item of a list; never for a mode, a primary or destructive action, or anything met
  for the first time. The one exception is the editor's Edit and Preview: a pencil and an eye, each
  named and with its tooltip. Sentence case everywhere.
- **Shortcuts:** the same few, lasting shortcuts as today, through TanStack Hotkeys. Add one only
  when it earns a permanent place.
- **Copy:** one short, intent-level sentence. Check it at desktop and phone widths.

## State

- **Client state: Redux Toolkit,** following the official Redux Style Guide. Slices,
  `createEntityAdapter` for collections, memoized selectors, one store per request on the server.
  No RTK Query.
- **State lives in `src/state/`,** apart from components: the store's setup, one module per slice
  (its slice, actions and selectors), and typed hooks. Components import from it; it never imports
  components.
- **The runtime is its own engine.** Cell values, signals and re-runs never enter Redux. Redux holds
  the app and editor state around them.
- A browser API (`matchMedia`, online status) is read through one shared helper, never a fresh
  `useSyncExternalStore`.

- **Shared helpers live in `src/lib/`,** grouped by domain. A helper with one caller stays in its
  module's **Helpers.** section.

## Data and validation

- **Server state: TanStack Query.** It is the only place that retries.
- **HTTP: ky, through one thin client per service** in `src/lib/`, which fixes our defaults once:
  base URL, `retry: 0`, timeout, the typed error, and valibot parsing of every body. Callers never
  call ky directly.
- **valibot** is the only schema library. Parse untrusted data once, at the trust boundary, with
  `v.safeParse`, then pass typed data inward. ky's `.json()` is never trusted as is.
  - A schema with one consumer lives in that module's **Schemas.** section, with its inferred type
    under **Inferred types.** directly below.
  - Schemas shared within a workspace live in its `src/schemas/`.
  - A schema shared across workspaces lives in the package that owns the data it describes, exported through that package's `./schemas` subpath: notebook-shaped data in `format`, runtime messages in `runtime`, tool inputs in `agent`. No grab-bag schemas package.
  - Schemas are strict: `v.optional` only where the data really omits the field.

## Configuration

- **Config comes from the environment, as in a [twelve-factor app](https://12factor.net/config).**
  Code branches on what its config says, never on which environment it's in: no `isProd`, `isDev` or
  environment-name checks. Name the behavior instead, such as a mail transport (`capture` or a
  provider) or a sandbox origin template. Dev tooling may detect the machine, such as a running
  Tailscale, and turns what it finds into config.
- **The environments:** pure localhost, the tailnet (dev on this machine, reached from another device),
  staging and production. Localhost and the tailnet share one dev config: `bun run dev` serves
  localhost, and `bun run dev:tailscale` (or `--tailscale`) also serves the tailnet, deriving its
  origins from Tailscale.
- **Use the runtime's own loading, never a hand-written parser.** Bun loads `.env`, `.env.<NODE_ENV>`
  and `.env.local` by itself; a file elsewhere, such as one every worktree shares, is passed with
  `bun --env-file=<path>`. A value already in the shell wins over the file.
- **Browser code reads only `import.meta.env.VITE_*`.** Vite puts nothing else in the bundle.
- **Published packages read no environment.** They take what they need as arguments or options, so
  they run the same under Node and Bun.
- **Core needs no secrets.** `.env` files are gitignored; a committed `.env.example` lists each
  variable's name and purpose, never a value, and is added with the first variable.
- **Parse config once, at startup, with valibot,** and fail with the variable's name when one is
  missing or malformed.

## Testing

- **Test each behavior at the lowest layer that can catch its failure:**
  - Vitest for logic.
  - Vitest browser mode for `ui` components, so React Aria's focus and keyboard are real.
  - Playwright only for flows that need the whole app.
- **A session proves its own change. CI proves the rest.** Wide local runs repeat work CI already does
  and queue every other session behind one machine.
- **Tests read dependencies from one machine cache**, shared by repositories and worktrees.
  `bun run test-assets` fills and prunes it. `TYPERION_TEST_ASSETS` moves it. Warm tests need no network.
- **Wait on a condition, never a sleep.** Use native events, state, or fake time for timer behavior.
- **Count work before timing it.** A wall-clock budget carries `@timing`, explains why time matters,
  and runs alone through `bun run test:timing`, with one worker. Functional suites exclude it.
- **A test that passes alone and fails in a suite has a bug to find**, not a flake to retry.
- **Run a new e2e spec twice before it lands.**
- `bun run e2e` serves the app on 5390 and its sandboxes on 5391. `TYPERION_E2E_PORT` moves both, such
  as `TYPERION_E2E_PORT=5420 bun run e2e`.
  Pick a pair nothing else is using.
- **A test earns its place.** It fails without its change, and covers a failure we could actually
  ship. No tests for cases that can't happen.
- **axe** runs on every `ui` component and every Storybook story from the start.
- **Storybook** per workspace (`ui`, `editor`), composed by `tools/storybook`, which holds no stories.
  A story shows only controls that change it: omit Storybook's inferred no-op controls on purpose.
- **A story belongs to the component it shows.** A story file is named for its component and shows
  that component's states. A composite gets its own file, and never sits under a component it merely
  uses.
- **A story shows one state of its component,** such as hovered, disabled, open or empty. A story that
  compares looks or sizes labels every sample.

## Accessibility and touch

- Keyboard, screen readers, high contrast and reduced motion work everywhere.
- Touch targets are at least 44 px on coarse pointers. Hover styling is gated to devices that hover.
- A disabled state must read as unavailable on touch, not just on hover.
- No per-browser layout hacks. Fix the shared layer.

## Scripts

- **Add a script only when something needs it.** No script survives because it once proved something.
- `package.json` keys are sorted.
- **`docs/scripts.md` lists every script and what it does.** Change it in the same commit as the script. A
  test fails when the table and `package.json` disagree.

## Commits

- One gitmoji commit per coherent change, with the emoji itself (✨, not `:sparkles:`) and a
  sentence-case subject that says why.
- No trailers. Never add `Co-Authored-By`, `Assisted-by`, session links, or any other mark of the tool
  that wrote the change.

## Fail fast and anti-bloat

- **Fail loudly and early.** Throw with a clear message when required config, data or DOM is missing.
  No plausible-looking placeholders.
- **Every file, dependency, script, test and doc earns its place.** When in doubt, leave it out.
- **Dependencies are ones we vouch for.** Few, pinned, and no GPL code bundled.

## Keeping this file useful

When we lock in a new convention, ask whether it belongs here. Say what we use. Add a "don't" only where the wrong path is the likely one. Keep each rule short; this file is read
by every agent on every task.

Behavior documentation goes in `docs/` by subsystem or the package's README, never the root README.
