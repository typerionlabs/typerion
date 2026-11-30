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

## Cold editor input

Standard keys and pasted text entered before CodeMirror loads are replayed when it mounts.
With Vim selected, the stand-in drops that input instead of replaying commands as source.
The mounted editor remains read-only until Vim's bindings and shared register are ready.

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

## History host slots

`historyVersionMarker` receives `{draft, versionId, visit}`. An undefined `versionId` names Current draft.
Render passive content, or nothing for an unmarked row. Keep the glyph non-shrinking inside the slot,
and let its text truncate. The slot reserves at least `icon.xs`. Every metadata row uses `control.gap`.
Complete short actors take priority over marker text. Longer actors use the room beside the marker,
and drop out only below the measured `historyActorFloor` (4ch). Width, not the presence of a marker,
decides visibility. The full omitted actor follows the visible marker in the accessible name for
voice control. Unmarked rows and all 64 px row boxes stay unchanged.

`historyVersionTooltip` receives the same context and returns cached plain text or `undefined`.
Retained rows show it on a new line after their exact date. The accessible description separates
the two phrases with a period. Current draft shows only the contribution. The existing row remains
the only focus and touch target. Marker contents still own their accessible description.

`visit` stays stable through preview, Back and metadata refresh, and changes on the next opening.
It is the mounted editor's counter, not a global identifier. Scope retained host snapshots to the draft
and controller lifetime as well as the visit.
