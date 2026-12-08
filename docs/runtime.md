# Runtime execution and recording

Contributor reference for the behavior of the current implementation. For notebook-writing instructions, start with the [author guide](../packages/library/src/guide/start.md).

## Language lanes

`LANE_LANGUAGES` is complete over `format/languages`' runtime identities. Compiled JavaScript and
SQL have no worker lane, written as `undefined`. Worker entries own startup, module paths, imports,
error wording, request inputs, package transitions, chart queries and shared-type reports.
Unsupported hooks are explicitly `undefined`.

`LaneRunRequest.languageInput` carries the language-specific request: Python's package environment
or R's imported namespace origins. Host messages and saved recordings retain their existing
`python`, `r`, `lua`, `sql` and `typescript` identities. Captured notebook cells use the complete
`CAPTURED_LANGUAGES` table to restore the same run inputs as root cells.

View and display frames share captured-message validation. Their emitted code contributes to the
recorded frame identity, even when a rewrite accepts the same messages. A changed identity marks
the publication for re-recording without discarding its saved pictures.

An otherwise admitted raster or SVG image keeps its recorded pixels and envelope across frame changes.
Controls, tables and interactive layers still render through the current DOM and sandbox code.

Native drawing eligibility certifies the saved image appearances, not permission to rehydrate old
DOM or hit boxes. Failed drawing verification, changed inputs and nondeterministic execution still
withhold the picture. The recorded box holds until the live drawing reports its size.

Lua failures keep the original error message. Tracebacks retain cell and pinned-package frames,
but omit interpreter, codec and generated runner frames. The runner has a separate chunk name so
an author cell named `probe` remains visible.

A Python export longer than 100 items (a list, tuple, NumPy array, pandas or Polars frame or
series) stays a live Python object until a cell in another language imports it. Python importers
copy the live object and never wait on a JavaScript form. The first TypeScript, SQL, text, R or Lua
importer asks the lane for the names it reads, and the runtime freezes them under the shared-data
limit then. An oversized value fails that importer, not the producer. Until then the export list,
value inspection and column requests read the first 100 items, with the whole length. R and Lua
exports still cross eagerly.

Table paging, JSON export, value inspection and last-run column requests share validation and
request dispatch. Keep these authoring queries within the published reader's first-load budget.

## Run preparation

Workers report engine download, engine startup and package preparation as structured `loading`
replies tied to their lane request ID. The lane keeps the callback with that pending request. The
runtime forwards `cell-loading` only while the original cell run is current. The editor accepts it
only for its active run, and clears it at authored execution, failure or Stop.

Python SDK batches describe the names passed to `loadPackage`, excluding installed packages.
Wheel counts measure completed downloads or installations in the current plan, including
dependencies but excluding installed wheels. Installation starts its own counter. R reports
completed installations without a total, since archive metadata can discover more dependencies.
Lua reports its engine boundaries and uncached package batches.

The editor uses the empty output's muted hint and existing reservation. Two-line clipping keeps
long names inside that box. The accessible output description retains full package names and
counts. Only engine-phase or package-name changes use the shared polite announcer. Counter and
package-phase changes stay quiet. Existing results and recorded pictures keep their place.
Published readers keep empty outputs collapsed. Preparation wording is projected from accepted
run events, not formatted during read-only rendering.

## Declared control defaults

Author runs keep reader moves while a control's declared default stays unchanged and its kept value
still fits its range or options. Changing the default resets that control on its next run. A range or
options edit that invalidates the kept value also resets to the declared default, rather than clamping
or partially keeping the old choice. Reordering valid options does not reset a selection.
A step-only edit also keeps a value that still fits, even if it changes the rounded Reset value.

TypeScript, Python, R and Lua use the same declaration check before the body consumes a control.
Recovery snapshots keep the declared default separately from the current value. Old snapshots without
that field keep their existing restoration behavior until a run captures a declaration.
File inputs and chart picks have no declared default. Button counts keep their existing retention.
Clocks reset when their declared autoplay changes or their kept time exceeds a new duration.

Published readers send `controlRetention: 'reader'` on their executable cells. They keep the existing
value-fitting policy even when a reader's upstream moves change a computed default or range.
No new control, label or Reset action accompanies this policy.

## Missing data

Present-but-missing data crosses as `null`: SQL `NULL`, data-cell blanks, Python `None` and R `NA`.
Generated nullable TypeScript columns use `T | null`. Optional values remain `undefined`.
Blank checkboxes retain their unchecked (`false`) behavior.

Lua records read a missing field as plain `nil`. A nil field leaves as an absent optional property,
whose TypeScript lookup is `undefined`, just like an absent optional property from another language.
Declared table columns retain missing cells as present `null` on the way out, even when the Lua row
has no key for that column. Only array slots use the null stand-in from `typerion.value`.

Whole-table records store missing display text as JSON `null`. Readers retain the internal
`undefined` display sentinel, so old table records still read and filter correctly.
Old chart JSON has already lost keys whose values were `undefined`. Readers show that captured
spec unchanged. Rebuild records to capture the retained `null` keys.

Existing notebooks must replace strict `undefined` checks for SQL or data fields with `null`.
Destructuring defaults no longer replace those fields, and JSON retains their keys. `??` handles
both missing data and absent optional values. Missing rows and unmade selections remain optional.

## Calendar days, timestamps and clocks

Calendar days from SQL, date-only data fields, Python `date`, R `Date` and date controls use a
JavaScript `Date` at UTC midnight with a non-enumerable `__typerionCalendarDate` marker.
Worker transfers carry that marker in the existing table-metadata sidecar. A midnight timestamp
remains a timestamp. Python receives `datetime.date`, R receives `Date`, and SQL binds `DATE`.
SQL lists and structs retain their nested temporal kinds without interpreting ordinary text.

Tables, text interpolation and default chart day axes format calendar days in UTC. Explicitly authored
local chart scales and JavaScript local getters still follow their requested timezone. Calendar-day
chart data is serialized as `YYYY-MM-DD`; ordinary `JSON.stringify(date)` retains JavaScript's ISO
timestamp behavior.

Naive timestamps mean UTC at the boundary. Zoned timestamps retain their instant, not their source
zone, and become aware UTC Python `datetime`, R UTC `POSIXct` and JavaScript `Date`. Crossings through
JavaScript discard precision finer than a millisecond. Data fields containing a zoned date-time use
timestamp column metadata rather than calendar-day metadata.
Calendar days and timestamps in one data column are an error. Separate them into columns so a native
table cannot silently promote a calendar day to a timestamp.

Vega picks use the source field's calendar kind, not whether the scale ends happen to fall at midnight.
Clock components in an authored time unit remain times. Python pick ranges expose calendar days as
`date` and timestamps as aware UTC `datetime`, including midnight timestamps.

Clock times retain their textual precision in `{__typerionTime: string}`, Python `datetime.time` and
SQL `TIME`. R receives text because base R has no time-of-day value. Clock-only values have no date
attached.

Aware Python clocks keep their numeric offset through TypeScript and back into Python. R keeps the
same text. SQL `TIME WITH TIME ZONE` currently returns text with its offset, while binding an aware
clock as SQL `TIME` drops the offset. These are separate limitations, not a timezone conversion.

Old chart records retain their captured JSON, including midnight ISO timestamps without calendar
identity. A reader cannot infer whether those represented days or instants, or restore omitted keys.
Rebuild affected library records with `bun run records:write <names>` against the current app.
Old table records retain their already-formatted text and missing-display sentinels.

## Python figure display

Plotly's `Figure.show()` and Altair's `show()` and `display()` use the same chart path as
`typerion.view.chart()`. Altair's methods do not require an IPython session. The runtime's
`display(figure)` and an imported `IPython.display.display` also capture these chart objects.
They retain the chart spec and backing rows, including on published and recorded pages.

## Python URL reads

Unanswered reads keep each library's catchable error type: urllib's `URLError`, requests'
`ConnectionError` and pyfetch's `AbortError`. Firefox can return XHR status zero instead of throwing
`NetworkError`. Both mean no HTTP response and receive the same wording. Real HTTP statuses,
including 404, retain the library's behavior.

The pyfetch start bound ends when the browser exposes its response. Reading that response's body
has no added timeout. A server flushing headers does not guarantee the browser has exposed them.

## Sandbox origins and credentials

Sandbox and shared runtime-files responses send `Origin-Agent-Cluster: ?1`. This opts browsers such
as Firefox into origin-keyed agent clusters. It is a resource-isolation hint, not a guarantee of a
separate process. It does not enable cross-origin isolation or change the content security policy.

Python chart-font fetches and the runtime's module-worker loads omit credentials. Author fetches
keep their own credential options. Browser-managed frame, script and CSS-font loads can still carry
eligible cookies. The local sandbox servers neither inspect cookies nor set them.

## Rejected run requests

A rejected parent message says “This run couldn't start. Try again. If it still won't start, reload
the page.” The editor shows this in its notebook status line above the cells. The reader shows its existing
notebook notice before Sources. Cells awaiting that request become Failed and keep their previous
results. Changed recorded results stop showing a pending cue too. The schema's rejection reason stays
in the developer console, not in the reader-facing message. CLI events retain the runtime's error.

The page and runtime exchange no build or protocol identifier, so a schema rejection cannot establish
that they are different versions.

The editor's **Try again** replaces the sandbox frame, restores current controls and table picks,
and runs the current notebook without reloading the page. This can recover from a one-off malformed
message or a frame-local failure. It cannot repair a deterministic invalid host request or replace
page JavaScript from an older build. The old notice clears as soon as retry starts. A rejected retry
shows it again.

## View browser globals

Cell code and its packages run in a hidden runtime frame. The shared browser-global bridge keeps
ordinary DOM APIs usable with elements in visible views. `getComputedStyle(element, pseudoElement)`
reads through the element's own window, including theme colors and pseudo-elements. Firefox otherwise
returns empty styles from the hidden runtime, leaving graphics libraries with their default colors.

Canvas views draw at the screen's density, up to 3× and roughly four million backing pixels (16 MB
for an RGBA surface). The area bound keeps large desktop drawings from paying the full 9× pixel cost.
`typerion:view`'s `canvas()` applies this policy automatically. A self-sized renderer reads
`size.get().pixelRatio` alongside its CSS width and height and applies it before resizing. Drawing
units, pointer coordinates and the figure's CSS dimensions do not change. Software rendering remains
enabled for 2D canvases to avoid Firefox for Android's transform corruption.

Canvas view records can retain a saved picture, geometry and page text. The picture stays until the
live view commits and reports its size, and its box keeps the recorded height until then, even when the
view reports a size while its imports load. Recorded chart figures use a separate picture-capture path.

A picture that isn't native, such as a view's or a Plotly figure's, is captured at each width a reader's
figure box takes: 356, 734 and 926 px, a phone's, a tablet's and a wide window's. A capture shows only
in a box within 5% of its width, scaled evenly and never stretched. In any other box the picture draws
nothing and the box shows the pending form at its reserved height until the live drawing replaces it.
A picture that isn't native and names no capture widths was recorded before them, and shows nowhere.
The recorder takes each capture once its frame holds still, and leaves out a view's picture when the
browser dropped its WebGL context, since a dropped context draws as an empty box.

## Recorded first-terminal views

`@typerionlabs/runtime/recording` produces portable output from one fresh `RuntimeHost`:

1. Use `computeRecordedSourceHash(notebook, dependencySources)` and
   `computeRecordedFrameCssHash(frameCss)`. Supply every resolved transitive notebook dependency
   source. The hash covers the parsed notebook model and exact cell source, not metadata spelling or
   precision already discarded by the file reader. The helpers also live in `@typerionlabs/format/recording`.
2. Forward the fresh host's messages to `capture.observe`. Create `capture` with
   `createFirstRenderCapture({runId, identity})` immediately after `host.run` returns, before its
   asynchronous results arrive. `identity` holds both hashes and the exact source's raw `cellNames`
   set. `expectedCellNames` narrows which cells need a runtime result. Prepared readers use
   `computeRecordingCells(source)` from `@typerionlabs/editor/recording` to exclude static prose and
   outputs hidden from readers. Keep that host on this manifest until capture finishes.
3. Call `capture.finish(sizingByCell)` after the desired terminal output arrives. Each cell keeps its
   first finished, failed or skipped output despite later reactive updates. Expected cells without a
   terminal result appear in `omitted`. A clean cell with nothing to show is complete. Finishing with
   expected cells but no terminal output fails. `finish` closes the capture and releases working state.
   `dispose` abandons it.
4. Persist the `manifest` and `assets` returned by `serializeRecordedView(snapshot)`. The version-2
   JSON manifest uses entry arrays for maps. SVG, Vega-Lite (including schema-free specs defaulted to
   the pinned v6 schema in TypeScript, Python and R) and Plotly figures become separate
   SHA-256-addressed JSON assets. `readRecordedView(manifest, identity, readAsset)` validates the
   source hash and expected cell partition before loading any figure, and answers
   `{snapshot, frames}`. `frames` is `'current'` when the record's frame heights were measured with
   the frames `identity.frameCssHash` names, and `'other'` otherwise. Only those heights depend on
   the frames, so a record of other frames still reads, values, figures, tables and heights alike: a
   frame that draws at another height takes its own once it reports, and the page moves by the
   difference alone. A host that keeps records reads `frames` to record a page again when convenient,
   such as in the background on its next read.

A reader page records itself for a recorder that drives it. `preparePageRecording(page)` from
`@typerionlabs/run/record` marks a Playwright page before it navigates, and `recordPage(page, {runTimeoutMs})`
waits for the page's cells, sweeps each view and figure frame from 200 to 1,000 px wide, and answers
the manifest and its assets. `manifest.unfinishedOutputs` names visible figures that did not report
a completed drawing within 30 seconds, including a frame that attached but never drew. An empty list
confirms that visible figures finished drawing. An older manifest without the field makes no such claim.
A cell whose frame never loads is also named in `unsized`, and a cell that never finished in `stuck`.
The caller decides whether to keep those results. The page takes part only when its `NotebookReader`
has a `recordingIdentity`: it then runs every cell at once and keeps each cell's first result. A reader
given that record as `record` shows it before its runtime exists, each frame's box at its recorded
height. `readFramePagesText()` from `@typerionlabs/runtime/pages` is the text a host hashes for
`frameCssHash`.

A host may pass `pictureSignal` to stop optional figure pictures before its recording deadline. A stop
closes the isolated capture pages and keeps every completed picture, the completed run, original
figure assets and measured heights. Each figure has its own 60-second capture budget, overridable
with `pictureTimeoutMs`. A failed or expired capture leaves only that picture out, then the next
figure gets its turn. Partial capture assets are discarded. Pictures finish before the host's
optional cover work. Drawing admission and byte limits are unchanged.

A page's saved native pictures may total 8 MiB, each at most 256 KiB, admitted in cell order. Each
is a file apart from the page, so the total bounds storage and the recorder's answer, not a first
view. A reader loads the first four saved pictures in page order with the page, and each later one
only as it nears the screen, into the box its recorded size already reserves.

`pictureConcurrency`, 1 by default, captures that many figures at once, each in its own painter and
preview pages, starting in cell order. Byte admission still runs in cell order, so the record is the
same at any concurrency. Within one figure, each proof's first-paint document is read in the preview
page while the next proof's live frame paints. Every proof still opens fresh documents.

Recorded results stay unmarked until their inputs change or live results replace them. A recorded
result awaiting its engine or first reach uses the same delayed sweep as a queued or running result,
without visible changed-input words. Its accessible changed-input description and announcement remain,
except for clock playback. Starting a clock uses the existing pending-output description and makes no
changed-input announcement. A separate input edit still gets its changed-input description.
Failure, stopped or held runs, missing files, removed inputs and unrun source changes keep their words.
Current reader output adds no caption.
Pending retained prose uses this cue too, without adding a row or changing its height. Current prose
has no permanent line.

A control change made while a record is showing stays visible and reaches the cell after its first
live run. Chart picks follow the same handoff, using the live chart's binding and accepting only picks
its axes can hold.

A complete recorded Python or SQL reader keeps its engines stopped until control intent.
TypeScript-only readers retain their existing demand-driven startup.
Clock ticking also observes admission: a recorded Play press can precede runtime creation, so admission
must start its ticks even when the control already says it is playing.

Recorded exports are bounded inspector previews, not runtime inputs. Arrays and objects can be
truncated, and table records retain formatted display values rather than the original export types.
Running downstream code from recorded exports would need a separate lossless serialization and
runtime-restoration contract, including source identity and invalidation after control changes.

`shootPageCard(page, {previewCell})` from `@typerionlabs/run/card` shoots a page's preview card, set
on a 1200 by 630 card of the page's own surface color, as a PNG and a WebP in base64. A `previewCell`
the page shows is the card: a text cell whole, a SQL cell's highlighted query, a data cell's table
without its search and paging, any other cell its figure, or whole with none. Without one, or when the page doesn't show it, the card is
the page's first figure or table, or its first code cell that printed or exported something, or its
title and summary. Capture uses the chosen element's bounds, not a page offset. The app's sticky page
bar, outer cell edges, cell backgrounds and rounded clipping are hidden only during capture.
The browser resolves the page's painted background, including theme tokens and translucent colors,
instead of guessing a surface from the figure's enclosing card or falling back to white.
The drawing scales to fit the 1200 by 630 box with 16 card pixels of padding, without a small-figure
enlargement cap. A custom view fills the box only when ink covers at least 95% of its trimmed bounds
and a centered fill crop loses at most 20% of its area. Painted bounds exclude thin recorded frame
strokes and their inset. Charts, tables and other drawings stay fitted.
A long code fallback keeps its width and shows its opening lines.
A surface-colored halo keeps fractional screenshot bounds from adding stray edge pixels to the crop.
Capture draws on a canvas in the page's own browser, so it needs no image library.
Saved capture strips use their visible viewport, keeping neighboring captures out of the card.
After a sizing sweep, capture waits for the chosen frame's restored viewport and painted pixels,
not just its unchanged height. These waits are bounded, so a stalled redraw fails only its cover.

The returned `framing` holds the crop and scale. Pass it to a paired appearance's `shootPageCard`
call so theme contrast cannot choose a different crop. Both shots must use the same viewport and
figure geometry. Published cards keep the browser's WebP encoding.

`findPageCardOpening(page, previewCell)` exposes that same element and anchor to hosts that wait for
the chosen figure's redraw. An unrelated frame must not hold up a card it does not appear in.

`bun run cards:write data-cells sql-cells` reshoots only the named notebooks from
`TYPERION_CARDS_ORIGIN`, in light and dark, at 1200 and 640 pixels wide. Install the WebP tools
(`cwebp`) first. The writer encodes the PNG losslessly with its slow compression method, keeping faint
surfaces without the browser encoder's larger maximum-quality files. Both themes use the same viewport,
pixel density and framing, with reduced motion to keep autoplay at its starting position.
The library writer captures at four device pixels per CSS pixel, including Chromium's browser-wide
device scale so cross-origin figure frames do not rasterize at 1×. This keeps short vector figures
sharp when their trimmed ink enlarges beyond 2× to fill the card. Output dimensions stay unchanged.
The writer honors each notebook's `preview` cell and scrolls its opening output into view before
waiting for deferred figures, diagrams, fonts in the page and frame, and stable bounds. Custom views
also wait for their live cell to finish, since a placeholder's height can arrive before its drawing.
When the selected opening is a saved-capture viewport, the writer waits for the live frame inside it
and its fonts too. Saved pixels may contain an older frame surface or fallback font.
A text-only notebook keeps a text card. The covers test decodes every light/dark pair and compares
image dimensions and the drawn content's four edges within one pixel, including low-contrast surfaces.
Every card size stays a separate file, including pictures smaller than Vite's inline limit, so only
the shown theme's first row preloads and pictures below it remain lazy.

`computeTextSha256` from `@typerionlabs/format/hash` computes the lowercase SHA-256 of exact UTF-8
asset or build text, including line endings. It does not replace the separate source and CSS hashes.

A complete figure asset, including its recorded data page, is limited to 66,194,598 JSON characters.
The writer checks after stringification and before hashing or returning the asset. This limits
emission, not the allocation made by `JSON.stringify`. The reader checks before hashing or parsing.

Snapshots retain visible export previews, bounded logs, controls, live text values, legends and
displays. Optional `view` and `display` dimensions are caller-observed measurements of those captured
surfaces. A terminal protocol event does not promise that arbitrary authored DOM has settled.
Tables retain their observed page and row count, not the remaining rows or a live table-query ID.
File controls retain visible filename metadata, never original files, recovery state or live choice
keys. A recorded file control's `accept` list has at most 200 entries (`MAX_OPTIONS`), checked before
traversal. This snapshot-only bound does not change the live file API.

These hashes identify source and asset bytes, not trusted authorship. Figure data still belongs in
the isolated display renderer, never injected into the app as HTML. Reader snapshot replay, captions,
readouts, SQL replay and complete table assets remain outside this producer.
`NotebookReaderSource` carries prepared code, prose and check problems, not recorded runtime output.
A library article's record is kept beside its build. `records:write` records each one from a served
app into `packages/library/src/records/<workspace>/`: `<name>.record.json` is the manifest,
`<name>/figures/` holds its figures and `<name>/tables/` its whole tables, each named by its hash.
The writer closes Chromium and exits after the last record is written. Its run deadline is canceled
when the cells finish or the page fails, so it cannot hold a completed command open.
`readLibraryRecord(workspace, name)` from `@typerionlabs/library/records` answers the stored manifest
and a reader of its figures, which a host reads with `readRecordedView` against the identity
`computeReaderBuildRecording(source, text, framePagesText)` from `@typerionlabs/editor/schemas`
computes. A record of other source throws there, and the article runs unrecorded. One measured with
other frames reads, with its heights. A host gives the reading
`recording` and `record`, with the record's cells as entries, and passes `LibraryPage` a
`readRecordedTable` that loads a table with `readLibraryRecordedTable` from
`@typerionlabs/library/recorded-tables`, which loads that table's file alone. `tools/library-builds`'
test fails when a record is missing, of other source, or misses a file. A record measured with other
frames passes there with a warning that names it. `apps/local/e2e/recordedSizing.spec.ts`, in the full
e2e run, checks every recorded frame height against the live frame within a pixel, and fails once a
change to the frames moves one. Its scrolling checks wait for each onscreen frame's drawn height before
reading that document's fonts. Offscreen frames can still be loading their initial document. Layout
shifts remain observed from navigation onward. Run `records:write` when a recorded height drifts, or
whenever the warning is convenient to clear.

The TypeScript imports swatches and environment list, phyllotaxis's comparison captions, and the
packages badge set explicit line heights. Their system fonts have different `normal` line metrics
across platforms. The line boxes retain the recorded geometry without changing a reader's font or
allowing extra layout shift in the sizing check.

`/examples/forecast`, "Live earthquakes", fetches the past day's events from USGS's public-domain feed,
which needs no key and allows any origin, each time a reader reaches it. A failed fetch says why and
offers Run again. Its record shows a saved answer until the live run replaces it.
`replayLibraryFeeds(page)` from `@typerionlabs/library/replays` answers each live feed an article reads
with the answer its record was made from, kept in `packages/library/src/replays/`. `records:write`,
`cards:write` and the library specs use it, so neither a record nor a test depends on the feed. To
refresh the saved answer, replace that file with the feed's current answer, cut to the fields the
article reads, then rerun `records:write` and `cards:write` for `forecast`.

## Native drawing record contract

Version-2 manifests accept an optional `display.native` descriptor on a deferred figure. The
descriptor has its own `version: 1`, independently of the manifest version. The decoder validates
every referenced appearance as a content-addressed SVG figure asset, deduplicating reads by hash.
Missing assets, changed bytes, non-SVG appearances and unknown descriptor versions fail the record.

The descriptor keeps:

- `appearances`: all six existing modes, `light`, `dark`, `more-light`, `more-dark`, `forced-light`
  and `forced-dark`. Identical appearances share an asset hash.
- `fonts`: only used shipped `Typerion Sans` faces, weight `400` or `600`, each with its font-byte
  SHA-256. A portable SVG embeds those faces. Font metadata alone does not prove that an SVG embeds
  them or that its text avoids fallback glyphs.
- `envelope`: fixed 12 px padding, centered drawing, an intrinsic-width cap and `aspect-ceil`
  height. At frame width `w`, the reserved height is
  `ceil(24 + min(max(w - 24, 0), intrinsicWidth) * intrinsicHeight / intrinsicWidth)`.
  Padding stays fixed while the drawing scales. `FIGURE_PADDING` also supplies the live frame's CSS.
- `eligibility`: an explicit refusal, or `isEligible: true` with `verifier: "drawn-content-v1"`
  and ordered proof widths. Admission covers every appearance, not just the current theme.

`@typerionlabs/run/drawing-guard` exports `readDrawnContent`, `compareDrawnContent` and
`computeDrawingEligibility`. Capture the held first surface, the first live drawing and the final
font/library-settled drawing in the same envelope. The guard compares frame and ink bounds, plot,
legend and text anchors, tick count and rendered font size. Its tolerances are 1 px for each
geometric coordinate and ink edge, and 0.1 px for type. Frame bounds measure the physical iframe,
including fractional widths, rather than its integer-rounded inner viewport. Raster captures use CSS
pixels independently of device scale. Canvas, images, tables, math and custom HTML also have raster
ink bounds. Their raster bounds alone cannot certify an immutable SVG layout.

`RECORDED_DRAWING_WIDTHS` includes 330, 390, 600, 768 and 928 px, both sides of the known 480/520 px
boundaries, 320/640 px captures, intermediate widths and fractional widths. Add widths for each
renderer-specific boundary. Eligibility requires a full proof in every appearance, a proof or a
geometry check at every width, nonempty ink and agreement at both live stages. Each stage's measured
frame width must exactly match its width. Full proofs open fresh live and preview documents, as a
reader does, since a resized surface can retain clipped or stale raster ink even when SVG geometry
already reports the new size. A geometry check therefore reads only geometry from its resized
surface, never ink. The renderer's completed-draw report still gates every live sample, and the
first/live/settled comparisons and tolerances remain unchanged.

Firefox can expose an empty CSS `FontFaceSet` during a fresh display document's startup, although its
stylesheet already contains both chart faces. Display frames load the shipped faces through `FontFace`
and register them directly, without a stylesheet lookup. A failed download or decode still fails
the figure.
The verifier uses Firefox's native screenshot background because its driver cannot override it.
Ink still compares against the captured corner, with the same geometry and type tolerances.

Responsive layouts remain ineligible even if finite samples agree.
The caller must also establish unchanged source, data, controls, frame CSS, fonts, formatting context
and library versions. Formatting includes locale and timezone: a fixed-width local-time axis can
still move its ticks between readers. An explicit UTC scale removes that dependency.
The guard does not infer those identities or turn matching samples into a proof of arbitrary code.

The library build's record test reads native pictures through the reader's `by-hash` admission path.
It fails when a committed picture becomes `drawing-mismatch` against the built runtime, naming the
notebook and cells to recapture with `records:write`. Height-only records may still report older
frames without failing. A renderer update must recapture affected pictures before it lands.

Vega-Lite and Altair records now use this contract. The recorder retains the actual renderer's SVG,
embeds its used shipped faces, and checks every recorded width before admitting a first drawing. A
saved picture keeps its aspect ratio, so it only scales between widths. Each appearance gets a full
proof at the widest width, and the light appearance at the narrowest: a fresh live frame read as it
first reports and once settled, against a reader's fresh first paint, ink included. Every other width
gets a geometry check: the widest live frame, resized as a reader's window would be, must keep its
frame, anchors, type, ticks and drawing box within 1 px of the proven drawing scaled into the
picture's box. One check covers each set of appearances whose proven drawings place everything alike.
Fixed authored widths can qualify. Container sizing, responsive legends, compositions,
remote drawing data, local-time axes, expressions, image marks, custom fonts and unverified glyphs
remain pending. The current portable-font admission is deliberately limited to basic Latin text.

Fixed SVG pictures from Matplotlib, R and image outputs also require the figure's cell and the cells it
imports to name no network data, clock, randomness or dynamic code. TypeScript and Lua also list their
known calls and modules. Declarative Vega-Lite and Altair figures otherwise use their captured
specs and rendered geometry as their admission proof. An unrelated simulation or SQL cell must not
reject a fixed declarative chart such as Comparing's small multiples.

A declarative figure fed by SQL also checks its transitive runtime inputs. Type-only imports do not
count. A single `SELECT` over earlier recorded cells can qualify when its calls are known pure and
its parameters come from recorded inputs. Network-fed tables, clocks, RNG, sampling, temporal context,
additional statements and unknown SQL stay pending. An input change drops the picture immediately,
using the same recorded-input invalidation as other figures. Fixed layout, drawn-content proofs and
picture byte limits still apply. A responsive chart needs an authored fixed width before it can
qualify.

`@typerionlabs/run/native-drawing` exposes the same capture and its first/live/settled proofs for
record-asset regeneration. Use the workspace source loader or the existing bundled record writer when
calling recorder modules outside their test runner.

The reader paints eligible drawings as SVG images in the exact intrinsic envelope, including with
scripts disabled. The SVG carries deduplicated media-selected appearances and embedded fonts, never
author markup in the host DOM. Each appearance scopes its SVG identifiers so hidden gradients and
clip paths cannot change another mode's drawing. The frame identity includes the shipped font bytes.
SVG text uses geometric precision, so scaling a chart preserves the same glyph outlines in its
live drawing and saved image. Capture carries that computed text rendering into the image rather
than depending on the surrounding page's stylesheet.
Vega's embed is a block so its inline baseline cannot add an extra font-dependent gap below that
envelope.

An ineligible native record shows the shared centered spinner after the standard 150 ms appear delay.
Its status has the accessible name “Loading the view…” without visible text. It reserves its recorded
height at the reader's frame width, and keeps that reservation after live admission. The recorder
gives such a chart's sizing the taller side of each step, where a legend moves or a line breaks, for
two widths into the shorter side, since another browser's text can step a width early or late. A chart whose legend moves under it on a narrow
frame keeps no narrow-width space when wide. View frames use the same pending
component. Reduced motion keeps the spinner still. Fast results replace the blank reservation before the
spinner paints.

Every shipped Vega-Lite and Altair record has native admission metadata, including Comparing's
fixed-width small multiples. Compositions, responsive or unverified examples use the reserved pending state instead of
showing an approximation that the live chart would replace at another size.

Other result libraries still use their existing raster-in-SVG pictures and fitted heights. Native
drawing payloads and their embedded fonts travel as recording assets, not first-load JavaScript or a
new page-wide font request.

## Lazy cell execution

`RuntimeHost.run(cells, moduleUrlByPackage, {heldCells: names})` admits the complete notebook while
holding those cells and their dependents. Omit the options to run every cell as before.

`{execute: names}` selects root bodies inside that same complete manifest. Omit `execute` to run
every admitted cell. An empty list runs no bodies and does not restart kept effects. Names must
belong to the manifest, and every non-held reader of an executed cell must also execute. Held cells
and their readers stay held even when selected.

Unselected JavaScript cells keep their module instances and effects. Identical captured dependencies
and package URLs reuse their auxiliary modules. A selected cell disposes its own previous effects
before running again. Python requests cancellation of earlier background tasks for that cell
incarnation before its new body starts. Kept cells keep their tasks. Queued requests run in order
rather than cancelling earlier work.
Published readers and the CLI keep their existing execution rules.

Python cells using `asyncio.Event.wait()` only as a barrier can discard its `True` result with
`_ = await event.wait()`, keeping the wait from producing an unshown-value hint.

A held cell keeps its last run, frame, controls and picks until execution replaces them. An editor
cell without readable compiled JavaScript uses a `RunCell` with `kind: 'held'`, its name and optional
view shell, but no body. Initial admission, explicit starts, signals and remounts cannot execute it.
Repair supplies an executable cell. Removal or an identity change retires the old owner.

`RuntimeHost.startCells(names)` starts pending targets and their inputs once, without replacing the
manifest or restarting unrelated modules, controls or picks. Completed targets and duplicate names
do not run twice. Invalid or unknown names are refused atomically. Requests retain their manifest
and cell incarnations, so dropping and reusing a name cannot revive its queued work.

Visibility controls clock ticks and steady package animation frames, not initial admission. While
any run is pending, shared frame queues remain available through module evaluation and display
preparation: a cached package can serve that run from an already-hidden cell's queue. Once all runs
settle, finished hidden cells retain their pending callbacks until visible again. Making a held cell
visible or remounting its view does not start it. The host starts it when the reader reaches it.

## Cell console

`log`, `info`, `warn`, `error` and `debug` retain their levels in the cell's Console output.
`table`, `dir`, `dirxml`, `group` and `groupCollapsed` use the same bounded plain-text log form.
`table` and `dir` inspect their first argument. Their display options do not change the text form.
Other methods stay in the browser console, including assertions, counters, timers and traces.

## Cell failure metadata

`RuntimeMessage`'s `cell-failed` has two independent optional diagnostics:

- `cause: 'package-load'` identifies a module or pinned chart-script load failure.
- `package: {ecosystem: 'npm' | 'python' | 'cran', name: string}` identifies the package when known.

Python names the imported module, not a guessed PyPI distribution. R names the actual missing or
failed CRAN package, including a dependency. npm names come from the failed request's known CDN URL,
never the cell's list of imports. Unknown names stay absent. Native package failures need not carry
a load cause. An optional native identity that exceeds transport bounds is omitted without losing
the cell's error or file controls.

A failed npm import is reported at its cell with the registry's reason, including side-effect imports
such as `import 'package-name'`.

Package-load diagnostics use the same shape in TypeScript, Python and R: package name and known
version, source, refusal reason and a remedy. Missing projects have no version to report. Download
failures keep the pin and ask for another load once the connection returns. Native cells can be run
again. For cached JavaScript module failures, choose **Try again**. An unavailable or changed artifact asks
the author to change the lock, never changes the pin itself.

## Captured notebook execution

Hosts pass `RunDependencies` through `RuntimeHost.run(cells, moduleUrlByPackage, {dependencies})`.
Keep the root's runnable cells in `cells`. The dependency manifest carries compiled modules, exact
import-specifier lists for each root and module, and the published notebook owners. The runtime
checks those lists against the compiled JavaScript before starting any dependency body.

Imported TypeScript, data and SQL cells run under their canonical module identities. Each owner keeps
its captured npm URLs, including React's version. SDK aliases bind to the actual consuming cell's
controls, effects and view. Forwarding and constants modules share native module instances without
becoming cells or emitting body events.

Python imports a constants set at its dotted path, such as
`from typerion.constants.astronomy import ASTRONOMICAL_UNIT`. Its captured JavaScript module evaluates
once, and its named exports cross into Python through the same value model as another cell's values.
Rebinding an imported name leaves the constants set unchanged.
R reads the same named exports as a namespace, such as `typerion.constants.math::GOLDEN_RATIO`, through
the same cross-language value path.

Holds and explicit starts name root cells. Shared private prerequisites run once when an admitted
root needs them and remain owned while any remaining root, including a held root, needs them.
Dropping the last consumer releases their modules. The runtime uses the captured publication graph
without resolving notebook imports again.

## Stopping Python and R cells

`RuntimeHost.stopCell` fails the running cell and retires its language worker. Subsequent cells use a
fresh worker. Earlier cells rerun when their lost language values are needed.

An R stop closes the nested interpreter before its enclosing worker closes itself, including during
startup. Disposal does not await initialization or an active R evaluation.

Dropping a Python or R cell also retires its queued work. Other cells keep their queue order, and
reusing the dropped name starts fresh work.

The runtime's drop/recovery tests report their current wait and captured host messages on failure.

## Python test timeout diagnostics

Tests using `runtimeHost.fixture.ts` retain boundary marks and print them only on test failure,
including a Vitest timeout. The trace names the last boundary, time spent waiting since it, elapsed
time from frame creation, and the delta between successive marks. Worker IDs distinguish fresh
interpreters and cell names identify evaluations.

The test-only sandbox build marks worker creation, checked interpreter assets, Pyodide startup,
package installation, runtime imports and chart preparation, author evaluation, Matplotlib
serialization, figure collection, and terminal messages posted to the host. The shared host fixture
adds actual cell and run receipt marks. `imports done` precedes author evaluation, whose own imports
remain part of author code. Serialization marks also cover explicit charts drawn during that code.

Browser-test global setup replaces the typed, inert `pythonDiagnostics` hook. Release builds eliminate
its optional calls. The Pyodide loader accepts an optional checked-assets callback, costing one
optional call when unused. Runtime message schemas are unchanged.

Inside package installation, test-only observers name each SDK resolution, download and install,
wheel fetch, response arrival, body consumption and native unpack. Root-module import marks cover
both runtime preparation and authored imports. SDK, body, unpack and import starts pair with finished
or failed marks. Wheel fetches pair with response-received or fetch-failed marks. Unmatched starts
identify outstanding work even when another parallel package finishes later. A download that finishes
without an install starting is waiting on dependency installation. SDK load and resolve
marks with no download starting can identify a wait on Pyodide's interpreter-local package lock.
These observers wrap the pinned Pyodide 314.0.7 manager only in test workers. Missing manager methods
produce `boundary not instrumented` marks.

After unpacking an SDK wheel, Pyodide awaits its native libraries in sequence. Each library first
awaits the installer's interpreter-local native-loader lock, then Emscripten's `dlopen` promise.
Emscripten reads the unpacked Wasm library from its virtual filesystem, loads any needed libraries,
awaits `WebAssembly.instantiate(bytes, imports)`, then relocates and initializes it. This is not the
interpreter's `instantiateStreaming` fallback. SDK installation finishes before Matplotlib imports,
font-cache creation, configuration writes or chart-font preparation begin.

Native marks list queued libraries and their file sizes, entry into `dlopen` after lock acquisition,
the outstanding promise, virtual-filesystem reads and Wasm instantiation with its input size. Reads
associate dependent-library instantiations with their own paths. A queued library without a
`dlopen started` mark is still before that entry. An unmatched Wasm start distinguishes instantiation
from later relocation or initialization. The public `loadDynlib` hook uses a different loader instance,
so these observers wrap the shared Emscripten entry instead.

In browser tests only, an unsettled native `dlopen` promise rejects after 60 seconds with its library
path and size. Package admission reports the error and retires incomplete interpreters. This deadline
does not interrupt synchronous Wasm work or change release behavior. A worker heartbeat every second
reports its current Wasm linear-memory capacity and JavaScript heap usage when the browser exposes it.
Failure traces retain the latest heartbeat separately from boundaries, print its age and memory
figures, and include worker error, message-error and explicit termination events. A stale heartbeat
alone cannot distinguish a blocked event loop from a dead worker. Unavailable heap usage is explicit.

Python raw scripts use diagnostics-owned `# @python-diagnostics:` markers, because they cannot import
the TypeScript hook. Only those comments are expanded in test builds. Missing or duplicate markers
add `boundary not instrumented: <name>` to failure traces without aborting setup.
`src/pythonDiagnosticsBuild.test.ts` checks the static seams in Node.
`src/pythonPackageDiagnostics.test.ts` holds and rejects a real SDK wheel body, then confirms a later
load and import still work. It also holds a real native library's completion to exercise the named
deadline and its eventual settlement.

## Retired view output

`RuntimeHost.dropCells` retires runs, effects, controls and picks and releases their view ownership.
`RuntimeHost.renameCell` moves a cell that ran and is unedited to its new name instead, without
running it: its run, values, graph place, controls, picks and view frame follow the name, and the next
run commits it in the runtime with the readers' rewritten code. A Python, R or Lua cell keeps its
objects under its earlier name in its Worker until it runs again. A body still running starts again
under the new name.

When renaming an edited cell, the editor keeps the completed document as previous output and gives the
new name a fresh writable iframe. A successful output commit removes the previous document. Retry and delete
remove it too. Failed or skipped replacements keep the previous output and its legend.

A retained raw DOM reference can change only the retired document, never the replacement. Renderer
cleanup may remove its own nodes, so this is retained output rather than a universal pixel snapshot.
