# Editor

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

Keep `AppProvider` and the outer shell mounted across account changes. Change `AppProvider.scope`
to replace its Redux registry and draft sessions while preserving only sidebar geometry and choice.
Retire owner-bound page and dialog state separately. Nested `AppShell` and `DeferredShell` reuse
the ancestor shell. An explicit `sidebarMount` attaches live controls to a deferred shell's target.

Notebook groups can set `pendingRows: 'none'` for browser-owned rows, or `'always'` for a genuinely
unknown remote list, including server paint. `emptyMessage` occupies a settled empty group's row.
The browser summary painter can fall back to the store's native summary key and admits each row
independently, so an unowned row need not wait for account admission.

`DeferredShell` paints native New and Open controls immediately and adopts an early action once
its host arrives. Only genuinely unknown list and account content uses placeholders.

Hosts can provide `pendingDraftPanel` to keep the selected host panel beside `DraftPending`.
It receives the destination's `draft` identity and `onClose`, never the previous notebook's action API.
The pending and loaded frames each render one host panel.
Closing a host panel clears the workspace mode even after its draft retires. Opening remains scoped
to the mounted draft, so a late asynchronous answer cannot revive a departed notebook.

## Notebook file selection

All notebook pickers share `NOTEBOOK_FILE_TYPES`, including the deferred sidebar's native control.
Offer `.md` and `text/markdown` rather than the compound `.typerion.md` extension so native pickers
can select notebook files. Keep `.ipynb` and `.py` available for conversion guidance.
The importer validates picked and dropped files before creating a draft. Ordinary Markdown keeps
the existing format error and opens nothing.

## Cold editor input

Standard keys and pasted text entered before CodeMirror loads are replayed when it mounts.
With Vim selected, the stand-in drops that input instead of replaying commands as source.
The mounted editor remains read-only until Vim's bindings and shared register are ready.

## Editor status

The exit hint and editor Vim mode share the cell's bottom padding. They are overlays, not layout rows.
The source stand-in and CodeMirror fill the source pane beside taller output. Mounting the editor
keeps the cell's height unchanged, and the blank source area remains editable.
The hint uses the existing `status` type size, `text.muted` color and `code` inset.
Keyboard focus or Tab inside the editor shows the hint. Escape dismisses it, and leaving the editor
resets it for the next focus session. Pointer-only editing stays quiet.
When both parts cannot fit, the hint takes priority and the whole mode indicator wraps out of view.
Dismiss the hint to see the mode again.
Every editor keeps the exit instructions in `aria-describedby`, including an empty example offer.
The visual hint is hidden from assistive technology and is never a live region.
Escape arms CodeMirror's Tab escape even when Vim consumes it to leave insert mode.
Data grids keep their shared floating Vim bar; editor modes stay inside their own cells.

## Edit and run orderings

`src/runOrderings.test.ts` uses fast-check 4.11.0 (MIT), seed `40402026`, and 50 sequences of at most
24 commands. It also preserves all 29 distinct readiness shrinks as named examples.
The colocated command fixture calls the real compiler, source ledger, admission, readiness, run planner,
execution selection, scheduler and control sessions. Node module realms and deterministic timer gates
stand in for iframe execution and message delivery. The fixture assigns the draft observation that
the React hook normally holds. It does not prove browser publication authority, host replacement,
or Python/R worker behavior.

Properties: drained queues leave no running cells, outdated marks match captured source/input closure,
checked plain-text edits and moves preserve readiness, and Run all matches independent evaluation of
valid final programs with no held cells. Blocked/held final programs are counted as inapplicable for
that last property, not as convergence passes. Source identity matters even when values are equal.
Settling edits alone does not promise fresh outputs. The spike's input-ownership property was dropped:
it modeled failed-input gating and live controls incorrectly, with no demonstrated engine fault.

`bun run --cwd packages/editor campaign --seed 40402026 --runs 5000` is manual only, never CI.
Each fresh Node worker replays at most 500 sequences from the same stream. On failure it shrinks and
prints the sequence and exact `--path` replay command. Keep the thin transport stand-in aligned with
`NotebookView` and the runtime when their admission or delivery contracts change.

## Sidebar row menus

On pointer devices, row menus appear on hover, keyboard-visible focus, or while open. Restoring
pointer focus after an outside click or item selection does not hold the row's active appearance.
Touch controls stay visible.

## History host slots

`historyVersionStatus` receives `{draft, versionId, visit}` and renders a passive first-line mark.
An undefined `versionId` names Current draft. The host owns its meaning and accessible name.
Use `StatusDot` from `ui` for the same status mark as the notebook sidebar.

`historyVersionMarker` supplies `checkHasColumn(draft)` and `render`, which receives the same context.
When the predicate is true, every retained version row reserves an `icon.xs` column, even when `render`
returns nothing. Otherwise no column is reserved. Each 44 px row keeps the time and status on its
first line, with storage and actor below. Both lines use `control.gap` between their items, with no
gap between lines. Actors truncate within the remaining room.
Current draft has only its vertically centered label and first-line status, never a second-line mark.
Visible words stay contiguous in the accessible name, followed by mark meanings.

`historyVersionTooltip` receives the same context and returns cached plain text or `undefined`.
Retained rows show only that contribution in their tooltip, with one status or storage fact per line.
The exact date remains on the `<time datetime>` element's accessible name and in the row's accessible
description, followed by the contribution. Rows without a contribution have no tooltip.
Current draft shows only the contribution. The row remains the only focus and touch target.

`visit` stays stable through preview, Back and metadata refresh, and changes on the next opening.
It is the mounted editor's counter, not a global identifier. Scope retained host snapshots to the draft
and controller lifetime as well as the visit.
