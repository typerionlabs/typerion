# Runtime execution and recording

Contributor reference for how the runtime behaves today. To write notebooks, start with the
[author guide](../packages/library/src/guide/start.md).

The runtime, `@typerionlabs/runtime`, runs a built notebook in the browser. The page talks to it
through `RuntimeHost`, which loads a sandboxed frame on a separate origin. Cell code runs in a hidden
runtime frame inside it. JavaScript and SQL cells run there directly. Python, R and Lua cells run in
language workers, called lanes. Each view a cell draws gets its own visible frame.

A reader page can also show a recording: the output of an earlier run, saved beside the notebook.
The recording shows at once, with every box at its final size, and live results replace it as the
runtime catches up.

- `RuntimeHost`: the page's API, with `run`, `startCells`, `stopCell`, `dropCells` and `renameCell`.
- Lanes: one worker per native language. `LANE_LANGUAGES` in `src/sandbox/runtime.ts` lists each
  lane's startup, imports, packages and error wording.
- `@typerionlabs/runtime/recording`: captures a run as a portable record and reads one back.
- `@typerionlabs/run`: drives a Playwright page to record it, prove native drawings and shoot its
  preview card.
- `@typerionlabs/library/records`: reads the library's committed records.

## Running cells

`RuntimeHost.run(cells, moduleUrlByPackage, options)` admits the complete notebook and runs every
cell. Two options narrow what runs:

- `heldCells` holds those cells and their dependents. A held cell keeps its last run, frame,
  controls and picks. The editor sends a cell without readable compiled JavaScript as a held
  `RunCell` with no body.
- `execute` runs only those root bodies. Unselected JavaScript cells keep their modules and effects.
  Every non-held reader of an executed cell must also execute.

`startCells(names)` starts pending targets and their inputs once, without replacing the manifest.
An unknown name refuses the whole call. The host starts a held cell when the reader reaches it.
Becoming visible does not start it. Visibility governs only clock ticks and animation frames.

`stopCell` fails a running Python or R cell and retires its worker. Later cells get a fresh worker,
and earlier cells rerun when their lost values are needed. `dropCells` retires runs, effects,
controls, picks and queued work. `renameCell` moves an unedited cell that ran to its new name
without running it. Its values, controls and view frame follow. A native lane keeps the old name's
objects until the cell runs again.

Requests carry their manifest and cell incarnations. Work queued under a dropped name never revives
when the name returns.

### Imported notebooks

Hosts pass `RunDependencies` in `run`'s `dependencies` option, from the compiler's
`built.dependencies`. The runtime checks each module's import list against its compiled JavaScript
before any dependency body starts, and never resolves notebook imports again. Imported cells run
under their canonical module identities, each with its own npm URLs. SDK aliases bind to the
consuming cell's controls, effects and view. A shared private prerequisite runs once and stays while
any root needs it.

Python and R read constants sets through the same value model as cells, for example
`from typerion.constants.astronomy import ASTRONOMICAL_UNIT` and
`typerion.constants.math::GOLDEN_RATIO`.

### Loading and rejected runs

Lanes report engine download, startup and package preparation as `loading` replies. The runtime
forwards `cell-loading` only while that run is current. The editor shows it as the empty output's
muted hint, inside the box the output already reserves. Published readers keep empty outputs
collapsed.

When the runtime rejects a page's message, cells waiting on it fail and keep their previous results.
The page shows one plain notice, and the schema's reason goes to the developer console. The page and
runtime exchange no version identifier. A rejection does not mean they are different builds. The
editor's **Try again** replaces the sandbox frame, restores controls and picks, and reruns without
reloading.

## Values across languages

Values cross between languages through one shared value model.

- **Large Python exports.** A Python export longer than 100 items stays a live Python object until
  another language imports it. Then the runtime freezes just the names that importer reads. An
  oversized value fails that importer, not the producer. R and Lua exports cross eagerly.
- **Missing data.** Present-but-missing data crosses as `null`: SQL `NULL`, data-cell blanks, Python
  `None` and R `NA`. Absent optional values stay `undefined`. A Lua `nil` field leaves as an absent
  property, but declared table columns still send `null`.
- **Calendar days.** A calendar day is a JavaScript `Date` at UTC midnight with a non-enumerable
  `__typerionCalendarDate` marker. Python receives `datetime.date`, R `Date` and SQL `DATE`. A
  midnight timestamp stays a timestamp. Days and timestamps in one data column are an error.
- **Timestamps.** A naive timestamp means UTC. A zoned one keeps its instant, not its zone. Crossing
  through JavaScript drops precision below a millisecond.
- **Clock times.** Times of day cross as `{__typerionTime: string}`, keeping their textual precision.
  R receives text, because base R has no time-of-day type.

`src/lib/calendar.ts` holds the calendar rules, including formatting and chart picks.

## Cell output

**Controls.** An author run keeps a reader's moves while the control's declared default is unchanged
and the kept value still fits. Otherwise the control resets to its default. Published readers send
`controlRetention: 'reader'`, which keeps the same rule when upstream moves change a computed range.

**Failures.** `cell-failed` can carry `cause: 'package-load'` and a `package: {ecosystem, name}`,
each only when known. Package names come from what actually failed, never from the cell's import
list. TypeScript, Python and R share one package-load diagnostic shape. A failed download keeps the
pin. A changed artifact asks the author to change the lock, and never changes the pin itself.

**Console.** The common `console` methods reach the cell's Console output in a bounded text form.
Assertions, counters, timers and traces stay in the browser console.

**Python figures.** Plotly's and Altair's `show()` and `display()`, and `IPython.display.display`,
take the same path as `typerion.view.chart()`. No IPython session is needed.

**Views.** The browser-global bridge lets ordinary DOM APIs work on elements in visible views,
including `getComputedStyle` with theme colors. Canvas views draw at the screen's density, capped in
`src/sandbox/viewApi.ts`. A self-sized renderer reads `size.get().pixelRatio`.

## Sandbox origins and credentials

Sandbox and runtime-files responses send `Origin-Agent-Cluster: ?1`. It hints at resource isolation,
does not enable cross-origin isolation, and leaves the content security policy alone. Python
chart-font fetches and module-worker loads omit credentials. Author fetches keep their own options.
The local sandbox servers neither read nor set cookies.

## Recording

A record is a JSON manifest plus content-addressed assets: figures, whole tables and pictures. Three
layers produce and use it:

1. `@typerionlabs/runtime/recording` captures one run from a `RuntimeHost` and reads a record back.
2. `@typerionlabs/run/record` drives a reader page in Playwright, sizes every frame and takes
   pictures.
3. A reader given a record shows it before its runtime exists, then hands off to live results.

### Capturing a run

`@typerionlabs/runtime/recording` captures from one fresh `RuntimeHost`:

1. Compute the identity: `computeRecordedSourceHash(notebook, dependencySources)`, with every
   transitive notebook dependency, and `computeRecordedFrameCssHash(frameCss)`.
2. Right after `host.run` returns, create `createFirstRenderCapture({runId, identity})` and forward
   the host's messages to `capture.observe`. Readers use `computeRecordingCells(source)` from
   `@typerionlabs/editor/recording` to leave out prose and hidden outputs.
3. Call `capture.finish(sizingByCell)`. Each cell keeps its first finished, failed or skipped
   output. Expected cells with no result land in `omitted`.
4. Persist the `manifest` and `assets` from `serializeRecordedView(snapshot)`. Figures become
   separate SHA-256-addressed assets.

`readRecordedView(manifest, identity, readAsset)` checks the source hash before loading any figure,
and answers `{snapshot, frames}`. `frames` is `'other'` when the record's heights were measured with
different frame CSS. Only heights depend on frames, and such a record still reads in full. A host can
re-record it when convenient. `readFramePagesText()` from `@typerionlabs/runtime/pages` is the text
a host hashes for `frameCssHash`.

A snapshot holds what a reader saw: export previews, bounded logs, controls, legends, displays,
measured sizes and one page of each table. Recorded exports are previews, not runtime inputs.
Downstream code never runs from them.

### Recording a page

`preparePageRecording(page)` from `@typerionlabs/run/record` marks a Playwright page before it
navigates. `recordPage(page, options)` runs every cell at once, sweeps each frame's width to measure
its heights, and answers the manifest and assets. A page takes part only when its `NotebookReader`
has a `recordingIdentity`. The manifest names what didn't finish: `unfinishedOutputs`, `unsized` and
`stuck`. The caller decides whether to keep the record.

Each figure gets a picture, a saved image shown until the live drawing replaces it. Pictures that
aren't native are captured at the widths a reader's figure box takes (`RECORDED_PICTURE_WIDTHS`).
They show only in a box close to one of those widths. Any other box shows the pending form at its
reserved height. `recordPage` takes `pictureSignal`, `pictureTimeoutMs` and `pictureConcurrency` to
bound picture capture. A failed picture leaves only itself out. Admission runs in cell order, and
the record is the same at any concurrency. A reader loads the first few pictures with the page and
the rest as they near the screen.

### Native drawings

A native drawing is an SVG of a chart renderer's own output, proven to draw the same as the live
chart at every width and in every appearance. Vega-Lite and Altair records use it. The reader paints
it even with scripts disabled. Other libraries use raster pictures.

The manifest's `display.native` descriptor holds all six appearances, the shipped fonts the SVG
embeds, a fixed envelope that sets the reserved height at any width, and an eligibility verdict.
`@typerionlabs/run/drawing-guard` computes that verdict. It compares the first held surface, the
first live drawing and the settled drawing across `RECORDED_DRAWING_WIDTHS`, which cover each known
layout boundary. Add widths for each new renderer-specific boundary. In `packages/run/src/record/`,
`nativeDrawing.ts` holds the proof widths and `drawnContent.ts` the tolerances.

A drawing qualifies only when nothing about it can change between readers. Responsive layouts,
compositions, remote data, local-time axes and custom fonts stay pending. So do figures whose cell or
inputs use the network, clocks or randomness. An input change drops the picture at once. An
ineligible chart shows the shared pending spinner in its reserved box.

### How a reader shows a record

A reader given a record shows each frame's box at its recorded height before the runtime exists.
Recorded results stay unmarked until their inputs change or live results replace them. A control
change or chart pick made on a record reaches the cell after its first live run. A complete recorded
Python or SQL reader keeps its engines stopped until a reader touches a control.

### Library records

Each library article's record lives in `packages/library/src/records/<workspace>/`.
`bun run records:write` rewrites them from a served app. Run it when a recorded height drifts.
`readLibraryRecord(workspace, name)` from `@typerionlabs/library/records` reads one. The host checks
it against `computeReaderBuildRecording` from `@typerionlabs/editor/schemas`. A record of other
source throws, and the article runs unrecorded.

The `tools/library-builds` test fails when a record is missing, stale or has a picture that no
longer matches the built renderer. A renderer update must recapture affected pictures before it
lands. `apps/local/e2e/recordedSizing.spec.ts` checks every recorded height against the live frame.

Articles with live feeds, such as `/examples/forecast`, replay a saved answer during recording and
tests through `replayLibraryFeeds` from `@typerionlabs/library/replays`. To refresh it, replace the
file in `packages/library/src/replays/`, then rerun `records:write` and `cards:write`.

### Preview cards

`shootPageCard(page, {previewCell})` from `@typerionlabs/run/card` shoots a page's 1200 by 630
preview card as PNG and WebP. It shows the `previewCell` when the page shows it. Otherwise it shows
the page's first figure, table or output, or its title. Pass the returned `framing` to the paired
appearance's call to give light and dark one crop. `findPageCardOpening` exposes the chosen element
to hosts that wait for its redraw. `packages/run/src/record/pageCard.ts` holds the framing rules.

`bun run cards:write <names>` reshoots library cards from `TYPERION_CARDS_ORIGIN` in light and dark.
It needs `cwebp` installed. `tools/library-builds/src/cards.ts` holds its capture settings.

### Hashes

`computeTextSha256` from `@typerionlabs/format/hash` hashes exact UTF-8 asset or build text. It is
separate from the source and frame CSS hashes. These hashes identify bytes, not trusted authorship.
Figure data belongs in the isolated display renderer, never injected into the app as HTML.

## Python test diagnostics

Python browser tests can time out deep inside Pyodide. Tests using `runtimeHost.fixture.ts` keep
boundary marks and print them only when a test fails. The trace names the last boundary reached and
the time since. Test builds mark worker startup, package resolution, downloads, installs, native
library loads and author evaluation. An unmatched start names outstanding work.
`boundary not instrumented: <name>` means a wrapped method or a `# @python-diagnostics:` marker is
missing.

The marks come from the typed `pythonDiagnostics` hook in `src/sandbox/python/pythonDiagnostics.ts`.
Browser-test setup replaces it, and release builds eliminate it. Python scripts mark boundaries with
`# @python-diagnostics:` comments, which only test builds expand.
