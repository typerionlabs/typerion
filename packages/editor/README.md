# @typerionlabs/editor

The notebook editor and reader pages, and the app shell around them. It builds on the compiler, the
runtime and `ui`. Apps such as `apps/local` compose it through `@typerionlabs/editor/app` and extend it
through the store, route, panel and menu slots in [Extending the app](../../docs/extending.md).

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

## Persistent shell and owner scopes

Keep `AppProvider` and the outer shell mounted across account changes. Changing `AppProvider.scope`
replaces its Redux registry and draft sessions, and keeps only the sidebar's geometry and choice.
Retire owner-bound page and dialog state separately. A nested `AppShell` or `DeferredShell` reuses the
ancestor shell. An explicit `sidebarMount` attaches live controls to a deferred shell's target.

A notebook group can set `pendingRows: 'none'` for browser-owned rows, or `'always'` for a remote list
that is truly unknown, including at server paint. `emptyMessage` fills a settled empty group's row.
The browser summary painter can fall back to the store's native summary key and admits each row on
its own. An unowned row doesn't wait for account admission.

`DeferredShell` paints native New and Open controls at once and adopts an early action once its host
arrives. Only list and account content that is truly unknown uses placeholders.

A host can pass `pendingDraftPanel` to keep its selected panel beside `DraftPending`. It receives the
destination's `draft` identity and `onClose`, never the previous notebook's action API. The pending
and loaded frames each render one host panel. Closing a host panel clears the workspace mode even
after its draft retires. Opening stays scoped to the mounted draft: a late asynchronous answer can't
revive a notebook that has gone.

## Notebook file selection

Every notebook picker shares `NOTEBOOK_FILE_TYPES`, including the deferred sidebar's native control.
Pickers offer `.md` and `text/markdown`, not the compound `.typerion.md` extension, which native
pickers can't select. `.ipynb` and `.py` stay available for conversion guidance. The importer validates
picked and dropped files before it creates a draft. Ordinary Markdown gets the existing format error
and opens nothing.

## Cold editor input

Standard keys and pasted text typed before CodeMirror loads replay when it mounts. With Vim selected,
the stand-in drops that input instead of replaying commands as source. The mounted editor stays
read-only until Vim's bindings and shared register are ready.

## Editor status

The exit hint and the Vim mode indicator share the cell's bottom padding. They are overlays, not layout
rows.

- The source stand-in and CodeMirror fill the source pane beside taller output. Mounting the editor
  keeps the cell's height, and the blank source area stays editable.
- The hint uses the `status` type size, `text.muted` color and `code` inset.
- Keyboard focus or Tab inside the editor shows the hint. Escape dismisses it, and leaving the editor
  resets it for the next focus. Pointer-only editing shows nothing.
- When both don't fit, the hint wins and the whole mode indicator wraps out of view. Dismissing the hint
  shows the mode again.
- Every editor keeps the exit instructions in `aria-describedby`, including an empty example offer.
  The visual hint is hidden from assistive technology and is never a live region.
- Escape arms CodeMirror's Tab escape even when Vim consumes it to leave insert mode.
- Data grids keep their shared floating Vim bar. Editor modes stay inside their own cells.

## Edit and run orderings

`src/runOrderings.test.ts` uses fast-check 4.11.0 (MIT), seed `40402026`, and 50 sequences of at most
24 commands. It also keeps all 29 distinct readiness shrinks as named examples.

The colocated command fixture calls the real compiler, source ledger, admission, readiness, run
planner, execution selection, scheduler and control sessions. Node module realms and deterministic
timer gates stand in for iframe execution and message delivery. The fixture assigns the draft
observation the React hook normally holds. It doesn't prove publication authority in the browser, host
replacement, or Python and R worker behavior.

The properties:

- Drained queues leave no running cells.
- Outdated marks match the captured source and input closure.
- Checked plain-text edits and moves preserve readiness.
- Run all matches independent evaluation of valid final programs with no held cells. Blocked or held
  final programs count as inapplicable for this property, not as passes.

Source identity matters even when values are equal. Settling edits alone doesn't promise fresh outputs.

`bun run --cwd packages/editor campaign --seed 40402026 --runs 5000` is manual only, never CI. Each
fresh Node worker replays at most 500 sequences from the same stream. On failure it shrinks, then prints
the sequence and the exact `--path` replay command. Keep the thin transport stand-in in step with
`NotebookView` and the runtime when their admission or delivery contracts change.

## Sidebar row menus

On pointer devices, a row's menu appears on hover, on keyboard-visible focus, or while open. Restoring
pointer focus after an outside click or item selection doesn't hold the row's active look. Touch
controls stay visible.

## History host slots

`historyVersionStatus` receives `{draft, versionId, visit}` and renders a passive first-line mark. An
undefined `versionId` means Current draft. The host owns the mark's meaning and accessible name. Use
`StatusDot` from `ui` for the same mark as the notebook sidebar.

`historyVersionMarker` supplies `checkHasColumn(draft)` and `render`, which receives the same context.
When the predicate is true, every retained version row reserves an `icon.xs` column, even when `render`
returns nothing. Otherwise no column is reserved.

- Each 44 px row keeps the time and status on its first line, with storage and actor below. Both lines
  use `control.gap` between items, with no gap between lines. Actors truncate within the room left.
- Current draft has only its vertically centered label and first-line status, never a second-line mark.
- Visible words stay together in the accessible name, followed by the marks' meanings.

`historyVersionTooltip` receives the same context and returns cached plain text or `undefined`.

- A retained row's tooltip shows only that text, with one status or storage fact per line.
- The exact date stays on the `<time datetime>` element's accessible name and in the row's accessible
  description, followed by the tooltip text. A row without text has no tooltip.
- Current draft shows only the tooltip text. The row stays the only focus and touch target.

`visit` stays stable through preview, Back and a metadata refresh, and changes on the next opening. It
is the mounted editor's counter, not a global identifier. Scope retained host snapshots to the draft
and controller lifetime as well as the visit.
