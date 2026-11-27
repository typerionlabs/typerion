# Typerion

The open core of Typerion, a notebook app: the notebook format, its checkers, the runtime, the design
system, the editor, and a local app that runs notebooks in the browser. The hosted service lives in a
separate repo that builds on this one.

## Install and check

```sh
bun install
bun run check
bun run test
```

New notebook opens one empty TypeScript cell with focus ready for typing. Empty code cells show a quiet
prompt to type code and press Run, with the same wording in TypeScript, Python, R and SQL. The prompt
is editor chrome, never saved notebook content.

Before New notebook can accept a press, it says Getting ready and reserves the space for both labels.
Page navigation shows a shared loading status over the current page without moving its content.

A returning editor reveals its heading and cached cells together, after restoring this tab's snapshot.
Without JavaScript, the server-rendered controls and placeholders remain visible.

Python syntax diagnostics on the line being typed wait for the existing 250 ms typing pause.
Moving the caret to another line or leaving the editor reveals them immediately. Type errors and
syntax diagnostics elsewhere remain visible. This changes presentation only, not check or run results.

## Test servers

| Server                  | Setting                      | Default ports   |
| ----------------------- | ---------------------------- | --------------- |
| Runtime API             | `TYPERION_RUNTIME_TEST_PORT` | 63316           |
| Editor page and sandbox | `TYPERION_EDITOR_TEST_PORT`  | 63317 and 63318 |
| Python package API      | `TYPERION_PYTHON_TEST_PORT`  | 63319           |
| E2e app and sandbox     | `TYPERION_E2E_PORT`          | 5390 and 5391   |

Set the value before running the package's named test script. Unset or empty values keep the
defaults. A value must be a decimal whole number from 1024 through 65535. A page paired with a
sandbox leaves the next port free, so its base is at most 65534. Invalid values fail as the
configuration loads and name the variable.

```sh
TYPERION_RUNTIME_TEST_PORT=63616 bun run --cwd packages/runtime test
TYPERION_EDITOR_TEST_PORT=63617 bun run --cwd packages/editor test
TYPERION_PYTHON_TEST_PORT=63619 bun run --cwd packages/python test
```

Runtime builds stage beside `dist/sandbox`, then atomically replace assets before publishing HTML.
Older assets remain until the generated `dist/sandbox` directory is removed for a clean build.
Editor browser tests reuse current sandbox pages and rebuild them when runtime build inputs change or
a sandbox page is missing.

`ui` and editor touch tests, `*.touch.test.ts(x)`, run in a `chromium-touch` instance that is a
touch screen from its first page. On Linux, a page switched to touch partway never gets a fine
pointer back.
The editor's field checks render real controls, including text and numeric column filters, and
require at least 16 px text on coarse pointers to prevent Safari's field-focus zoom.

Editor tests run in Chromium. `NotebookMenu.test.tsx` also runs in WebKit to guard real-click user
activation and browser clipboard writes. `DataTable.test.tsx` also runs in WebKit: first pick and
Clear keep small and paged tables the same height at 320 and 390 px, and the complete table controls
fit 320 px without selection adding horizontal scroll. Chromium grants only `clipboard-write`;
WebKit receives no permission grants. Automation does not prove real Safari's clipboard, popup or
share-sheet permissions.

`DisplayFrame.test.tsx`, `cellRuntimeView.test.tsx` and `ChartData.test.tsx` also run in WebKit for
sandbox-frame gestures, focus and chart footers. `chartZoom.spec.ts` proves Vega-Lite, Plotly and
Matplotlib zoom in Chromium and WebKit. `chartGestures.touch.spec.ts` proves phone scrolling,
held brushing, pinch zoom, hints and reset through the real language lanes.
The reader's recording regression checks that a figure draw failure remains a failed-cell fact with an
error string, without pinning the message's wording or punctuation.
`CellEditor.browser.test.tsx`, `lib/nearScreen.test.ts` and `NotebookArticle.browser.test.tsx` also run
in WebKit for deferred editor focus and near-screen admission.

`ui` tests run in Chromium. `recipes/button.test.tsx` also runs in WebKit, where a truncating button's
label must keep its first letters once it overflows.

E2e startup opens a disposable draft before timed cases, so cold dev-server compilation does not consume
their assertion time. Each case still starts with its own browser storage.
Page actions time out after 30 seconds, independently of longer language-startup test budgets.

E2e source replacements select all with `ControlOrMeta+A` before `keyboard.insertText()`, so CodeMirror
receives the selection change. Playwright's `fill()` can insert beside its existing source instead.
Editor source assertions read CodeMirror's document, so placeholder text never counts as notebook code.

`runScheduling.spec.ts` runs only on desktop Chromium, with real Python and R lanes. It checks
non-reader progress, newer-run replacement, coherent diamond reads and rapid three-language slider moves.

`chartDetails.spec.ts` covers native Python and R Sankey bands and node names, Matplotlib contour
range controls, and heat-map details that stay open between cells and close when the pointer leaves.
It runs on desktop Chromium, phone Chromium and WebKit. A contour's diagonal mouse drag, or held
touch drag on a phone, updates both axes without applying the sliders' direction rule.
The host relays a mouse's exit when the sandbox document misses its leave event.

`graphics.spec.ts` moves the shared slider and compares rendered pixels for Canvas 2D, SVG, PixiJS
and three.js. Its chart matrix checks pixels and current mark details for Vega-Lite, Observable Plot,
Matplotlib, Altair, Python and R Plotly, ggplot2, base R and lattice on the same three projects.
The ring baseline waits for consecutive identical captures before any input, so late code layout
cannot turn a clipped viewport edge into a redraw failure. Repaint and restoration remain pixel-exact.

Editor tests admit the installed KaTeX fonts even when dependencies are hoisted outside the workspace.
The general filesystem restriction stays enabled.
Sidebar stability cases hold the Michroma URL, including preloads, before checking fallback geometry.

## Dev server

`bun run dev` serves the local app at `http://127.0.0.1:5380`, on this machine only.
`bun run dev:tailscale`, or `bun run dev --tailscale`, also serves it on your tailnet at
`https://<machine>.<tailnet>.ts.net:5380`, so a phone on the tailnet can open it. Tailscale must be
running and signed in. Otherwise the app stays on this machine, and `dev:tailscale` says why.

The servers listen on the loopback only, and a proxy listens on the Tailscale addresses alone, so no
other network reaches them. The tailnet uses Tailscale's HTTPS certificate, because phones turn off
browser APIs such as `crypto.subtle` on plain-HTTP pages. If your tailnet has HTTPS certificates
off, it gets plain HTTP, and `dev:tailscale` says how to turn them on.

On this machine, each notebook runs on its own sandbox origin, `<id>.localhost:5381`. The tailnet has
one name, so all notebooks there share the sandbox origin at port 5381 on it.

## Shared runtime files

Browsers key their HTTP cache by site, so a notebook on a sandbox origin of its own would download
Pyodide and webR again. `EditorHost.runtimeFilesOrigin` names one origin that serves their pinned data
files to every notebook. Absent, every file comes from its CDN as before, with no extra frame,
message or wait. The local app reads it from `VITE_RUNTIME_FILES_ORIGIN`.

A host turns it on by serving, on that origin:

- `RUNTIME_FILES_PAGE_PATH` from `RUNTIME_FILES_DIR`, both exported by
  `@typerionlabs/runtime/runtime-files`, with its config tag filled by `fillSandboxConfig` and the
  `Content-Security-Policy` that `computeSandboxPolicy` gives for its path, naming the app origins.
- The page's built script beside it, from the same folder.
- Each of `RUNTIME_FILES` at its `servedPath`, such as `/webr/0.6.0/R.wasm`, downloaded from its `url`
  and checked with `checkHasPinnedHash`. Each path names one release, so it can be served with
  `Cache-Control: public, max-age=31536000, immutable`.

The app frames the page, hidden, only when a notebook first starts Python or R, and hands each
notebook's runtime a port to it. Both ends check each file's hash, and each runtime Worker keeps its
own copy in Cache Storage. A page that fails to load, or a file it can't give, sends the runtime to
the file's CDN, with a warning in the console.

## Storybook

`bun run storybook` serves one Storybook at `http://127.0.0.1:6008` that shows the `ui` and editor
stories together. Each workspace's own Storybook runs beside it, `ui` at port 6006 and the editor at
6007, and the composed one shows them as refs. `bun run storybook:tailscale`, or
`bun run storybook --tailscale`, also serves all three on your tailnet, as `dev:tailscale` serves the
app.

In dev, Storybook lets only its own origin or a loopback page embed and message it, and the composed
Storybook on the tailnet is neither. Storybook has no list of allowed origins, so while
`storybook:tailscale` runs, any page, on this machine or any tailnet device, can embed and message the
`ui` and editor Storybooks, their manager pages included, over loopback too. Their CORS also lets the
composed Storybook's tailnet origin fetch from them. Plain `storybook` keeps Storybook's defaults.

## Local notebooks

Choose or drop a `.typerion.md` file on the local app’s home page to open a fresh draft in this
browser. Opening keeps the notebook’s metadata and lock, without replacing an existing draft.
Malformed files report their name and line; fix the file and choose it again to retry.
Pending New and Open actions can change the page only while the route that started them remains current.

Drafts live in IndexedDB. A full or refusing browser reports failed opens and saves without replacing
the saved copy. Failed saves leave edits on the page. Recovery journals remain until those edits save.
Refused `localStorage` access does not fail an IndexedDB save.

Storage failures replace Saved in the page bar and point to Download for a separate copy, without
adding a notice above the notebook. Working storage shows no warning. Private windows cannot read
another profile's drafts and lose their own drafts when the window closes. Download keeps a copy
outside the browser.

An unreadable stored record is left out of the list and reports its error when opened. A corrupt
journal is left untouched, and opening uses another readable journal or the saved draft. Malformed
draft text reports its line and offers a download rather than opening an empty notebook. Other
notebooks remain usable.

The sidebar starts open in the app and closed on published pages. Once a person toggles the desktop
column, that one browser preference applies everywhere, including after a reload. The pre-paint script
reserves its width before the page draws. Blocked storage falls back to the page's default.
Replaying the reader's root bootstrap during hydration preserves an app page's already chosen default.
Phones always start with their temporary drawer closed. Theme stays in the top bar, and page actions
fold into More actions when the bar narrows.
Pressing a sidebar toggle moves focus to its visible counterpart. Mod+B keeps focus in the page.
The quiet sidebar toggle stays at the far left of the top row, centered over the New notebook and
Open notebook icons. Its box stays fixed when the column or phone drawer opens and closes.
The mark and uppercase wordmark sit to its right only while the sidebar is open. Closed, the notebook
title follows the toggle instead. The real toggle and brand keep their final places from first paint.
The toggle, mark, wordmark capitals, notebook title, save status and right-side controls share one
vertical center on desktop and phone. The brand wrapper uses flex layout to avoid an inline baseline
gap, and the wordmark trims to its cap height where the browser supports `text-box`.
Both wordmarks reserve Michroma's final glyph advances plus letter spacing, so even a late font
reselection leaves their link boxes still. Headings keep `font-display: optional`, since matching an
average character width cannot match every title. See `packages/ui/fonts/README.md` for the derivation.
Notebook and action rows share 0.9 rem text, 0.45 rem vertical padding, a 0.6 rem leading inset and
2 px gaps. Section icons align with action icons. Notebook links still open in a new tab. The current
notebook has a soft tint that deepens on hover without changing its size. Touch rows stay at least
44 px tall. Open notebook uses the same tray icon as file selection.
Hosts that replace the sidebar corner provide Settings there. Without a replacement, the local app
keeps its Settings button.
Notebook lists load most recently edited first. New notebooks join at the top without replacing the
rows already shown. Saving the open notebook may move it to the top immediately. Other rows keep their
relative order until the list is next loaded.
A notebook's status dot and More button share one end slot. Hover or keyboard focus swaps them without
moving the row. Touch keeps More visible instead of the dot.

Each notebook's More menu offers Delete…, which asks first. Keep it leaves the notebook untouched.
Confirming closes the dialog and removes the row immediately. A failed deletion restores the row in its
original position, even when a refresh omitted it while deletion was pending, and explains that the
notebook was not deleted.
Deleting the notebook currently open returns home; deleting another leaves the current page alone.
An accepted deletion retires its active saves. Local journals also respect deleted notebooks in other
tabs; refusing a deletion preserves the current edits.
If the browser cannot reserve local retirement metadata, deletion refuses before removing the saved copy.

Choose Download in the editor to export the current notebook as `.typerion.md`, including unsaved
source, metadata and the lock. Download works offline and does not wait for checks or runs.
A save conflict still offers Download mine, keeping your local edits.

While a notebook control is in use, output hosts keep their tallest height and the page keeps the
control in place. The reader's own scroll still moves it. Outputs settle back after release without
stretching the sandboxed frame.

A reload returns to the first visible cell and its offset in that tab. A cell fragment takes priority.
It saves the last visible layout, before a departing document can change its media features.
When session storage is unavailable, navigation keeps the browser's normal behavior.

Code editors load after hydration for notebooks of up to 40 cells. Longer notebooks keep off-screen
source as focusable stand-ins until its row nears the viewport or receives focus, a pointer press,
typing, a paste, Vim navigation or a source reveal. Early input reaches the loaded editor. Once
mounted, an editor keeps its document and undo history when scrolled away.

Drafts prepare Markdown before the notebook first appears, so raw source never changes its opening
height as it becomes prose. Editable headings use intrinsic text sizing to keep the same fractional
geometry as Preview. Empty outputs reserve their text line during a run.
Returning views and figures reuse their remembered height while the sandbox loads at the same column
width. Live figures without a saved picture draw even below the viewport. Recorded figures show a
saved picture and its description immediately, or a named stand-in with **Show figure** when no
picture is available. Their drawing bytes and frames wait until the box nears the viewport, its cell
has focus, or the reader chooses **Show figure**, then stay mounted when scrolled away. A completed
drawing supplies its description and announces it once, including when requested without scrolling.
Only a drawn figure updates its remembered height, never a pending loading report.
New output without a previous drawing can still change a cell's height without moving the content above it.

A figure has 30 seconds to draw after its chart library loads. A library whose bytes stop arriving
keeps its own 30-second stall deadline, then gets one fresh frame before offering **Retry**.

`createBrowserStore` from `@typerionlabs/editor/app` also exposes `importAt(id, text)`, an insert-only
import that keeps the exact source and supplied id. IDs are 16 characters drawn from lowercase letters
and digits 2–7. Existing or retired identities, including a deletion awaiting completion, are refused.

## Standard-library catalog

`@typerionlabs/library` owns the math, physics and astronomy constants catalog, its sources, search,
numeric TypeScript bindings, Python stubs and Markdown rendering. Published constant names and values
are append-only. The physics set includes `STANDARD_GRAVITY`, exactly `9.80665` m/s².

The local app and check CLI resolve these three constants modules when checking TypeScript imports,
such as `typerion:constants/physics`. Number presentation shares `@typerionlabs/format/numbers` with
controls and prose, with exact precision for catalog values.

The library also holds notebooks another notebook imports by address. The first is
`typerion:examples/stars`. The local app and both CLIs resolve only these cataloged addresses, so any
other notebook address stays the compiler's named error.
Python and R cells in imported notebooks can read core's built-in data. They do not inherit the
importing notebook's private data files or locked overrides of built-in files.

`examples/typescript-imports` follows controls, signals, views, tables and charts, then imports a
TypeScript function and a Python notebook's planetary systems.
`examples/python-imports` follows one amount through every control, table, chart pick and file a
Python cell can read, a package pinned from PyPI, and two library notebooks imported by name.
`examples/r-imports` follows one amount through every control, table, chart pick and file an R cell
can read, then a fitted model that only R cells share.
`examples/data-cells` shows a typed table of the eight planets, read by TypeScript, Python, R and SQL.
Its table selection and chart legend picks drive the cells below them.
`examples/sql-cells` queries planetary missions, joins another cell's array, chains query results and
filters them with controls and a chart pick.
`examples/diagrams` draws Mermaid and Graphviz diagrams, with labels that follow a table of the planets.
`examples/python-packages` compares packages from Pyodide's distribution and PyPI, using pandas,
humanize and PyYAML to summarize a year of weather.
`examples/r-packages` loads lubridate and dplyr, then shows why Arrow cannot run in webR.
`examples/files` reads a reader's CSV in TypeScript, Python and R, counts words in a chosen text, and
extracts a photo's colors. The bundled sample photo is used until the reader chooses their own.
`examples/charts` shares picks across chart libraries, TypeScript, Python, R and SQL, with zoom, pan
and Python-fed 3D graphics.
`examples/over-time-and-spread` draws a year of weather as lines, calendars, histograms, violins,
scatters, contours and hexbins across TypeScript, Python and R.
The old `examples/chart-types` and `examples/more-chart-types` addresses redirect there permanently.
`examples/comparing` compares the same weather through bars, small multiples, rankings and deviations
across TypeScript, Python and R.
`examples/parts-and-flows` draws part-to-whole and flow charts across TypeScript, Python and R, with
donut picks read by SQL.
`examples/maps` draws country populations in Vega-Lite, Altair and ggplot2. Its SQL query combines
selections from all three maps.

`@typerionlabs/library/addresses` exports `LIBRARY_ADDRESSES`, immutable `{workspace, name}` pairs
for every library notebook and constants set. This entry loads only address data, without constants
JSON, notebook text, reader builds or the resolver.

## The guide

`@typerionlabs/library/guide` holds the guide for agents: one Markdown file per topic in
`packages/library/src/guide/`, `GUIDE_TOPICS` in reading order, and `readGuideTopic(id)`, which
answers a topic byte for byte, or `undefined`. The local app serves each at `/guide/<id>.md` as
`text/markdown`, and a host serves the same text. A topic's id is its permanent address. A topic is
plain Markdown with no templating, and each whole notebook it shows must pass the checker, which
`packages/check`'s `guideExamples.test.ts` enforces.

## Authoring data cells

Data cells (`csv` fences) open as full-width editable grids, without a second output table or exports
pane in edit mode. Read mode still shows the output table. Large grids scroll through virtual rows
instead of paging, and Find searches every row.

Type to replace a value, double-click or press Enter to edit it, and use arrows, Tab and Shift+arrows
to move or select a range. Copy, cut and paste work with spreadsheets. Enter or Tab past the last
stored row offers a new row. Leaving it blank does not change the CSV. Undo and redo restore the CSV
and column settings together.
Row line endings may normalize on read, write or field edits. Column names stay exact.

Rename a column by editing its header. Use its menu to insert or delete columns, choose an automatic
or explicit type, or mark a key or fixed set. Checkbox columns accept checkbox words such as `yes`
and `no`. Find searches the whole table, including rows outside the visible window. Diagnostics
reveal their original CSV field.

F12 on a column or key read in code selects its grid field. Symbol rename refuses a column change
from code and directs you to its grid header.

Use the cell's menu to import a CSV or TSV file to replace the table or append rows by column name.
Export CSV in the same menu downloads the current table. Grid edits use normal checking, autosave
and download. Unknown attributes, classes, read settings and front matter stay intact.
Imports with short or long rows, or duplicate decoded column names, report the problem without
changing the existing table or its undo history.

Open Settings from the gear at the foot of the sidebar to choose Vim key bindings for every code
editor and data grid. The browser remembers the choice and shares changes across tabs. A browser
that blocks storage keeps the choice in this live tab, even when its app provider is replaced.
In Vim, `j` and `k` cross cell boundaries,
`yy` and `p` share the editors' register in grid input order, and `V` selects rows. Language popups take keys before Vim,
and Vim takes them before the app's standard shortcuts.
Native editors stay read-only until Vim's shared register and earlier accepted grid commands are ready.
A Vim row paste refuses rows wider than the table rather than discard fields. Refusal leaves the
source, column settings, undo history and shared register unchanged.
Visual tooltips repeat the control's name or description. Screen readers receive that information from the control once.
Hover opens name tooltips only on devices that hover. Touch keeps keyboard-focus tooltips, without
opening one when hydrated chrome replaces a tapped control in the same place.
Repeated cell and notebook-row menu buttons keep their accessible names without visual tooltips.
`IconButton` uses `tooltip="none"` for this case. Other icon buttons show their name by default.

Use `Button variant="textRow"` for a full-width hoverable row in a text column. Its state box and focus
ring bleed by `row.inline` on both sides, while its contents keep the prose's alignment.
Keep at least the page's standard gutter around the column. Sidebar rows, bordered cards and table
rows keep their inset geometry and do not use this variant.

## Pending buttons

`Button` and `IconButton` use React Aria's `isPending`: the control stays focusable, ignores presses,
and announces its named progress. After 150 ms, a centered spinner replaces the visible label or icon
without changing the button's size. Fast actions keep their label and never flash a spinner.
Use `pendingLabel` when the words change, such as `Signing in…`. Both labels size the button from the
start. `PendingLabel` is for a text status outside a button.
Ordinary labels keep their text and icons in the button's own flex row, including while pending, so
truncation, wrapping and caller-owned alignment keep the same layout.

## Skeletons and cached content

Prefer real content from a cache, a recording or a finished load, and refresh behind it.
When the answer is known to be empty, show the existing empty state, never a skeleton.
Use a skeleton only when the answer is unknown, its shape is known and the wait is noticeable
(about 300 ms). Shorter waits show nothing special.

`Skeleton` from `@typerionlabs/ui` draws a `line`, `block` or `row`. Lines inherit the text's font
and line height. `width` accepts `menu`, `icon` or `control.md`; `height` accepts `file.lines`, `icon`
or `control.md`. Omit them to fill the parent at one text line. `fraction` accepts `half`, `twoThirds`
or `threeQuarters`. Rows compose shapes. `motion="none"` disables the opacity pulse, as reduced motion
does automatically. Existing `border` and `row` tokens supply the color and radius in every mode.
Shapes reserve their boxes immediately but become visible only after 300 ms.

Shapes are inert, ignore pointer events and are hidden from assistive technology. A pending row's
container must also be inert so its loaded-row hover, focus and pressed styles cannot activate.
Draw the brand, section label and working sidebar toggle immediately. New notebook and Open notebook
stay as shapes until their code can accept a press. A known control must work when it looks ready,
not ignore a press or flash disabled during code loading. Unknown notebook titles and host-specific
corner content also use shapes. Mark the loading content container
`aria-busy`, and keep announcements only where the design already announces them. An indeterminate
progress bar would add a second named loading widget rather than describe the region being updated.
Each component owns its pending form, built from the same layout rules as its real form.
Test that swapping pending for real moves no shared box by more than 1 px. Unknown notebook
content cannot reserve its final height, but its column width and known title can stay fixed.
`DraftPending` from `@typerionlabs/editor/app` shares that pending form with hosts that check access
before mounting the editor. Give it the notebook id and its store so it can show the known list title.
Its known title and chevron appear together, in the menu trigger's final color and typography.
A store's public summary cache can paint that title and reserve its edited-time text before hydration.
Run all, Dependencies and the mode switch reserve their disabled forms while the notebook opens.
Hosts reserve their primary control through `slots.pendingDraftAction`, without an editor action API.
The save line reserves its room without claiming a save. Once its source is known, pass
`notebook={{title, summary}}` to keep the heading through Markdown preparation.
Set the store's `draftSnapshotKey` to a stable owner-scoped namespace to keep heading and cell
snapshots in this tab, independently of any public-summary cache. Heading snapshots keep unsaved
titles and wrapping descriptions still on reload and sidebar return visits. A visual-only cell
snapshot paints the known body before the editor loads, instead of flashing skeletons. It restores
only safe text and layout, never executable content, resource URLs, editable controls or floating
tooltips and popovers. The stored notebook and recovery journal remain authoritative. Unknown bodies
show their placeholders immediately and keep them until the first cells mount. Snapshots survive
navigation within the tab and remain isolated by notebook and owner.

## Progress steps

`Steps` from `@typerionlabs/ui` shows a labeled, ordered list of `{label, state}` entries.
States are `not-started`, `in-progress`, `done` and `failed`. A failed entry also requires a
`message` explaining the failure and recovery. The current step uses React Aria's indeterminate
progress pattern and `aria-current="step"`. Marker changes keep every row's geometry.
The caller owns live announcements, so progress is spoken once rather than by two live regions.

## Links

`Link` from `@typerionlabs/ui` accepts `isNewTab`. It sets `target="_blank"` and `rel="noopener"`,
adds an external-link glyph, and includes “opens in a new tab” in its accessible name.
`LinkProvider.shouldOpenInNewTab(href)` applies the same treatment by destination, without per-link
flags. A link's explicit `isNewTab` still opens a new tab when the provider does not select it.
`LinkProvider` accepts `prepareHref(href): string` for click-time outgoing addresses. `Link` and
`ButtonLink` use it for ordinary, modifier, middle-button and keyboard activation. Rendered and copied
addresses stay unchanged. Return the original address for links that need no preparation.

For a receiving site, `createThemeScript({fragmentKey})` replaces `THEME_SCRIPT` in the same head
script slot. Its final matching fragment field pins `light` or `dark` before paint and is removed with
`replaceState`. Other fragment fields, the query and history state survive. Unknown choices leave the
saved theme intact. Without `fragmentKey`, the script leaves fragments alone.

## Checkbox and radio controls

`Checkbox` and `Radio` from `@typerionlabs/ui` keep their drawn size while touch press areas reach
at least 44 px in both directions. Table pick columns leave room for that reach without overlapping
the next header. Fine-pointer layouts stay unchanged. Links inside a visible label keep their own navigation.

## Typed number controls

Runtime number controls share the sliders' exact-value editor. Typing keeps its draft until Enter or
blur, then clamps it to the author's bounds. Invalid or empty text restores the current value.
The runtime applies an author's step to the committed value. Text fields keep Vim command keys literal.
Optional numeric filters continue to use `NumberField`, where clearing a field means an open bound.

## Slider controls

`Slider` and `RangeSlider` from `@typerionlabs/ui` accept `isDisabled`. While disabled, they need no
`onChange` callback. Their thumbs, typed values and Reset stay unavailable without changing layout.
Put `EARLY_INPUT_SCRIPT` in the page's head to preserve native input across hydration.
Disabling discards pending typing and gestures, including a touch begun before hydration.
Enabling needs a fresh move and never replays an early move or a value the owner refused.

Horizontal sliders use `touch-action: pan-y` on their track and thumbs. A swipe that starts mostly
vertical anywhere on a single or paired slider scrolls the page without changing its value. A drag
that starts horizontally keeps editing through later vertical drift. A released tap also sets the
value, including a tap on the track. Keyboard and mouse input stay unchanged.
`controlGestures.touch.spec.ts` checks vertical scrolling, track taps, and the published Python
example's control and output. `controlAnchor.spec.ts` checks horizontal-first dragging through drift
while reactive output changes height.

Losing the window or changing page visibility ends a slider drag. Returning needs a fresh press.
The same loss releases a dismissed `Toggletip`'s outside-click guard, so the next activation still works.

## File fields

Pass `isDisabled` to `FileField` while an operation is pending. Choosing, dropping, pasting and Remove
stay unavailable, and the field keeps its current files.

## SQL references

The compiler treats `$$...$$` and `$tag$...$tag$` as literals, not cell references.
Closing tags are case-sensitive.

## React cells

Import `mount` and `useSignal` from `typerion:react` in a cell with a container view shell, such as
`<div data-view></div>`. Pin `react` and `react-dom` to matching versions in the notebook's lock.
The runtime loads the same pinned modules as authored React imports and JSX, not its own React copy.
`useSignal` updates the component without subscribing the cell body. Repeated `mount` calls reuse the
run's root, and retiring the run unmounts it. Retained `mount` and `useSignal` functions reject use
after retirement.

Pass the build's `moduleUrlByPackage` to `RuntimeHost.run`. The runtime fixture
`packages/runtime/fixtures/react-view.typerion.md` demonstrates slider subscriptions, React-local
counter state, repeated mounting and retirement.

## Live text

`typerion:text` exports `display(...values)`. Pass signals directly: their text updates without
rerunning the cell body. The host receives ordered `cell-text` values for the current run generation.
Numbers use the reader's locale and the shared `@typerionlabs/format/numbers` policy.

The canonical Markdown text parser keeps fence-looking lines inside a live JavaScript string or
template in that expression. Fenced and indented code outside live expressions stays literal.

One update accepts at most 1,000 values and 1,000,000 aggregate UTF-16 code units. Exact boundaries
pass. Count refusal happens before signal reads, and an oversized prefix stops before the next
value is formatted. A refusal fails its originating cell even if authored code catches the error.
Retirement stops its subscriptions and makes retained `display` functions reject further use.

Markdown cells show prose with live expressions such as `${cell.code.count}`. Edit opens the source
and its preview; Done returns to prose. Editing keeps values matched by expression and occurrence
until the next run supplies replacements.
Text cells with live expressions keep their run status. Plain prose and literal code
examples have no executable module, so their headers omit idle and completed run labels. Errors,
active runs and waits remain visible, including after an expression is removed.
On narrow screens, long words wrap, deep quotes stop indenting after three levels, and wide formulas
scroll within their paragraph or list item.

Use `$…$` or `$$…$$` for formulas, `[^note]` with a `[^note]: …` definition for static notes, and
`[@source]` for citations. Edit the notebook's BibTeX in Sources after its cells. Activate a citation
while authoring to focus Sources and select its exact BibTeX entry; the editor announces the source key.
In reading mode, only cited BibTeX entries form the Sources list. A footnote that mentions a publication
needs a `[@source]` citation to include it there. A note directly below its citing text has no return
arrow. Notes listed separately keep returns to distant references, and Sources keeps its citation
returns. Return links and note-reference fragments land below the page bar.
Note ownership and citation numbering follow the notebook's cell order. Live strings remain text,
not Markdown, HTML, TeX or diagram instructions.
Reference syntax inside a Markdown link label stays literal, so the authored link keeps its whole label
and destination.

Root-level `mermaid` and `dot` fences draw diagrams. Diagram source is limited to 50,000 UTF-16 code
units. DOT runs off the main thread, refuses SVG above 2,000,000 units, and terminates after a
5-second deadline that includes queued time. These bounds are not a RAM cap.

Live DOT values belong in quoted `label`, `xlabel`, `headlabel` or `taillabel` text, never syntax,
HTML labels or other attributes. Live Mermaid values belong in plain quoted rectangular flowchart
node labels declared on their own lines. Text requiring Mermaid escaping refuses clearly, with DOT
as the alternative. In diagrams with live values, set direction in the `flowchart` or `graph` header,
not a `direction` statement. Static diagrams retain their native syntax.

App builds ship one `THIRD_PARTY_NOTICES.txt` for the whole application, including the dependency
inventory and additional font and embedded-engine terms. Development serves the rendering
supplement; production adds the dependency inventory. Notices are not stored in notebooks.

## Notebook presentation

Edit and Preview share the same running notebook. Switching with the mode control or Mod+E keeps
module values and chosen controls. Preview shows an article, without cell editors or Sources.
The draft bar places Run all and Dependencies in a separate group before the mode switch, then the
host's primary action and theme. Preview omits the two edit-only controls without resizing or moving
the remaining controls' group.
Edit mode splits code and output when the notebook column reaches 58 rem, and stacks output below
code otherwise. Full-width views keep their controls inset from the pane's edges in either layout.
The cell menu's Code and Output choices persist in the notebook: an omitted `read` shows output,
`read: []` shows neither, and `read: ['code']` shows source without starting that body. A displayed
output can still run hidden inputs it needs.
Opening or closing an editor menu or picker keeps the page's scroll position. Adding a cell focuses
its editor and reveals it with the nearest scroll, leaving an already visible cell in place.
Cell deletion uses two presses in the same danger item, without resizing the menu. Escape, moving
the pointer away, or focusing another item cancels confirmation. Undo remains local to source and
data edits, not notebook structure.

Preview and reader pages give code, views, outputs and controls separate rounded cards. Source tabs
sit inside the code card. Small gaps group a cell's sections, with a larger gap before the next cell.
Text cells remain prose. Frame cards draw their edges inside the card without taking layout space,
so the frame and its recorded sizer keep the same dimensions.
Code, view, value and console cards share their outer edges. Checker problems wrap within that column,
with their text inset to match the text inside the cards. Value and console cards do not change frame sizing.

Link to a visible cell with `#cell-<name>`, such as `[Settings](#cell-settings)`. Edit, Preview and
the reader leave the destination below the page bar, with room for touch controls as well.

Hosts import `AppProvider` and app chrome from `@typerionlabs/editor/app`. Load `DraftPage` from
`@typerionlabs/editor` only for authoring. It injects the editing reducers into that provider's
existing store rather than creating another store.

`EditorHost.notebookGroups` supplies separate sidebar lists. Each `NotebookGroup` has a stable `key`,
`label`, optional `glyph` and `info`, its own `store` and `edit(id)` path, and optional `hideWhenEmpty`.
Omitting the groups or passing an empty list keeps the single **Notebooks** list unchanged.
`host.store` still receives New and Open. A row's optional `status` supplies an accessible dot using
`accent`, `warning` or `muted`; `description` supplies extra context announced with the row.

A group's optional `initialNotebooks` is a serializable list of `NotebookSummary` rows already loaded
by the host. It seeds that group's query on the server and during hydration, without a mount refetch.
Store subscriptions and later query refreshes still update the rows. Pass only rows for the group's
current owner and store. Omitting it keeps the existing browser-loaded behavior. An empty-state
sentence appears only after a confirmed empty result, never for loading or placeholder rows.

Give each group an explicit `ownerKey`. When defined, its store's `keptListStorageKey` must hold
`{ownerKey, entries}` with that exact key; another owner's cache never paints. An undefined
`ownerKey` uses the existing bare-array cache for this browser's own list. Kept entries contain only
public `NotebookSummary` fields, never notebook source or credentials. The store's `readKeptList()`
and asynchronous methods must be scoped to the same owner. Changing a group owner or store retires
the previous query and pending removal's UI effects.

Pass a group's store to `<DraftPage id={id} store={group.store} />` when that route edits a different
list. Opening, saving, recovery and draft actions stay in that store, even when another store has the
same id. Omitting `store` uses `host.store`; changing it opens a new editor.

To remember a draft's place, pass `editorPlaceKey`, a complete caller-owned `sessionStorage` key
namespaced by owner, store and draft. The local route supplies its browser-local draft key. Hosts own
their namespace and purge. Omit the key to disable place persistence without disabling cell links.

`host.slots.notebookMenuActions(notebook, store, access)` supplies extra operations for both a notebook
row and its title menu. It receives the notebook's `id` and current `title`, plus the store that owns it.
`access` is that store's mounted `DraftActionApi`, including `replaceSaved`, or `undefined` when no
editor of the notebook is open in this tab. The title menu receives its own editor's access. Sidebar
rows receive it only for the same notebook and store. Use `access.replaceSaved` to replace an open
notebook's saved text through its editor, so no stale edit or recovery journal survives the replacement.
Existing two-argument slot functions remain valid.
Return page actions, optionally with `tone: 'danger'` for a destructive consequence. Normal actions
precede **Download .typerion.md** in the title menu; destructive actions precede the confirmed
**Delete…** in both menus. Download reads the live editor and works offline. Other pages may provide
their own `PageFrame.titleMenu` node without changing their heading.

Notebook titles and descriptions keep their line boxes between Edit and Preview, including an empty
description. Ordinary page headings omit an empty description.

An action may return or resolve to a short string. Core shows it by that menu's trigger for a few
seconds and announces it once. A row reserves space for the note beside its menu, truncating the title
rather than covering it. A title-menu result briefly replaces the entire save status at the replaced
word's text origin and baseline, without moving the bar. Save words stay tight against the edited time.
Without a save status, a narrow screen puts the result below its trigger. Long results truncate within
the bar or row. A newer action clears the previous result. Late results from an earlier action or a
retired menu stay silent. Returning nothing shows nothing.

`slots.notebookMenuNote(notebook, store)` supplies a short heading above the actions in both menus.
It receives the notebook's `id`, current `title` and actual store. Omit it or return `undefined` for no
heading. The note is separate from the action list.

`host.onPageTitleChange(title)` receives the live page title after client commit. The host formats and
sets its document metadata. Core adds no suffix and calls nothing when the callback is absent.

`AppProvider` owns one lazily loaded Settings dialog. Hosts call `useApp().openSettings()` from
`@typerionlabs/editor/app` to open it from their own menus, with the same sections as the sidebar gear.
General contains Appearance and Editor. Settings keeps its title and close X in the header, without a
Done footer. On phones it uses the same full-window sheet as the side panels, with a section list and
Back. Desktop sections use a wider, taller frame up to a readable maximum. Only the content column
scrolls, with edge shadows indicating more content. Its scrollbar reaches the frame's outer edge,
with padding inside the scrolling area and a stable gutter on desktop and phone.
`host.slots.settings` adds sections with a stable `id`, `label`, optional `glyph`, and
`render({onClose, onNavigate})`. Use `onClose` after owned work. Before following a same-tab link,
`onNavigate` removes Settings and its containing phone drawer immediately, before navigation can
interrupt a sheet's exit. The link keeps ownership of its destination.
Hosts with deferred sections use `host.slots.loadSettings()` instead. It returns the same section
list after loading all section code and first-render data. Settings waits for that result before
showing its navigation, including when opened by a fragment. Nothing loads until Settings is requested.
Two or more sections show a sidebar on desktop and a section list on phones, with one detail panel
at a time. Link to `#settings/<id>` on any app page to open a section directly, or `#settings` for the
default. Ordinary dismissal consumes the Settings fragment without changing the path or query.
On phones, fragment navigation waits until the sheet has left, so browser scroll restoration cannot
interrupt dismissal.
Hosts keep `useHash()` reactive alongside `usePathname()`, so client-side navigation opens the same
section as a direct visit. `useHash()` returns the fragment without `#`.

`SectionNavigation` from `@typerionlabs/ui` wraps vertical React Aria tabs. Pass `selected: undefined`
to show the first section on desktop and the section list on phones. Passing a section ID opens its
detail on both. Section changes keep the same content window, and phone Back restores the chosen row.
Rows keep the normal control cursor. Hover highlights its own row while selection remains visible,
and hovering the selected row uses the shared active-hover layer.

`Dialog` and `AlertDialog` from `@typerionlabs/ui` share a title-left, close-X-right header. The close
control has a tooltip and is unavailable while busy. Action dialogs keep their real footer actions.
Their bodies scroll at the frame's outer edge, with inside padding and a stable scrollbar gutter.
Omit `Dialog.actions` when dismissal is its only action.

`CopyBlock` from `@typerionlabs/ui` shows selectable code or a prompt with a copy icon at the right,
centered for one line and top-aligned for multiple lines. Pass `text`, an optional accessible `label`
and `variant="primary"` for the page's main action. Long lines wrap beside the icon on phones.
After a successful copy, its glyph swaps to a check and its tooltip to “Copied” for two seconds, with
no animation. `COPY_CONFIRMATION_MS` keeps that interval consistent across copy controls, including a
host's Share action. Clipboard feedback uses one initially empty live status, and repeated copies each
announce once. Failure text enters the DOM only after a refused copy. The manual-copy fallback remains
selectable. Two empty feedback lines keep the block still when the message wraps on a phone.

Public pages outside `AppProvider` pass `homeHref` to `PageFrame`. They share the app's page bar,
heading layout and theme control without creating notebook storage or an account session. Their route
owns document metadata.

`onPreferenceChange` reports explicit theme and key-binding edits only. Initial loading, system
changes, cross-tab updates and `useApp().restorePreferences(snapshot)` stay silent.
`useApp().readPreferences()` returns the page's chosen overrides. An omitted theme follows the
system, and restoring a snapshot replaces the local choices without reporting another edit.

Hosts render `EARLY_INPUT_SCRIPT` from `@typerionlabs/ui` in the page head before their controls.
`TextField` then adopts text, email, password and multiline input entered before hydration into the
controlled value, including a cleared field, and retires the captured value after adoption.
`NativeSelect` adopts an early choice, and native buttons adopt an early press once.
Controls disabled at hydration discard captured input, so enabling them needs a fresh interaction.
A native button also stops replay if adopting an earlier press disables it.

`TextField` puts its label above the field by default. Set `labelPlacement="inline"` to place it beside
a shrinkable input. Descriptions and errors stay below both.

For a standalone reader, prepare the exact notebook and its real compiler build with
`prepareNotebookReader` from `@typerionlabs/editor/reader/prepare` at the build or server boundary.
Pass the trusted result to `NotebookReader` from `@typerionlabs/editor/reader`; it needs no editor
provider. Keep the preparation entry out of the browser reader bundle. Replacing its source object
or sandbox origin starts a separate runtime owner.

The recorded first view loads no run-admission or control-restoration code. The reader loads that
code during asynchronous run preparation. A replacement runtime admits its own run before visible
cells start, so retry preserves controls without leaving native views blank.

To store a prepared reader, write it with `writeReaderBuild` from `@typerionlabs/editor/schemas`,
which holds the notebook as its file text, and read it back with `readReaderBuild`, given the reviewed
file text. It answers `read`, `newer` or `malformed`, never throws, and refuses a build of any other
text or one whose parts don't belong to its notebook. Read it on the server: the page gets the reader
already read, and never loads the notebook's parsers.

Prepared prose and plain source render on the server. Syntax coloring loads near its code block,
without CodeMirror. Output bodies start within 400 px of the notebook document's viewport, through
the full held manifest. Visibility separately controls clock ticks.

The app's Mod+B, Mod+E and Mod+Shift+Enter shortcuts also work from focused views and figures.
Keys handled inside a view's widget stay local.

## Compiler notebook imports

A compiler `DependencyResolver` receives the authored `typerion:workspace/notebook` specifier and
its saved hash, when pinned. Return `{kind: 'notebook', snapshot}` for a published notebook.
The snapshot contains the exact file `source`, its `sha256`, and its attachment `manifest`.
The compiler recomputes the source-and-manifest digest and checks both the supplied and requested
hashes before reading the source. See the [snapshot contract](packages/format/SPEC.md#published-notebook-snapshots).

`checkIsNodeSpecifier` from `@typerionlabs/format/node-specifier` validates the public notebook and
constants namespace. This pure entry loads without the source parsers and rejects SDK and private
module identifiers.

`@typerionlabs/format/cran-packages` holds the CRAN name and version rule the check and the run
share, also exported from `./schemas`. This entry imports nothing, so a build config that Node
loads natively can read it.

The last code cell is the notebook's public entry. Its real sibling and notebook dependencies form
one checked graph with private, hash-qualified module identities. A successful build includes this
captured graph in `built.dependencies`, separate from the root's `javascriptByCell`.
Each captured notebook's optional `moduleByBuiltIn` maps SDK names to context-bound module aliases.
Hosts bind these aliases to the executing cell's SDK context, rather than caching them as cell bodies.

Save `BuildResult.importPins` in `notebook.lock.imports`. Ordinary checks keep those immutable pins.
Call `checker.check(notebook, {imports: 'update'})`, or pass the same import option as the fourth
`buildNotebook` argument, to request newer direct publications explicitly. Published dependencies
must already pin their own notebook imports and npm versions. They never borrow the root's npm pins
or resolve a new Python package closure.

If a provider returns a snapshot already on the active import path, the compiler refuses it with
`notebook-import-cycle` and names the cycle by its authored addresses, excluding the path into it.
Importing a different, older snapshot of an ancestor remains valid.

One captured graph cannot use conflicting PyPI or CRAN versions: Python and R each share one
interpreter. The compiler refuses the graph and names both notebooks and versions. npm module
specifiers retain each imported notebook's own version.

Python exports use the checked types found with TypeScript import stubs. The compiler propagates
those types through later language crossings, and editor queries reuse the latest checked types.
Exports without a representable checked type remain `unknown`.

### Cell ownership

A shared value belongs to the cell that made it. Importing cells cannot change its supported data.
TypeScript freezes shared plain objects and arrays.
Python importing cells receive private, writable copies of supported native data.
R's ordinary vectors, lists and data frames use copy-on-modify.
Stateful objects are outside this guarantee. The guide's `cells-and-values` topic lists supported types,
exceptions and limits.

TypeScript imports from cells and notebooks expose deeply read-only data while producer-local
construction stays mutable. Check-only import faces refer lazily to the real exports' types and are
cached by source text, only for modules another cell imports. Checking emits no extra declarations
and uses the same TypeScript session as navigation. Navigation and native-language stubs read the
authored modules rather than the read-only faces.

## Published definition positions

A successful `buildNotebook` result includes `built.definitionPositionsByCell`: a map from raw cell
names to maps from raw export names to authored `{from, to}` spans. Offsets use UTF-16, with an
exclusive end. Keep this manifest with the exact source snapshot and publication version that
produced it. Transport maps as entry arrays so names such as `__proto__` remain lossless.

TypeScript uses real export tokens, with native definition queries when lexical discovery cannot
read JSX or locate a declaration. Python uses ty's unique local identifier selections, including
direct assignments, functions and classes. Native targets in another cell or an external file,
alias clauses without a local identifier selection, and ambiguous reassignment targets have no
position. R uses its existing exported-assignment selection. Synthetic data, SQL and text exports
have no authored declaration position. A missing export position reveals the known whole cell,
never a guessed offset.

`built.valueExportsByCell` separately catalogs declared runtime value names. A dependency bundle
has the same catalogs in `valueExportsByModule`, addressed through its captured module identities.
Each catalog has `names` and `completeness: 'complete' | 'partial'`. Unresolved or ambiguous star
exports make it partial, so consumers must not infer that an unlisted name is absent. Type-only
declarations and definition positions are not runtime value catalogs. Names do not promise that
their values have run or can cross languages.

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
   expected cells but no terminal output fails. `finish` closes the capture and releases working state;
   `dispose` abandons it.
4. Persist the `manifest` and `assets` returned by `serializeRecordedView(snapshot)`. The version-2
   JSON manifest uses entry arrays for maps. SVG, Vega-Lite and Plotly figures become separate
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

Recorded results stay unmarked until live results replace them. Result labels load at that handoff,
without remounting output. Retained live output is marked from captured dependency names and prepared
prose slots, without loading import or Markdown parsers. Current reader output adds no caption.

A control change made while a record is showing stays visible and reaches the cell after its first
live run. Chart picks follow the same handoff, using the live chart's binding and accepting only picks
its axes can hold.

`shootPageCard(page, {previewCell})` from `@typerionlabs/run/card` shoots a page's preview card, set
on a 1200 by 630 card of the page's own surface color, as a PNG and a WebP in base64. A `previewCell`
the page shows is the card: a text cell whole, a SQL cell's highlighted query, a data cell's table
without its search and paging, any other cell its figure, or whole with none. Without one, or when the page doesn't show it, the card is
the page's first figure, or its first code cell that printed or exported something, or its title and
summary. Frame edges and rounded clipping are hidden only during capture, so the picture shows
the content on the card's own surface. It draws on a canvas in the page's own browser, so it needs no
image library.

`bun run cards:write data-cells sql-cells` reshoots only the named notebooks from
`TYPERION_CARDS_ORIGIN`, in light and dark, at 1200 and 640 pixels wide. The writer honors each
notebook's `preview` cell and scrolls its opening output into view before waiting for deferred
figures, diagrams and fonts. A text-only notebook keeps a text card. Every card size stays a
separate file, including pictures smaller than Vite's inline limit, so only the shown theme's
first row preloads and pictures below it remain lazy.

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
traversal; this snapshot-only bound does not change the live file API.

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

`/examples/forecast`, "Live earthquakes", fetches the past day's events from USGS's public-domain feed,
which needs no key and allows any origin, each time a reader reaches it. A failed fetch says why and
offers Run again. Its record shows a saved answer until the live run replaces it.
`replayLibraryFeeds(page)` from `@typerionlabs/library/replays` answers each live feed an article reads
with the answer its record was made from, kept in `packages/library/src/replays/`. `records:write`,
`cards:write` and the library specs use it, so neither a record nor a test depends on the feed. To
refresh the saved answer, replace that file with the feed's current answer, cut to the fields the
article reads, then rerun `records:write` and `cards:write` for `forecast`.

## Vega-Lite chart picks

`chart(spec, {pick})` from `typerion:view` returns a signal. Omit the options to draw without a pick.
An unplaced legend moves below a phone chart and back beside it when the frame widens.
The modes preserve the authored pick shapes:

- `x`, `y` and `color`: `isPicked`, `range`, `categories` and `contains(value)`.
- `xy`: `isPicked`, `x`, `y` and `contains(x, y)`.
- `point`: `isPicked`, `row`, `x` and `contains(value)`.
- `points`: `isPicked` and `rows`, in source order.

Ranges and categories have matching reader controls. Category lists above 200 entries remain
pickable on the chart instead of drawing every option as a pill. Point picks require inline
`data.values` or a top-level named dataset. Aggregated marks without a source-row identity cannot
be point-picked.

Combined chart-pick metadata is limited to 4 MiB per cell. Oversized metadata fails the cell clearly
instead of leaving it running. Recorded figures retain their spec and first data page, without live
pick bindings or table-query handles.

Both `point` and `points` pick the visible SVG shape when marks overlap. Legend picks also work with
independent categorical color scales in composed charts. Their categories form a first-seen union.
A picked value belongs to every view that shows it, even when the views give it different colors.
The reader control uses that value's first swatch.

Vega-Lite charts with inline or top-level named data have **Show data** below the figure. The
table uses the same search, filters, sorting and pages as other notebook tables, without fetching
remote chart data. Point-pick charts also offer **Picked only**. Chart gestures turn that view on
unless you turned it off. Unchecking a table row keeps it in the current view.
Table picks use the chart's existing control and re-run its consumers, while changing the table's
view does not change the pick. Closing the table resets its search, filters, sorting and page.
Row controls keep keyboard focus while the table refreshes their pick state.
If the data cannot form a table, **Show data** explains why and the chart still renders.

## Vega-Lite chart scrolling

When an interval selection binds scales (`bind: "scales"`), plain wheel scrolling stays with the
page. Hold Ctrl or ⌘ while scrolling to zoom the chart. If a nested chart binds scales, this policy
applies to its whole figure.

On a touch screen, one finger scrolls past the chart. A swipe shows “Use two fingers to move the
chart”. Spread two fingers to zoom, or move them together to pan.

Vega-Lite, native Plotly and zoom-enabled Matplotlib charts share **Reset zoom** below the figure.
It returns to the drawn view and puts focus back on the chart. Its reserved place keeps the data row's
height when it hides.

## Observable Plot figures

TypeScript cells pass a figure from `@observablehq/plot` to `chart(Plot.plot(…), {pick, label})`.
It draws as SVG with the page's colors, hover and tap details, keyboard navigation and **Show data**.
Picks support `x`, `y`, `xy` and `points`, read by other cells through the same signals as Vega-Lite.
An absent axis, or a `point` or `color` pick, gives a clear refusal.

SVG displays carry optional hover marks and an axis pick map. Recorded figures keep their marks,
never live pick bindings or maps. If marks exceed the total text cap, the chart keeps drawing and
axis picking, and explains why details are unavailable. Axis picks stay keyboard-focusable without
mark details, and Escape clears their selection.

For every chart, Escape or moving focus away hides the details without resetting the keyboard's
reading position.
Calendar-day details use the same words across libraries, including a two-digit day:
`Day: Jan 01, 2025`. Observable Plot and Plotly share the runtime's UTC date formatter.
Vega-Lite and Altair also keep plain ISO days in UTC in explicitly listed tooltips, even when the day
is not drawn on an axis. Date axes, picks and **Show data** keep the same calendar day in every time zone.

SVG pick maps can carry shared-axis panels, whole-bin boundaries and drawn legend metadata. Category
order follows the visible legend. Each retained Matplotlib redraw carries fresh mark details or a
capped refusal, rather than keeping the previous drawing's geometry.

The Plot e2e replays pinned real runtime and checker responses from `plotResponses.fixture.har.zip`.
Its provenance includes source URLs, SHA-256 hashes and upstream license notices. An uncaptured
external request fails the spec instead of reaching the network.

## Matplotlib figures

Python cells use `from typerion.view import chart` and `chart(figure, alt='Trial yields')` to show a real
Matplotlib `Figure`. A cell shows one figure. Ordinary `__all__` exports keep their Python object
identity, and drawing a figure does not require `__all__`.

Default series use the page's category palette. An authored `axes.prop_cycle` keeps its own colors.

Bind a reader's axis choice with `picked = chart(figure, pick='x', label='Picked')`.
The supported modes are `x`, `y`, `xy`, `color` and `point`. Omit `pick` to draw without a selection.
The label defaults to a direct assignment's name. Picks expose `is_picked`, `range`,
`categories` and `contains(value)`. An `xy` pick has `x`, `y` and `contains(x, y)`.
Until a reader picks, numeric and date ranges cover the plotted values and category picks include
every category. A reader's move reruns the Python cell with the updated native pick.
Use `pick='color'` for named series. Native legend entries and the category controls share the
same pick, in the drawn legend's order. Lines, scatter points and bar groups retain their own colors.
A Python cell that imports the pick reads the same categories and membership after selection and clear.
Use `pick='point'` to read one mark's `row` and native `x` value. Categories stay strings, dates stay
Python dates, and clearing returns `None` for both. Marks retain their backing-row positions even
outside the current axis limits or after a zoom redraw. Unsupported geometry refuses point picking
instead of returning a different row.

Histogram drags take whole bins. A drag in any panel with matching picked scales draws the pick in
every matching panel. Number, date, categorical and reversed logarithmic axes retain their units.
The keyboard controls beside the chart make the same choice as a drag.

`chart(figure, zoom=True)` requires rectilinear 2D axes and retains the first plot's continuous axes.
Its SVG display includes a `chartId` and zoom metadata in SVG points, with date domains in epoch
milliseconds. Linear and logarithmic axes may be reversed. Category axes are excluded. A fully
categorical plot or a 3D figure refuses zoom. A nonzoom 3D figure remains supported.

Readers hold Ctrl or ⌘ while scrolling to zoom. Plain wheel and one-finger gestures scroll the page.
Drag to pan a chart without a pick. On a bound chart, drag to pick or hold Ctrl or ⌘ to pan.
Use two fingers to pinch and pan. With the chart focused, `+` and `-` zoom,
Shift and the arrow keys pan, and `0` resets. **Reset zoom** returns focus to the chart.
Python redraws the retained figure at the new limits, with fresh details and axis geometry.

Hosts call `RuntimeHost.redrawChart(cellName, chartId, {x: [left, right], y: [bottom, top]})` to redraw
the actual retained figure without evaluating its author. Omitted axes return home. Pass `undefined`
or `{}` to reset both axes. Limits must be finite and distinct. Logarithmic limits must be positive.
An unknown or retired figure resolves to `undefined`, never an empty SVG. Replacing, dropping or
renaming its author, a failed body, Python worker retirement and host disposal followed by frame
removal retire ownership and settle pending redraws. A successful same-incarnation author rerun keeps
eligible reader limits.
The host refuses excess pending redraws before sending more work. Wait for an accepted question to
finish before requesting another.

A figure also has **Show data**: a row for every value its first plot draws, from its lines, points,
bars, contours and linear-axis hexbins, or a 3D plot's lines and points. Hexbin rows give each bin's
center and its colorbar value. Columns take the axis labels, with a series column
when the plot has several or a legend, and a colorbar's label for its values. Every row is kept. A
plot whose columns would share a name still draws, and **Show data** says which name.

Its first 2D plot also carries hover and tap details, read one mark at a time with the keyboard.
Date axes keep their dates and axis labels name the values. Marks outside the drawn axes are clipped
without discarding backing rows. If mark details exceed the runtime limits, the figure and its data
remain available with a visible explanation. A retained redraw replaces the marks or their refusal
together with the SVG, never reuses the previous drawing's coordinates.

The retained-axis API remains Matplotlib-only. Picks can be combined with `zoom=True`: every redraw
updates the pick's coordinate map and keeps the selection drawn. Plotly and Altair figures refuse
`zoom=True`. JavaScript's raw `svg(markup)` has no retained zoom capability.

## Altair charts

Python's `chart(figure, alt=...)` also accepts a native Altair chart. It draws the chart's complete
Vega-Lite specification through the existing renderer, preserving authored configuration. Explicit
`alt` becomes its description. Inline values and named datasets back Show data with their real rows.
Use Altair's `.interactive()` for its own zoom. `zoom=True` remains Matplotlib-only.
Use `pick='x'` or `pick='y'` for number or date ranges, whole histogram bins, or categories on that axis.
Its native pick exposes `is_picked`, `range`, `categories` and `contains(values)`.
Use `pick='xy'` for both axes, with `x`, `y` and `contains(x, y)` on the returned pick.
Use `pick='color'` for the color encoding's categories, selected through its legend or category controls.
Vega resolves the actual scale before the cell publishes its pick to readers.
Use `chart(figure, pick='point')` for one original row or `pick='points'` for several.
The returned pick exposes `is_picked`, `row` and `x`, or `rows`, and reruns its readers.

## Country maps

The sandbox serves 177 Natural Earth country shapes at `/data/countries-110m.json`, as TopoJSON's
`countries` feature. The file and its [provenance](packages/runtime/src/vendor/data/README.md) ship
with core. No external data host is needed or allowed by the display frame.

Vega-Lite and Altair maps keep their country rows inline and look up the shapes from that URL.
Use TypeScript's `chart(spec, {pick: 'points'})` or Python's `chart(figure, pick='points')`.
R opens the same path with `sf::st_read`, wraps the dateline with `sf::st_wrap_dateline`, and draws
one `geom_sf` layer through `typerion::chart(plot, pick = "points")`. A native map pick requires one
panel and one shape per data row. Picks retain the rows without their geometry.

Click or Enter toggles a country. Arrow keys move among countries, and Escape clears the pick.
`point` selects one country, while `points` keeps several in source order. Other cells read the
selection through the usual chart-pick API. Plotly's separate CDN basemap remains out of scope.

## R figures

Use `typerion::svg(markup)` to show an authored SVG document through the shared SVG renderer.
An SVG, chart or table occupies the cell's one display face.

Plain `plot()`, `hist()` and `barplot()` draw native SVG. A ggplot2 or lattice object draws through
`print(p)` or a visible last expression, including explicit prints inside loops and functions.
Assignment alone does not draw. These figures use the same chart reader, keyboard, hover and tap
details as `typerion::chart()`. **Show data** keeps all projected rows, including real dates and labels.
A detail-limit refusal does not discard those rows. Unsupported native geometry still draws,
with an explanation when its details or backing data cannot be read.
`typerion::chart()` still adds picks that feed other cells, custom alternative text and Plotly.
Plain figures default to 7 by 4.5 inches. Call `dev.new(width = 7, height = 3)` before drawing to
choose a different size. Two plots or a plot and `typerion::table()` get the one-face error.
A plot and `print(frame)` work together: the data frame goes to the log.

ggplot2 and lattice use the page's category palette by default. ggplot2 draws without its own
background so page inks work in light and dark. Authored themes, geom defaults and lattice
`par.settings` keep their choices.

ggplot2 boxes expose one summary row per group: Max, Q3, Median, Q1 and Min of the value axis.
Max and Min are the drawn whisker ends, excluding outliers. Violins expose one span per group,
not the density samples along their outlines. Keyboard details and **Show data** use these same
summaries, with facet columns kept for each panel.

Rectangles from `geom_rect()` expose their authored rows, as waterfalls and funnels do. Their hover
and keyboard details sit at each rectangle's center, and a pointer can read the whole rectangle.

Bind a reader's axis choice with `pick = "x"`, `"y"` or `"xy"`:

```r
picked <- typerion::chart(plot(0:99, 0:99), pick = "x", label = "Picked")
#' @export
ends <- picked$range
```

Omit `pick` to draw only. `label` defaults to a direct assignment's name. The returned pick exposes
`$is_picked`, `$range`, `$categories` and `$contains(values)`. An xy pick exposes `$x` and `$y`, and
`$contains(x, y)` checks both axes. Date ranges retain their R date or time class.

ggplot2, lattice and base R accept `pick = "point"` for one drawn mark. A point pick exposes
`$is_picked`, `$row`, `$x` and `$contains(values)`, retaining native dates.
Polar bars pick their slices instead of axes.
A donut with one data row per slice keeps the complete row, and its fill category names `$x`.
Use `pick = "points"` for several marks in any of these libraries. Its `$rows` data frame retains
native types and chart order, including complete source rows for a donut with one row per slice.

For ggplot2's discrete color or fill groups, use `pick = "color"`. Native legend entries, mark
clicks and category controls share the same choice. A drag across violins selects every group
it crosses. Base R and lattice keep axis picks and explain how to use ggplot2 for a color pick.

ggplot2 histograms select whole bins. ggplot2 facets and lattice panels share a choice when their
picked axes match the first panel's scales, even when an unpicked axis differs. The range controls
below the chart bind keyboard changes to the same native pick. Without `pick`, keyboard detail
navigation does not select notebook data. Unsupported coordinates or transformations explain how
to draw without a pick. R charts do not accept Matplotlib's retained-axis zoom options.

## Plotly figures

Python's `chart(figure, alt=...)` also accepts a native Plotly figure. R's
`typerion::chart(plotly::plot_ly(...), alt=...)` accepts a Plotly widget. Supported native packages
are Python Plotly 7.1.0 and R Plotly 4.12.1, using hash-checked Plotly.js 4.1.1 and 2.25.2 bundles.
The frame loads the smallest matching bundle when it first draws the figure, not with the reader's
initial code. It does not enable JavaScript eval.

The native figure JSON is limited to 4,194,304 UTF-16 code units before parsing. Figures use the
page's font and chart colors while keeping authored trace colors and axis labels. Ordinary wheel
scrolling stays with the page. Hold Ctrl or ⌘ while scrolling, or use two fingers, to move a zoomable
chart. The shared details show native values, with keyboard navigation for flat marks and SVG shapes.

Python Plotly Express assigns the page's category colors before creating traces. Heatmaps without
an authored scale use the page's sequential palette. Explicit scales and templates keep their colors.
R resolves `ggplotly`'s scale and geom defaults before conversion, while authored palettes and fixed
colors are still distinguishable from defaults. `plot_ly`'s unchosen palettes also use the page's category
and sequential colors. Authored colors and opacity remain unchanged, even when they match R's defaults.
An unplaced legend moves below a phone chart and back beside it when wide. Long titles wrap inside
the chart below its mode bar, then unwrap when the frame widens.

Scatter, 3D scatter, bar, pie and Sankey figures retain queryable **Show data** rows. Axis labels
name plotted columns, series names distinguish multiple traces, and Sankey links name their ends.
An unsupported data representation leaves the figure visible and reports why data is unavailable.
Use `pick='x'`, `'y'` or `'xy'` in Python, or `pick = "x"`, `"y"` or `"xy"` in R, for an
axis selection. Both languages expose the same ranges, categories and `contains` predicate as
native SVG charts. Date ranges keep native dates, and histogram drags take whole bins.
Escape clears the focused chart's selection. On a phone, hold before dragging to brush.
Python also accepts `pick='color'` to select named traces with the category controls. The native pick
exposes `categories`, `is_picked` and `contains(values)`. Until a reader picks, it includes every named
series in trace order. Give each trace a name, or use Plotly Express's `color` argument.
Use `chart(figure, pick='point', label='Place')` in Python or
`typerion::chart(widget, pick = "points", label = "Places")` in R to read selected marks.
`point` returns one row and its x value. `points` returns selected rows in original input order,
including selections across traces from Plotly's lasso or box tool. Pie slices, geographic points,
treemap regions and scatter points retain their original row identities. Empty picks retain native
column types. Unsupported trace types refuse picking before registering a control.
Geographic points can draw with `figure.update_geos(visible=False)` in Python, without a basemap.
Map shapes and basemaps require Plotly's external TopoJSON asset, which core does not ship or allow
through its sandbox policy. Matplotlib's `zoom=True` and retained-axis redraw API remain SVG-only.

Recorded Plotly figures keep their native JSON, library version and observed data page in the
unchanged version-2 format. They carry no live pick binding or table-query handle. A hosted consumer
must update its schema and renderer before enabling recorded Plotly production.

A figure that cannot draw shows an error. A later valid figure replaces that error and draws normally.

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

Visibility still controls clock ticks, not initial admission. Making a held cell visible or
remounting its view does not start it. The host starts it when the reader reaches it.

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
again. Cached JavaScript module failures need Retry runtime. An unavailable or changed artifact asks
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

## Reader files

Each `file()` call draws a file chooser. In TypeScript, import `file` from `typerion:input`:

```ts
export const notes = file({accept: ['.txt'], label: 'Notes'});
export const contents = notes.isEmpty ? 'Choose notes.' : await notes.get().text();
```

`get()` returns the original browser `File`, or a readonly array with `multiple: true`. It throws
when no file is chosen, so check `isEmpty` first. Sharing an empty file signal with Python or R
does not throw while those cells import other exports.

Python uses `import typerion.input as ui` and `ui.file(accept=['.csv'], label='Data')`.
An empty single choice is `None`. A chosen file is `os.PathLike`, with `name`, `size` and `type`;
ordinary calls such as `pandas.read_csv(chosen)` read its staged bytes. `multiple=True` returns
an ordered list.

R uses `typerion::file(accept = c(".csv"), label = "Data")`. An empty single choice is `NULL`.
A chosen file is a path usable by ordinary R readers, with `$path`, `$name`, `$size` and `$type`.
`multiple = TRUE` returns an ordered path vector with the corresponding metadata vectors.

Zero-byte files remain real choices. Different files with the same name keep distinct native paths.
Python and R receive bounded sequential chunks, not one whole-file JavaScript `arrayBuffer()`.
Their staged files are read-only and are released when their choice, declaration, importing cell or
worker retires. Native paths belong to that lifetime, not to saved notebooks.

One input accepts at most **100,000,000 bytes (100 MB) in total** and **1,000 files**. A single
100 MB file is allowed. Exceeding either bound refuses the whole selection before reading or staging;
it keeps the previous choice. A file too large on its own is named, with its size and the limit, such
as "rain.csv is 250 MB. A file opened here can be at most 100 MB." Limits apply separately to each
input, not across the notebook.
Chunk size and selection limits are not interpreter or notebook RAM limits.

A chooser created before a body error remains available. A failed or skipped cell with a reachable
empty chooser shows which cell needs a file and reruns when the choice changes; its original error
remains recorded. Retry runtime restores the latest in-memory choices that the current field can
still accept. Saving and reopening a notebook does not save the reader's file bytes.

This native input port covers files only. Python and R do not acquire the other TypeScript controls.

The capture boundary uses one native snapshot for the run, preserving aliases between exports and
cells. If that clone refuses, the runtime probes each export separately, omits only those that
cannot cross, then captures the rest together. Accessors can run more than once on that refusal path.
Only the final snapshot supplies the imported values.

## Python shared types

The compiler uses ty to infer the data types of names in a Python cell's `__all__`, before execution.
TypeScript cells check against those types. Python-cell imports, source edits and removed cells update
the inferred declarations.

Named cell-value re-exports keep the defining cell's private `TypedDict` fields, including aliases.
Python functions and classes remain available to Python, not TypeScript data imports.

Python `int` and `float` annotations check as TypeScript `number`, including fields nested in shared
records, though at run time an `int` holding `True` arrives as `true` and one past 2^53 as a `bigint`.
Exact runtime floats and integer literals retain their native numeric types. A `choice` or
`multiselect` assigned once, with no hint, from options spelled out as plain strings, reads as the union
of those options, such as `"Transit" | "Radial Velocity"`. Concrete lists,
tuples and dictionaries retain supported member types only when ty confirms their built-in or
standard-library identity. Unsupported types, authored classes and abstract collection interfaces stay
`unknown`.

ty's Wasm loads inside the checker worker only for notebooks with Python cells. Checking never
executes authored cells or wheel code. Inference includes standard-library types and checked wheel
sources.

The exact source pin and the reproducible-refresh follow-up are recorded in
[`packages/compiler/src/vendor/ty/SOURCE`](packages/compiler/src/vendor/ty/SOURCE).

## R shared types

An R cell's successful run infers the types of its `#' @export` values. TypeScript and Python readers
check against those types, including data-frame columns, empty and all-null columns, and factor levels.
The editor saves these declarations in the R fence's `shares` attribute, so reopening the draft keeps
the same types. Before the first run, readers have no inferred R types. A result from an older source
or runtime never replaces the current draft's declarations.

## Package pins

Package versions live in the notebook file's `.lock` fence. Every draft offers **Dependencies**, with
each package's version, source and importing cells. The button counts unused pins and failed packages.
Unused authored pins offer **Remove**. Included, resolved and imported-notebook packages are read-only.
The panel shares the editor's side-panel space with host panels, and closes with Escape.

Press an authored npm or PyPI version to choose another stable release. An isolated checker compares
it with the current notebook before **Use &lt;version&gt;** changes the pin. Cancel keeps the old version.
A changed notebook requires a new preview. CRAN and included Python versions are fixed by the runtime.
Hover an npm or PyPI import to see its authored pin and **Change version…**.
On a phone, double-tap the import name. Keyboard users can place the cursor there and press
`Mod-k Mod-i`. The action opens that package's version chooser without changing its pin.

Use **Add** under TypeScript, Python or R to find a package and choose **Pin &lt;name&gt;** before any
cell imports it. Find and Cancel never edit the lock. Existing pins must use the version chooser.
Python names use their normalized distribution identity, and bundled packages cannot be added as PyPI
pins. R offers the one version in webR's catalog, read in a worker without starting R.

`BuildResult.dependencies` optionally describes package importers, included Python packages and imported
notebooks. Direct npm and Python imports include `at`, with their checked cell source and span, so
stale locations never describe edited text. `BuildResult.unimportedPins` carries unused pins by
ecosystem and normalized package name.
A missing ecosystem means its check could not establish ownership. Unused pins stay in the lock until
the author removes them.

## Python packages

Pin distribution names and exact versions explicitly in a notebook's `.lock` fence:

````md
```toml {.lock}
[pypi]
python-slugify = "8.0.4"
```
````

Imports never guess distribution names. `from slugify import slugify` is admitted only when the
hash-checked wheel actually provides `slugify`; an unmatched import names the missing provider.
PyPI artifacts must be platform-independent `none-any` wheels. Compiled packages supplied by
Pyodide keep its own immutable catalog and hashes.

Failed interpreter-file downloads carry `PythonPackageError` code `network`, including interrupted
response bodies, so callers can retry them without treating them as unavailable packages.

`packages/python/src/distribution.test.ts` runs offline by default. Set `TYPERION_CHECK_CDN=1`
to enable `the pinned CDN, live` during the overnight sweep. That group verifies the five Pyodide
core files and catalog against their pins. It covers **Pyodide only**, not R, charts or npm assets.
A skipped live group is not CDN coverage.

For a new or changed pin, the browser checker lazily starts pinned Pyodide and micropip in its worker.
Micropip resolves the entire dependency closure once. The saved `[resolved.pypi]` table contains every
direct and transitive version and SHA-256. Each direct distribution has `root = true` and the same
`closure_sha256` checksum of the whole closure's metadata; transitive entries omit the checksum.
A changed root set gets a fresh closure. Removed dependencies are replaced, not retained. Checking
an existing complete lock needs no interpreter; the check CLI verifies those locks but never resolves
or bundles Pyodide.

The closure checksum detects partial or manually edited metadata without starting Pyodide. It does not
authenticate the lock or prove that its dependencies are semantically valid. The runtime remains
authoritative for dependency validity.

The runtime verifies wheel bytes before installation, installs only the admitted closure without
dependency resolution, and refuses unlocked or conflicting requirements. Changing the wheel set
retires Python's installed-package state and retained objects before the replacement notebook runs.

`RuntimeHost.preloadPython()` prepares the current admitted manifest's pinned interpreter and standard
library without installing author packages, running cells or releasing held roots. It waits for
readiness and discards queued requests when their manifest or host retires. Package adoption can reuse
an interpreter that has never posted a body and has no queued body. Used interpreters still reset when
the admitted wheel environment changes.

Library articles and Preview preload Python after page load and idle, once a cell that needs it is
within three screen heights. The margin follows viewport resizing. Only a reported `4g` connection
without data saving permits this speculative download. Slow or unknown connections wait until reached
output needs Python, and R never preloads. Core readers run reached output live rather than showing a
recorded first render. Draft editors run the whole notebook on opening, regardless of connection speed.

Compiler source admission is limited to 8,000,000 expanded bytes per file, 32,000,000 per wheel,
5,000 archive entries per wheel and 64,000,000 expanded source bytes per acquisition. Entries are
checked before inflation. These source limits are not a browser or process memory cap.

`@typerionlabs/python` owns the shared pinned loader, native resolver and wheel contract for the
compiler and runtime. This full-closure lock is stricter than the PoC's floating transitive installs.

## R exports

R preserves authored export names such as `__proto__`, whether the value can be shared between
languages or is available only in R.

## Stopping Python and R cells

`RuntimeHost.stopCell` fails the running cell and retires its language worker. Subsequent cells use a
fresh worker. Earlier cells rerun when their lost language values are needed.

An R stop closes the nested interpreter before its enclosing worker closes itself, including during
startup. Disposal does not await initialization or an active R evaluation.

Dropping a Python or R cell also retires its queued work. Other cells keep their queue order, and
reusing the dropped name starts fresh work.

The runtime's drop/recovery tests report their current wait and captured host messages on failure.

## Table values

CSV data cells and Python/R workers preserve column types through nested values, including empty and
all-null tables. JavaScript receives ordinary arrays, not table wrappers.

Computed table numbers without an author format show non-integers with up to six significant digits
and integers whole, without grouping. Use powers of ten below 10⁻⁶ and for non-integers at or above
10⁹. Show `NaN` and `±Infinity` by name and missing table values blank.

Numeric table cells are right-aligned with tabular figures. Titles keep the full value. Editing,
authored text, sorting, search and picks keep the original. This applies to TypeScript, Python, R and
SQL tables and charts' **Show data**. An explicit format supplied as text stays verbatim.

Authored data cells and value-inspector previews keep every stored digit, including nested entries
and imported constants. Inspector text has no precision provenance, so rounding it could hide a
reference value's published digits.

The display rule lives in `@typerionlabs/format/numbers`. Records keep their original full-precision
text and use the same formatter when drawn, so presentation-only changes need no record regeneration.

CSV column names such as `__proto__` keep their values without changing a row's prototype.
Spreadsheet clipboard parsing keeps line breaks inside quoted fields and column names intact.

Output tables give blank or whitespace-only headers distinct numbered labels in their sort and filter
controls. The labels avoid collisions with authored names. Column names, query keys and saved data stay
unchanged, and nonblank headers keep their authored labels.

Open a column's options to filter, freeze or hide it. Frozen columns move to the start and stay visible
while the table scrolls. Show all restores hidden columns, including their frozen placement. The last
visible column cannot be hidden.

Selecting the first row or using Clear keeps an output table's height. At phone widths, value columns
share their start padding with the selection column, while each header control keeps its touch area.

Unwritten SQL cells keep their declared column types on empty rows without loading the SQL engine.

If collecting metadata would read an accessor, the whole transferred value travels without private
column hints. Hint discovery does not evaluate authored getters or iterators.

## Python tables

Import `table` from `typerion.view` to show a list of dictionaries, or a pandas or Polars data frame:

```python
from typerion.view import table

picked = table([{"name": "Mars"}, {"name": "Venus"}], select="many", key="name")
```

`select="many"` returns the original selected dictionaries in a list, or a same-kind native frame,
empty before a pick. `select="one"` returns one dictionary or a one-row frame, or `None`.
Selected rows follow table order, not click order. `key` names a unique, nonmissing column value;
without a key, each row is known by all its displayed values. Missing or duplicate keys refuse.

With neither `select` nor `key`, the call shows the table and returns `None`. Show each table or chart
in its own cell. Reader changes rerun the native body, including selections matching a search or
column filters. Python completion, hover and signature help use the real built-in API declarations.

## R tables

Use `typerion::table(data, select = "many", key = "name")` to show an R data frame.
With `select = "many"`, the result is a native data frame in table order, initially empty.
With `select = "one"`, it is a one-row frame or `NULL`. Without `select` or `key`, the call shows
the table and returns invisible `NULL`.

Selections subset the original frame, preserving factors, dates and R-only columns.
Columns containing unsupported values or matrices stay in R rather than flattening into display
cells. Frames without readable columns still retain their row count. Keys use the same unique,
nonmissing displayed values as Python tables. Reader picks and filter matches rerun the cell.
Show each table in its own cell.

R cells highlight namespaces, calls and function definitions, and leave the single quote in `#'`
unpaired. The editor completes `typerion::table` parameters and selection values (`NULL`, `"one"`,
`"many"`), with helper hover and argument hints, without running R. Enter key-column names explicitly.

## Shared pick values

The runtime preserves registered chart-pick values across TypeScript, Python and R, including open
range ends, category values, point rows and millisecond dates. Python and R filters accept scalars and
vectors. Objects that merely resemble picks remain ordinary authored values.

SQL binds axis ranges to `BETWEEN`, category lists to `IN`, a point's x value to a scalar parameter,
and a points pick to rows. Private comparison indexes leave the original category list unchanged.

Time picks use whole UTC milliseconds within years 1–9999. Unsupported dates fail before native conversion.
SQL cells whose inputs include a chart pick accept only `SELECT` statements. Move any data-changing
statement to its own cell. This includes statements that do not read the pick when the same script
depends on one.

R pick identity uses pinned webR 0.6's internal `webr:::obj_address` helper. Before changing that pin,
run the native address, integrity and garbage-collection cases in
`packages/runtime/src/sandbox/r/rLane.test.ts`. They guard the dependency's identity contract and
ensure live picks survive while discarded picks are released.

## SQL queries

SQL cells and `query()` from `typerion:sql` use DuckDB, loaded when a query first runs. Results are ordinary
JavaScript arrays with private column types; table display pages those arrays in memory.

Queries bind earlier cells and controls as data. A script's first `SELECT` reads the state after its
remaining setup statements. Use table aliases if DuckDB reports ambiguous references.

Stop cancels an active query from a SQL or TypeScript cell. Other cells keep their queue order.
SQL numbers become JavaScript numbers and may round wide integers; cast to `VARCHAR` to retain digits.

The Worker uses pinned, verified engine and JSON-extension bytes. Author-selected file URLs and
unapproved extension `LOAD`s cannot make network requests through its loader.

SQL completion uses earlier data-cell columns, stored SQL columns and compiler-known Python scalar
parameters. It also offers SQL keywords and common functions with documentation. Other code exports
are labeled as names with an unknown kind, not guessed to be tables or parameters. These requests
do not execute cells or parse export previews.

Column suggestions show the original header and insert it bare where SQL reads it as written. A name
with other characters, or a reserved word such as `order`, goes in as a SQL-quoted identifier, doubling
embedded double quotes. Accepting a suggestion replaces quotes already around the typed name, and keeps
them.

Before a query runs, DuckDB checks it against empty tables of the columns each table declares, so an
unknown column shows on its name as you type. Only a single `SELECT` whose every table is a data cell,
or a SQL cell with stored columns, is checked. Anything else, such as a file, a URL, a table function
or a TypeScript table, waits for its run. DuckDB loads for a check only once you edit a SQL cell, or
focus one on a fast connection that isn't saving data, never when a notebook only opens or in Preview.

## Editing and runs

Add, rename, reorder and delete cells from their controls. Renaming a cell rewrites its readers'
imports. TypeScript source and Markdown's live `${…}` expressions have hover, completion, signature
help, definition and reference navigation, and symbol rename. Plain prose and literal code stay outside
the language service.

Run or ⌘/Ctrl+Enter runs this cell. Shift+Enter runs code and moves to the next cell.
The next text cell opens for editing. At the end, Shift+Enter adds an empty code cell of the same
language and focuses it. The empty cell runs with its predecessor, so leaving it untouched does not
block publishing and adds nothing to the reader's page.
Shift+Enter in a text cell inserts a newline. On a phone, these shortcuts need a hardware keyboard.
⌘/Ctrl+Shift+Enter runs all cells. Completion lists and dialogs keep their own keys.

Edit and Preview use a single-select toggle group. Tab enters and leaves without changing the mode.
Arrow keys move focus. Space or Enter selects the focused mode. Icon-only choices show their name
and shortcut on hover and keyboard focus, never touch. A focused choice keeps focus while it is
temporarily unavailable, but cannot change the selection.

Code and Markdown editors use Tab to indent. Press Escape, then Tab, to move on, even when Escape
also dismisses a completion or language popup.
Each editor has an accessible description and a quiet keyboard-focus hint. Its hint reserves its
space so entering or leaving the editor does not move the cells below it.

Read-only source and loading editor stand-ins keep the reader's scroll position when Tab enters
an already visible block. Offscreen blocks reveal their nearest edge. Read-only source draws its
focus ring inside the code edge, where cards cannot clip it. Arrow keys still scroll.
Mod+Shift+Enter runs every cell from notebook controls,
including Publish, before a focused button can treat Enter as a press. Ordinary text fields keep
their own keys.

Source edits check once typing pauses, even while cells are still running. Recorded R types and SQL
columns update immediately, with batched redraws that leave the pending source check on schedule.

Cell headers keep their height and control positions while renaming or when the run status changes
width. Names and status share a baseline, with badge capitals centred beside them.

Python cells have native ty hover, completion and signature help, including local names outside
`__all__`. Queries use the current source, standard library and already-checked package sources.
They neither execute Python nor acquire packages. Completion edits refresh when the source changes.

R and Python also complete frame columns from their exports' last successful run, including empty
frames and explicit reads from earlier cells. Suggestions identify the last run and flag a recorded
schema whose source or inputs changed. Running again replaces the schema. Unknown frames keep native
completions, and known columns do not hide native methods or functions.

R offers columns after `$`, in quoted `[[…]]`, and inside common dplyr and tidyr verbs, directly or after
`%>%` and `|>`. Its existing webR session also supplies columns for local, unshared frames and built-ins
such as `mtcars`. Python offers columns in `df["…"]`, `df.…`, `.loc` column strings, and common pandas
and Polars column-taking calls, including `df.select(pl.col("…"))`. Python frames outside `__all__`,
computed receivers, and schemas created by unevaluated transformations remain unknown. Completion
neither executes those edits nor starts an interpreter or acquires packages.

Check explains missing members of canonical Python cells with their owner's `__all__` contract.
General Python body diagnostics, guidance for non-Python owners, and Python definition, reference
and rename actions remain unavailable.

A cell's Run checks the latest draft and executes that cell, changed or never-run inputs, and their
readers. Unselected JavaScript cells keep their values and effects. Python and R cells keep their
native namespaces without evaluating their bodies again. Native package pins, including Python wheel
bytes, participate in the run signature. Run all executes every runnable cell again.
R uses the notebook's direct and resolved CRAN pins, with direct pins taking precedence.
Invalid R pins block the run and identify the refused field or limit.

Admitted runs can overlap across language lanes. Each lane runs one body at a time. An earlier
queued reader finishes before a later run replaces its input, and each body keeps its admitted file
and package snapshot. An ordinary rerun does not cancel a body already running or interrupt
synchronous JavaScript.
Within one execution, Python, R and SQL cells keep notebook order so a later loop cannot strand
an earlier reader.

An R cell's exit ends its Typerion-owned SDK context. General R callbacks, including `later`
callbacks, are not cancelled when the cell runs again.

A cell-scoped run-stopping error holds that cell and its readers while independent cells run.
Readers keep their last output and show `Waiting on <cell>`, shortened to `Held`, naming the nearest
stopped input in notebook order. Execution after repair clears the wait. Notebook-wide errors still
block the run. Published reader builds and the CLI refuse any run-stopping error.

The browser records cells while they execute, renewing their stamp every two seconds. On the next
visit to the same notebook path, a stale stamp or released tab lock holds unfinished cells and their
readers out of automatic runs. The held cell says “Its last run never finished, so it didn't run.”
Press its Run to try it again, or Run all to release every held cell. Records are consumed once.
Closing a tab normally forgets runs shorter than ten seconds. If browser storage is full or refused,
notebooks still run, but the next visit cannot recover that record.

While a TypeScript, text or data body runs in the runtime frame, the host pings it every 250 ms.
An unanswered ping past seven seconds holds those executing bodies and their readers out of automatic
runs, replaces the frame, and runs the rest. Each lost body says “This cell ran out of memory or
stopped answering, so the page restarted without it.” Its hold also protects the next visit.
Python, R and SQL run in workers and are not counted as lost frame-thread bodies.
Hidden tabs suspend the watch, and a delayed first ping starts its own silence deadline.

Quick data edits share one run for the edited cells and their readers. Repairing a misfit value
resumes requests held by that data, using the latest edits to their other inputs and keeping their
control values.

In Edit, executable changes from a newer saved notebook run changed and added cells with their
readers, without restarting unrelated bodies. In Preview, saved updates wait for Update preview.
Presentation-only changes keep existing output. Changes only to saved package and resolved pins
recheck without running cells. A requested package-dependent run uses the updated pins.

A module or pinned chart-script load failure gets one automatic attempt in a fresh runtime.
A second failure keeps the error and offers Retry runtime. A manual retry starts a new pair of attempts.
Fresh runtimes restore the latest controls and table picks.

A module graph that stops arriving for 30 seconds counts as a load failure. The watch ends when
the cell body begins, so a cell's own `await` can wait longer without replacing the runtime.

## Retired view output

`RuntimeHost.dropCells` retires runs, effects, controls and picks and releases their view ownership.
When renaming, the editor keeps the completed document as previous output and gives the new name a
fresh writable iframe. A successful output commit removes the previous document; Retry and delete
remove it too. Failed or skipped replacements keep the previous output and its legend.

A retained raw DOM reference can change only the retired document, never the replacement. Renderer
cleanup may remove its own nodes, so this is retained output rather than a universal pixel snapshot.

## Editor hosts

`sandboxOrigin(notebookId, store)` receives the draft's selected store. Hosts with more than one store
must use both arguments to keep notebooks with the same ID on separate origins. The runtime and its
Edit and Preview view frames share that chosen origin. Hosts with one store may keep a one-argument
function.

`EditorHost` supplies a reactive `usePathname` and a `Script` component for trusted core bootstrap
scripts. The local app connects these to its router and `ScriptOnce`. Route changes close the phone
drawer without changing the saved desktop choice. An import that finishes after navigation cannot take
over the new page.
An early phone drawer stays visible until the native drawer finishes entering, including when React
replays hydration effects. Controls keep their tap positions and keyboard focus through handoff, even
as startup readiness changes their accessible names.

The local app reloads once when a deploy removes a module a route or its loader needs. Loader failures
share TanStack's session guard with lazy components. A failed guard or an already-spent reload leaves
the page error visible. Loads cancelled while leaving never pull the reader back.

`LibraryPage.captureCopyTarget` optionally captures a `LibraryCopyTarget` synchronously for each
**Edit a copy** action, before its lazy parser loads. The target supplies only a creation store and
`navigateToCopy(id)`. Omitting it pins the current host store, edit path and navigation for that copy.
Creation and navigation failures use the existing copy error.

`AppShell` owns the sidebar; `PageFrame` owns the page's single main landmark, title and actions.
Home uses `barTitle="hidden"` to omit the visible bar title while keeping its document title and heading.
Its optional `modes` supplies Edit and Preview, which join the actions in **More actions** when the
bar narrows. Draft titles keep their start and truncate their end.
Its optional `status` sits after the title menu; a draft fills it with whether its edits are saved and
when it was last edited. The status folds by the room available, and a folded failure keeps its full
reason on its info button.
The title menu and save line share a compact row. A menu confirmation keeps the save word's origin.
The same action callbacks serve the bar and its folded menu. Hosts extend navigation, settings,
the sidebar corner and front-page content through the existing slots.
An action's optional `onPrepare` loads its surface without opening it. `PageFrame` calls it on pointer
enter, focus, touch start and post-paint idle, and folded menu items prepare on intent too. Hosts can
use `useIntentPreparation` from `ui` for the same scheduling on their own controls.
`createLazyPart` and `useLazyPart` from `ui` share prepared code without a new Suspense delay on opening.

`DeferredShell` from `@typerionlabs/editor/reader` reserves the shell and opener in server markup.
Its `Sidebar` component prepares on opener intent or post-paint idle, including the host's notebook
queries. While the host is unavailable, its actions, group heading, notebook rows and corner use
inert skeletons in their final layout boxes. The group heading stays unknown until the host supplies
its label and icon. Every heading row reserves the info control's height, even without that control.
The real brand and working close control remain visible, with a spoken loading
status. The close control keeps keyboard focus when the contents arrive. Once the host is ready,
actions are real and usable even while an uncached notebook list is still loading.
The host puts `READER_SHELL_HEAD_SCRIPT` in its document head, and passes `DeferredSidebarProps` to
`AppShell.sidebarMount`. The sidebar mounts into the reserved navigation landmark, so opening it never
remounts the reader or its running cells. The host supplies its script renderer through `Script`,
just as it does for `AppShell`.

Reader cells load value inspection separately, only when they have exports to show. Open rows stay
with the cell output so loading the inspector never resets their state.

App lists draw cached rows while refreshing and keep them beside a refresh error. Known-empty
local lists show the empty state at once. An uncached account list uses delayed skeleton rows.
Opening a draft keeps its listed title in the page bar and heading. Known cells paint from this tab's
snapshot while fresh data opens. Unknown bodies show placeholder blocks until their cells mount.

Notebook listings share the design system's `pageBody` frame: a centered 1200 px maximum, 16 px
side padding, 32 px above the heading (20 px on phones), and 24 px between sections. `PageFrame`
uses it directly. Public hosts use the same recipe and `PageHeading` from the reader entry, with
`layout="listing"` and `ledeWidth="full"`. Listing titles reserve the same 44 px row with or without
a brand mark. `Card` and `CardGrid` serve every notebook listing. The grid has two columns only when
each can be at least 352 px wide, with a 12 px gap. Cards reserve their preview's aspect ratio,
wrapped title and clamped description from their opening attributes, so a partial HTML stream
cannot resize them before their children arrive.

In read mode, prose, standalone and table controls, and small tables start at the centered 704 px reading
column's left edge. A table wider than that column expands symmetrically up to the visual column,
then scrolls inside its own box. Figures keep their centered visual column. An article's title
shares the reading column. A draft's title stays at the page edge in both Edit and Preview, so
switching modes never moves it. Edit mode keeps its split source and output layout.

`PageHeading` caps reader descriptions at the font-independent `readableColumn` measure, aligned
with the prose. Descriptions wrap naturally, filling each line before breaking. Draft descriptions
use the full page width in Edit, Preview and their pending form, so switching modes or hydrating
does not move the heading. Home and profile listings also use `ledeWidth="full"` to fill their card column.
Leading menu glyphs, including brand glyphs, keep the row's ink. Trailing icons use `text.muted` at rest and the row's ink on hover or focus.
More contrast and forced colors keep the row's ink at rest too. Sidebar collapse and row-menu controls
follow the same muted-at-rest rule without changing their visibility or touch targets. The sidebar
header brightens on keyboard focus, so pointer focus does not change its ink during drawer handoff.

Within a menu, every item leads with an icon or none does. Cell-menu movement and read-mode choices
use the same Nucleo Sharp family, size and stroke as its other actions.

Draft hosts can fill `slots.draftAction` and `slots.draftPanel`. The action uses the existing bar and
folded menu. Its `togglePanel` callback opens or closes the same panel. The panel stays mounted while
closed, so its work continues. It owns its responsive layout and focus. `DraftActionApi` reads the
current notebook on demand, outside render, and reports check and run readiness. `runAll()` waits for
admission, not completion.

`focusTitle()` reveals Edit when the title is in Preview, then focuses the mounted title without
selecting text or closing a host-owned panel. `DraftPanelProps.onOpen()` lets an already mounted,
closed panel request opening, including after an asynchronous result. `onClose()` uses the same
page-owned panel state.

`SidePanel` pushes the page over while the remaining column can split its cells. Below that it covers
the page under the bar, with the same border and layer and no shadow or scrim. The open docked sidebar
makes covering start sooner. Below 40 rem (640 px), the panel becomes a sheet regardless of the sidebar,
so no layout returns as the window narrows.

`SidePanel` keeps its original opener across responsive layout changes. Closing its sheet returns
focus after the overlay leaves the document. A pushing or covering panel returns focus as it closes,
unless the reader has moved focus elsewhere.

Pushing and covering panels focus their heading on opening, so Tab reaches the persistent Close control
even while their content loads. Sheets and dialogs focus their first available control. Confirmations
start on Cancel, before the destructive action. Focus rings also cover native script-restored focus,
so closing an overlay visibly returns to its opener.
A focused control's name tooltip dismisses with its enclosing overlay on the same Escape press.

`Sheet`'s optional `onExited` callback runs once per close after the overlay is removed, including
with reduced motion. Unmounting an open sheet or widening it into a panel does not report a close.

While a `Sheet` slides in, a scroll no reader started, such as focus or `scrollIntoView` moving it, neither
closes it nor leaves it short of its edge. A swipe, a wheel, Escape, a press outside and a close button
still close it.

A control keeps its active look while an anchored menu or popover is open, on touch screens too.
The design system layers `hoverTint`, `activeTint`, `activeHoverTint` and `pressedTint` over the
control's own fill at 7%, 12%, 18% and 24%. Filled controls use the same progression at 15%, 30%,
45% and 60% through the `filled*Tint` tokens. Both families mix toward the scheme's text ink,
so every step preserves label contrast. Colored plain labels use full text ink on stronger layers.
Forced colors use system colors and dotted, dashed or solid contours. Keyboard focus keeps its solid outer ring.
Right-side panel toggles use `aria-pressed`. Host panel triggers use `aria-expanded` and the shared
selected treatment, so Publish's panel state cannot sound like a publishing state.
The left sidebar uses `aria-expanded` without a persistent active look. Its tooltip says
Show sidebar or Hide sidebar and includes Mod+B.
Both the early markup and hydrated controls keep the visible action's name.
Other modal triggers return to rest.
`PageAction.isPressed` and `PageAction.isExpanded` carry these states to the shared button recipe.

`slots.draftNotFound` replaces only a missing draft's body, not loading or read errors. It receives
`DraftIdentity` with the notebook ID and the actual selected store, which may differ from `host.store`.
These extensions are optional; hosts that omit them keep the existing page and dialog behavior.

`slots.draftNotice` renders a host-owned opening note with `DraftIdentity` props. The host owns its
one-time lifetime and dismissal state. Keep its component type stable across editor updates.

`save()` returns confirmed source and version. After confirmation, `replaceSaved()` pauses autosave
and calls the host's version-checked replacement. It reopens readable canonical source before retiring
the old editor. A failed reopen keeps local edits and recovery journals. Stores implement `readSaved`
without adopting or pruning recovery. Their `save` writes canonical content only; the active editor
owns journal rebasing and cleanup.

A store may supply `readCreationRefusal()` with its current reason to refuse New or Open. `undefined`
allows an attempt. A known reason appears before New or the sidebar's Open is pressed. Both controls
stay keyboard-focusable and expose the unavailable state and readable reason, including on touch.
New and Open share one visible explanation.
`store.subscribe` reports availability changes so clearing the reason enables the controls again.
Core also checks before opening the sidebar picker, reading a chosen file and creating its notebook.
`store.create` still enforces the host's authoritative limits. Lists and pending imports stay bound
to their owning store when a host changes, as do open editors and their saves. On home, a known
refusal disables the file field and shows its reason.

A store may supply `readIsCreationPending(id)` while a new notebook awaits confirmation. Notify
`subscribe` when it changes. Omitting this callback means no creation is pending.

The notebook's check line reserves one line before its first result. Its visible sentence keeps one
left edge through pending states, results and changing timing digits. A separate live outcome omits
timings, so routine rechecks with the same outcome stay quiet for screen readers.

An explicit Run announces one polite outcome without moving focus. A single cell speaks a short
console result or export value, or counts console lines, exports or table rows. Long results stay
in the named output region after the cell's source. Run all counts the cells that ran, says whether
any failed and names the first failure. A one-cell batch also includes its short outcome.
A blocked run announces its type-error count, including on repeated presses. A control change speaks
its settled short results, including a readout updated without rerunning its cell. Rapid changes
coalesce, and later background updates stay quiet until the next interaction. New control-driven
failures still name the failed cell once.
Refusal reasons remain in a named note in the cell, and runtime errors in a named error group, without
another live announcement. Both remain readable in a text cell's prose and editing modes.
Data work coalesced with a refused cell run announces only new failures, not a second success summary.
Cell deletion announces “Press again to delete.” once per attempt and keeps the menu open with
“Confirm delete” as its visible action. Leaving an armed delete with Escape, an outside click, or
moving the pointer or focus away announces “Delete canceled.” once. Completing deletion, closing an
unarmed menu, and letting confirmation expire stay quiet.

Figures expose their cell name and the drawing's accessible name outside the sandbox. Authored chart
descriptions, Plotly alt text and SVG descriptions take precedence over generated names. Otherwise
charts use the titles, axes and mark kinds their readers know. A chart with data points to Show data.
Views name their canvas, SVG or image, and diagrams name their kind unless Mermaid supplies accessible
words. A figure replaces its loading name with its drawn description and speaks that description
once. Resize reports, reactive redraws and remounting the same result in Preview do not repeat it.
Loading and failed figures have words without changing their visible layout. The notebook format
has no dedicated figure-description field.

Dev e2e runs isolate Vite dependency caches and test artifacts by port. Built e2e runs also keep
each app build under `apps/local/dist/e2e-built/<port>`, so two port pairs can run side by side.

## Test dependency cache

`bun run test-assets` fills one cache shared by every worktree and both repositories. It warms
the pinned Pyodide loader and wheel dependency closure, webR's core and lazy files, and the upstream
requests in `tools/repo/src/testAssetUrls.fixture.ts`. That request list comes from the library's
notebooks, recorded readers and native package fixtures, including DuckDB's engine and JSON extension,
Python wheels, R archives, package-version catalogs and Vega and Plotly bundles. Fonts are served by
the app itself. Dependency specs replay jsDelivr's npm release document and webR's package index from
the same cache rather than querying live registries.

Python, runtime and editor browser suites and Playwright contexts answer dependency URLs from this
cache. A miss logs
`[test-assets] network <url>`, downloads once under an inter-process lock, and atomically stores
the complete response. Each consumer reports its network and cache counts and lists every miss at
teardown. Playwright also lists the run's misses at the end. Unconfigured external HTTP(S) hosts fail
instead of escaping to the network. Reserved fixture domains (`invalid`, `test`, `example`, `localhost`,
`example.com`, `example.org` and `example.net`, including their subdomains) stay with the test's own
routes and fetch behavior, never the dependency cache.
Browser interception matches only HTTP(S), so webR's internal `blob:` transport never crosses the
Playwright routing bridge.

`TYPERION_TEST_ASSETS_MODE=fill` is the default. Set it to `strict` after filling to fail on a missing
or corrupt entry without fetching. Both modes check cached bodies' SHA-256 before serving them.
webR's versioned archive aliases may answer 403 instead of 404. The cache records those exact negative
responses too, so archive fallback stays offline. Server outages are never recorded.
Cache-contract tests fill their own temporary directories from stubbed responses, even when the real
dependency consumers run strictly offline.

When library or fixture imports change, trace the affected browser suites in `fill` mode, including
`libraryNotebooks.spec.ts`. Use `--trace on` in Playwright or `--browser.trace on` in Vitest. Add the
allowed upstream requests and reported misses to the request list, run the fill, then use a `strict`
run to check that nothing still needs the network.

The default directory is `~/Library/Caches/typerion-test-assets` on macOS, or
`${XDG_CACHE_HOME:-$HOME/.cache}/typerion-test-assets` elsewhere. `TYPERION_TEST_ASSETS` overrides it
with an absolute path, including an image directory such as `/opt/typerion-test-assets` on Fly.
Fill that directory when building the image and mount or copy the same directory for the tests.
Nothing from it belongs in Git or a product bundle.

Entries key the full upstream URL and verify the body's SHA-256 on every read. Runtime loaders
also check their original content pins. Different pinned releases coexist. Package requests fill
on demand, so the first run of a new package case can use the network. A warm run needs none.
Each process automatically prunes responses unused for 30 days, skipping active readers and writers.
Clear the default macOS cache with `rm -rf "$HOME/Library/Caches/typerion-test-assets"`, or the
Linux cache with `rm -rf "${XDG_CACHE_HOME:-$HOME/.cache}/typerion-test-assets"`. With an override,
delete that directory instead. The next fill or test run recreates it.

Local e2e browsers and persistent runtime-file profiles use Mockttp over the same cache to preserve
the browser's native HTTP cache. Vitest contexts use route replay. Proxy certificates are trusted only
by the test browser. Upstream downloads still verify TLS.
Replays declare the decoded body length, so cached streaming reads retain every pinned byte.

## Scripts

The local workspace also provides `e2e:built` and `preview`. Run
`bun run test:timing` for wall-clock budgets. Run
`bun run --cwd apps/local e2e:built e2e/firstLoad.spec.ts --project desktop` for the scripts the home
page and a library article preload, by count and gzipped weight. It builds the runtime and app, then serves the app
through Vite preview with its configured sandboxes on the next port. `preview` serves existing builds, so build the
runtime and app first when using it directly. The dev-mode specs skip these built-only cases,
including the large notebook's layout shifts while it scrolls, so the root `e2e` runs `e2e:built`
after them. A skip is not budget coverage.

`layoutStability.spec.ts` checks browser errors directly, since Vite forwards them to the terminal
in development but preview does not. Its shift diagnostics use a text node's containing element
for markup and scoped measurements, with shift times and before/after rectangles in the attachment.
Both `e2e` and `e2e:built` run it, including status rechecks, a returning Preview, and reloads of saved
edits and recovered journals through delayed prose preparation.

`e2e:runtime-files` runs the shared runtime files spec on its own dev server, with
`VITE_RUNTIME_FILES_ORIGIN` set to `runtime.localhost` at the port after the sandboxes'. The local
dev server serves that origin itself whenever the variable names one under `localhost`. It starts at
once and fills each pinned Python and R file from the shared machine cache above.
`test:timing` runs parser, runtime and editor budgets, then the app's `e2e:timing`, with one worker
and no file parallelism. It retains the same budgets. Parser blowups need a time bound because a
regular expression's internal work is opaque. Interactive tests measure latency, not just completion.
The app's three server configurations run in sequence. Persistent runtime-file contexts use
[Mockttp's HTTPS proxy](https://github.com/httptoolkit/mockttp/blob/main/docs/setup.md#mocking-https)
over the same disk cache, so Chromium retains its real HTTP cache. Each browser trusts only that
proxy's generated certificate, in memory. Upstream downloads still verify TLS. Each timing case
checks that revisits download no runtime bytes, then compares three revisits with the shared origin
served, blocked and unset. The ordinary e2e runs skip those tagged budgets.

Speech tests advance announcement timers virtually. Their log observer counts a replacement entry
even when it repeats an expired entry's words.

| Script                | What it does                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `builds:write`        | Writes each library notebook's reader build into `packages/library`, with the network. Rerun it after a library notebook, its lock, the compiler or the reader changes.                                                                                                                                                                                                                                     |
| `cards:write`         | Shoots each library notebook's preview card, in each theme, into `packages/library`, from the served app `TYPERION_CARDS_ORIGIN` names. Rerun it after a notebook's opening figure changes.                                                                                                                                                                                                                 |
| `check`               | Runs every workspace's uncached typecheck, then checks formatting and lint with Vite+.                                                                                                                                                                                                                                                                                                                      |
| `comment-fmt:check`   | Checks that comments are wrapped and formatted.                                                                                                                                                                                                                                                                                                                                                             |
| `dev`                 | Builds the styles and the runtime's sandbox pages, then runs the local app and rebuilds the styles as they change.                                                                                                                                                                                                                                                                                          |
| `dev:tailscale`       | Runs `dev`, and also serves the local app on this machine's tailnet, over HTTPS where Tailscale issues certificates.                                                                                                                                                                                                                                                                                        |
| `e2e`                 | Builds `ui`'s and the editor's styles, then runs the local app's Playwright specs on its own dev server and its built-only specs on a production build.                                                                                                                                                                                                                                                     |
| `fallow:audit`        | Finds dead code, unused exports and dependencies, and dupes.                                                                                                                                                                                                                                                                                                                                                |
| `gate`                | Runs a change-aware shadow gate from a base ref. `bun run gate -- <base-ref> --plan` prints files, suites and reasons without running them. `--head <revision>` selects a historical diff in plan mode. Static checks and the critical regression spine always run. Unknown boundaries, dependencies and shared tooling select everything. Failures return nonzero. The full-pass requirement is unchanged. |
| `prepare`             | Installs the Git hooks, then generates each workspace's Panda code in dependency order.                                                                                                                                                                                                                                                                                                                     |
| `records:write`       | Records each library notebook's first render, with its figures and whole tables, into `packages/library`, from the served app `TYPERION_RECORDS_ORIGIN` names. Rerun it after a library notebook changes, which its check fails on, or when the frames have changed: `recordedSizing.spec.ts` fails once a recorded height drifts, and the check warns before that.                                         |
| `storybook`           | Serves the `ui` and editor Storybooks, composed into one at `127.0.0.1:6008`.                                                                                                                                                                                                                                                                                                                               |
| `storybook:tailscale` | Runs `storybook`, and also serves every Storybook on this machine's tailnet.                                                                                                                                                                                                                                                                                                                                |
| `test`                | Runs every workspace's `test` script, uncached.                                                                                                                                                                                                                                                                                                                                                             |
| `test-assets`         | Fills and verifies the shared machine runtime cache, prunes entries unused for 30 days, and reports network use.                                                                                                                                                                                                                                                                                            |
| `test:timing`         | Runs tagged parser, runtime, editor and e2e wall-clock budgets serially with one worker.                                                                                                                                                                                                                                                                                                                    |
| `tsrs:build`          | Rebuilds the compiler's vendored tsrs from its pinned release and patch. `--check` compares instead.                                                                                                                                                                                                                                                                                                        |
| `typecheck`           | Runs every workspace's `typecheck` script, uncached.                                                                                                                                                                                                                                                                                                                                                        |
