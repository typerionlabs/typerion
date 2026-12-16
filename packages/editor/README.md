# @typerionlabs/editor

The notebook editor and reader pages, and the app shell around them. It builds on the compiler, the
runtime and `ui`. An app such as `apps/local` mounts `AppProvider` and `AppShell` from
`@typerionlabs/editor/app`, gives them a store, and adds its own routes, panels and menu items through
slots.

[Editor behavior](../../docs/editor.md) explains how editing and runs work.
[Presentation](../../docs/presentation.md) covers app chrome and readers,
[Extending the app](../../docs/extending.md) the host extension points, and
[Notebook versions](../../docs/versions.md) the History slots.

## Scripts

Run with `bun run --cwd packages/editor <script>`. See [repository scripts](../../docs/scripts.md#editor-workspace).

| Script      | What it does                                                                       |
| ----------- | ---------------------------------------------------------------------------------- |
| `campaign`  | Runs a manual, bounded Node ordering campaign with seed and failure replay output. |
| `codegen`   | Generates Panda styles and the design-system library.                              |
| `dev`       | Generates styles and watches the library.                                          |
| `storybook` | Serves editor stories on port 6007.                                                |
| `test`      | Runs Node and browser suites after building runtime pages.                         |
| `test:node` | Runs only Node suites, with optional file filters.                                 |
| `typecheck` | Checks TypeScript without emitting files.                                          |

## Rules

- **Keep the shell mounted across account changes.** Changing `AppProvider.scope` replaces the Redux
  registry and draft sessions, and keeps only the sidebar's geometry. Retire owner-bound page and
  dialog state yourself.
- **A late answer never revives a notebook that has gone.** Host panels and actions stay scoped to the
  mounted draft.
- **Input typed before CodeMirror loads isn't lost.** The stand-in replays it when the editor mounts,
  except under Vim, where it drops it instead of running keys as source.
- **Notebook pickers offer `.md`,** not `.typerion.md`, which native pickers can't select. They share
  `NOTEBOOK_FILE_TYPES`.
- **Overlays never change layout.** The exit hint and the Vim mode share the cell's bottom padding.

## Edit and run orderings

`src/runOrderings.test.ts` runs 50 seeded command sequences through the real compiler, scheduler and
run planner, and keeps every past readiness shrink as a named example. It checks that drained queues
leave nothing running and that Run all matches a fresh evaluation. It doesn't cover browser
publication or Python and R workers.

For a longer search, `bun run --cwd packages/editor campaign --seed 40402026 --runs 5000`. It's manual,
never CI, and prints a replay command on failure. Keep its transport stand-in in step with
`NotebookView` and the runtime.
