# Editor behavior

Contributor reference for how the editor behaves. To write notebooks, start with the [author
guide](../packages/library/src/guide/start.md).

## Overview

`@typerionlabs/editor` (`packages/editor`) is where people write, run and read notebooks. It builds
on the compiler, which checks cells, the runtime, which runs them, and `ui`, the design system. The
local app in `apps/local` composes it, and a host app can extend it.

A notebook page shows in one of three modes:

- **Edit** is the authoring surface: cell editors, the check row, run controls and the authoring
  panels.
- **Preview** shows the notebook as a reader will see it, while the draft stays open.
- **The reader** (`NotebookReader`, from `@typerionlabs/editor/reader`) renders a published page. It
  paints recorded results on the server and loads engines only when a reader needs them.

Around the page sit the app shell (sidebar, page bar and Settings) and two authoring panels:
Dependencies and History. A host plugs in through `EditorHost` (paths, panels and the sidebar
corner) and a `NotebookStore`, which keeps notebooks. The local app's store, `createBrowserStore`,
keeps drafts in this browser.

Three rules shape most of what follows:

- **Nothing moves as a page opens.** Server paint, cached snapshots and live components share layout
  rules. Swapping one for the next moves nothing.
- **Readers load only what they use.** Editor grammars, authoring actions and the checker stay out
  of the reader's load graph. Bundle-boundary guards enforce it.
- **Runs stay quiet and local.** A run executes only what changed and its readers, keeps earlier
  output visible until its replacement arrives, and announces only what a person asked for.

Validate editor changes as described in [development and testing](development.md#validation-scope).

## App shell and sidebar

The sidebar starts open in the app and closed on published pages. A person's choice on the desktop
column becomes one browser preference that applies everywhere. Phones always start with their drawer
closed. The docked column remembers its width (232 to 420 px) in `typerion:sidebar` as
`open:<width>` or `closed:<width>`. A head script restores state and width before first paint. Its
parser lives in `sidebarBootstrap.ts`, apart from the app-only persistence and resize helpers, and
reader bundle guards keep those helpers, the `ResizeHandle` and peek interactions deferred.

On a hover-capable desktop, hovering Show sidebar peeks the same sidebar over the page. A peek never
takes focus and keeps its controls out of tab order. Clicking its toggle docks the column without
moving the panel. Phones keep their sheet and never resize or peek.

The toggle components split by placement: `SidebarToggle` is the page trigger, `SidebarColumnToggle`
holds the column's hide control, `SidebarDrawerCloseButton` closes the phone sheet, and
`SidebarContents` receives its control as content. The toggle and brand hold their final places from
first paint. Standalone page bars reuse `SidebarBrand`, and their caller supplies its destination.
`EditorHost.paths.resolveHome` lets a host choose the logo's destination on ordinary activation. The
rendered `href` stays `paths.home`. New-tab visits and other home links never call the resolver.

Notebook lists load most recently edited first. New notebooks join at the top without replacing the
rows shown, and other rows keep their order until the list next loads. Deleting asks first and
removes the row at once. A failed deletion restores the row in place and says so. Deleting the open
notebook returns home. An accepted deletion retires the notebook's saves in every tab. If the
browser cannot record that retirement, deletion refuses before removing anything.

The corner menu holds Settings and Keyboard shortcuts. Hosts reuse `CornerMenuItems` in their own
corner menu, and a host that replaces the corner provides Settings there. Closing Settings removes
its section fragment with `navigate`'s `scroll: 'preserve'`, which hosts must honor.

### Shell hosting

- `DeferredShell` accepts `prepareHost` for pending host-owned dialogs. It mounts the host without
  opening the sidebar or changing geometry. It also accepts request-rendered `sidebar` contents and
  keeps them until the live sidebar takes over.
- `AppShell` renders a `sidebarMount` inline when its target is absent. A host server uses it
  instead of its own sidebar markup.
- Pending pages reuse an enclosing app shell and never mount a second sidebar. App errors render
  inside the route shell. Only an error boundary that replaces the shell renders a new one.
- The host's draft panel stays selected when another notebook opens. Dependencies is
  notebook-specific, and History keeps its notebook-bound selection.

## Page header

Draft headers place Run all and Dependencies before History, the Edit and Preview switch, the host's
primary action and theme. Preview removes the two authoring actions. `PageModes.hiddenActionCount`
keeps the overflow threshold the same across that change. Pending and loaded headers share geometry.
The pending header's overflow stays disabled until its tools are ready.

The save state and edited time paint together, never as a partial line. A known edited time reserves
its room before hydration. The time comes from the sidebar list, without another request.

## Creating and opening notebooks

New notebook opens one empty cell in the language last used in this browser, TypeScript on the first
visit. It accepts one creation at a time, even under a double-click. Creation hands its text and
version straight to the first editor and never reopens the notebook behind a skeleton. A fresh
notebook checks its code but waits for Run.

The first empty TypeScript, Python or R cell offers a slider example as ghost text. Tab accepts it.
Typing discards it. Example and typing prompts are editor chrome, never saved content.

Choosing or dropping a `.typerion.md` file on the local home opens it as a new draft, keeping its
metadata and lock. A malformed file reports its name and line. `OpenNotebookRow.action` lets a host
add an action beside New notebook and Open…, in place of the drop hint.

Download exports the current notebook as `.typerion.md`, with unsaved source, metadata and lock. It
works offline and does not wait for checks or runs. A save conflict still offers Download mine.

A host store can create a notebook at a chosen id with `create(notebook, {id})`.
`createBrowserStore` ids are 16 characters from lowercase letters and the digits 2 to 7. The store
refuses an id it already holds in any form, including a retired one or one with an unsaved journal,
and an id it could not have minted.

## Browser storage

Drafts live in IndexedDB. Recovery journals in `localStorage` hold edits until they save. A refused
`localStorage` never fails an IndexedDB save. Departure callbacks bind straight to their effect's
saver and journal the latest edit even while another React root renders.

Failures never replace the saved copy. A failed save leaves edits on the page and shows in place of
Saved in the page bar, pointing to Download. An unreadable record stays out of the list and reports
its error when opened. A corrupt journal is left alone, and opening falls back to another journal or
the saved draft. Malformed draft text reports its line and offers a download rather than opening an
empty notebook.

## Opening without layout shift

Every surface that paints before its live component reserves the live component's exact box:

- **Buttons and links.** New notebook and Open keep their geometry through hydration. Shared buttons
  remember an early press and act on it once ready. Open uses the native file picker before
  hydration.
- **Navigation.** The router waits 400 ms before showing Loading…, then shows it for at least 400
  ms, keeping app navigation and theme.
- **Cached notebooks.** A returning editor reveals its cached heading and cells together, after
  restoring this tab's snapshot. Pending titles and descriptions use the editable fields' line
  boxes. A title-only list entry does not prove the description is empty.
- **Cached grids.** The snapshot keeps column tracks and row positions. Its reader permits only text
  and search inputs with a plain `placeholder`, makes them read-only and inert, and drops values,
  handlers, IDs and resource addresses. Drafts with data cells load the grid module before replacing
  the snapshot.
- **Editors.** Empty source stand-ins share the live editor's first line box and grid row. Drafts
  prepare Markdown before the notebook first appears. Notebooks over 40 cells keep off-screen source
  as focusable stand-ins until a row nears the viewport or receives input. Early input reaches the
  loaded editor.
- **Scroll.** A reload returns to the first visible cell and its offset in that tab. A cell fragment
  takes priority. Ordinary visits leave focus and scrolling alone.

## Cells and editors

### Language tables

Two tables keep editing and reading apart:

- `EDITING_LANGUAGES` covers every cell language plus the embedded BibTeX, HTML and CSS editors.
  Each row declares grammar, completion, symbol actions, starter, prompt, editor label, wrapping,
  line numbers and Run-and-advance support. An unavailable feature is explicitly `undefined`.
  Grammar loaders stay behind the editor's on-demand import.
- `READING_LANGUAGES` holds the reader's policy per cell language: whether a recorded cell defers
  its engine (Python, Lua, SQL), whether the reader can stop it (Python, Lua, R), and which engines
  may prepare early (Python and Lua, near a reader, after idle on a fast connection that isn't
  saving data). `READING_RUNTIME_LANGUAGES` maps wire identities onto the same policies.

Readers take language names from format's `LANGUAGE_NAMES` and never import
`@typerionlabs/format/file-languages`, editor grammar loaders, authoring actions or authoring
schemas. The runtime imports data-pin validation from `@typerionlabs/format/data-pins` for the same
reason.

Read-mode source, History previews and literal code in prose share `readCodeHighlight.ts`. Python
and Markdown use their original grammars, because their closing delimiters depend on the opening one
and precompiled patterns lose that backreference. Other languages use precompiled patterns. Visible
read-view source shows `CellLanguageLabel`, shared with Edit. Its space is reserved in CSS shared by
server paint, reader islands and live pages.

### Keyboard

`packages/editor/src/shortcuts.ts` describes every shortcut for app hotkeys, custom editor keymaps
and the Keyboard shortcuts dialog. Standard editing keys come from the CodeMirror keymap in
`editorKeymap.ts`. A drift test compares the live registrations against the descriptions in both
directions. Add a new shortcut in both places.

Code and Markdown editors use Tab to indent. Escape, then Tab, leaves the editor. A shared hidden
`aria-describedby` instruction and a keyboard-focus `KeyboardHint` say so without moving layout.
`aria-keyshortcuts` and shortcut hints use the request's platform, fixed through hydration.

Vim bindings load silently. Editors set `aria-busy` and reject typing until the bindings arrive.

## Code intelligence

TypeScript and Python have hover, completion, signature help, definition, references and rename.
Names shared across cells work from either side of TypeScript and Python imports, SQL table and
parameter references, and Markdown's live `${cell.owner.value}` expressions. R offers definition
only. Renaming a cell rewrites its readers' imports. A cell rename or cross-cell symbol rename is
one undo step, even in source whose editor has not opened. A rename that clashes with a binding
refuses before changing any source.

Hovers show symbol actions (Go to definition, Find references, Rename…) below the documentation.
Hover checks and definition navigation use separate checker request lanes. Moving the pointer never
cancels a pending go-to-definition. `DefinitionHoverActions` and `SymbolHoverActions` hold the two
action sets, and the language adapter picks one.

Python uses native ty for hover, completion and signature help, against the current source, the
standard library and already-checked package sources. It never executes Python or acquires packages.

R, Python and Lua complete data-frame and table columns from their exports' last successful run,
flagging a schema whose source or inputs have since changed. R also asks its webR session for local
frames and built-ins. `RuntimeHost.readExportColumns` serves these names on demand and caches them
per finished run. Column completion never executes cells, starts an interpreter or reads row values.
Unknown frames keep native completions.

## Diagnostics

`runProblems.ts` in the compiler decides which problems stop a run and which stop a publish. The
editor's run gate, its publish pre-check and a host's publish build all read it:

- A type finding never stops a run, in any language.
- A syntax error, an import the runtime can't wire and a notebook problem stop a run.
- Every error stops a publish except a Python or Lua type finding. A TypeScript type error still
  stops a publish, since it often means a wrong result that doesn't fail.

Placed cell diagnostics keep `isRunStopping` and `isShownAsError`. `checkIsShownAsError` marks
run-stopping problems plus TypeScript type errors, and only those get error styling. Only
run-stopping findings mark an output as needing fixes.

Quick fixes disappear after a source edit until a fresh check supplies current edits. Python syntax
diagnostics on the line being typed wait for the typing pause. This changes presentation only, not
check or run results.

In Edit, a check row under the heading reports checker and runtime state, notebook-level problems,
error counts and Run all refusals. It reserves one small action's height and grows only for longer
messages. Preview omits it and reserves no space.

## Runs

### What a run executes

Run (⌘ or Ctrl+Enter) runs one cell. Shift+Enter runs and moves on. At the last cell it adds an
empty cell of the same language, which runs with its predecessor and never blocks publishing. ⌘ or
Ctrl+Shift+Enter runs all cells.

A cell's Run checks the latest draft and executes that cell, its changed or never-run inputs, and
their readers. Unselected JavaScript cells keep their values and effects. Python and R cells keep
their namespaces without evaluating their bodies again. Run all executes every runnable cell.

A result is current when it completed against its present source and inputs in the current runtime.
Plain-text edits never make a result stale. Host readiness counts every executable cell, including
cells outside the latest run request.

Native package pins, including Python wheel bytes, are part of the run signature. R uses the
notebook's direct and resolved CRAN pins, with direct pins taking precedence. A change only to pins
rechecks without running. A presentation-only change keeps existing output.

### Concurrency

Runs can overlap across language lanes. Each lane runs one body at a time, and each body keeps its
admitted file and package snapshot. A rerun never cancels a running body or interrupts synchronous
JavaScript. Within one execution, Python, R and SQL cells keep notebook order. An R cell's exit ends
its Typerion-owned SDK context, but general R callbacks such as `later` keep running.

### Held cells and recovery

A run-stopping error in one cell holds that cell and its readers while independent cells run.
Readers keep their last output and show `Waiting on <cell>`. Notebook-wide errors block the whole
run. Published reader builds and the CLI refuse any run-stopping error.

The editor holds cells that may crash the page out of automatic runs:

- **A run that never finished.** Each tab holds a Web Lock while cells execute, recorded per
  notebook path. If a tab dies mid-run, the next visit holds its unfinished cells and their readers.
  Without Web Locks, a stamp renewed every two seconds stands in. See `runningRecord.ts`.
- **A frame that stops answering.** While a TypeScript, text or data body runs in the runtime frame,
  the host pings it every 250 ms. After seven silent seconds it holds those bodies and their
  readers, replaces the frame and runs the rest. Python, R and SQL run in workers and are not
  watched. See `frameLiveness.ts`.
- **A module that fails to load.** A load failure, or a module graph that stalls for 30 seconds
  before the body starts, gets one automatic retry in a fresh runtime. A fresh runtime restores the
  latest controls and table picks.

A held cell's Run tries it again, and Run all releases every held cell.

### Following saved changes

In Edit, a newer saved notebook runs only its changed and added cells with their readers. An idle
Preview follows saved updates in place the same way. Preview counts as busy after any reader gesture
in this opening, a changed control or pick, selected text, focus in the cells, or pending work. A
busy Preview shows an Update preview notice instead. The gate reacts to the store's notices, with no
polling.

### Mode switches

Switching between Edit and Preview remounts views from the complete runtime manifest. The old
presentation stays visible at its settled size while the new one draws at its own width, transparent
and inert rather than hidden. Only the destination owns live frame addresses and accepts size
reports. A frame gets its address only after its sandbox document loads, and ignores size reports
from an obsolete width.

## Run status and output labels

In Edit, a pressed run, or a rerun whose last run took longer than `BUSY_DELAY_MS`, shows Running at
once. Output stays mounted and adds an updating flag until its replacement arrives. A rerun expected to
be quick, such as one a control's move starts, paints nothing new: the header and caption keep their
settled words, and show busy only once the run outlasts `BUSY_DELAY_MS`. A rerun of code edited since
it last ran can't freshen its result, so its caption keeps "Code changed". After the typing pause,
the caption names the reason, such as a code change or a changed input. Failed or held replacements
say "Previous result". See `ResultOutput`.

An empty result says "No exports." only when the output shows nothing else. Above a console or
controls with no exports, the caption keeps its line without the bare word "Output", so a flag that
appears later moves nothing. The exports badge marks the notebook's exporting cell once it shares a
name. The cell's menu still opens the card when it shares none.

In Preview and published pages, a recorded result stays until its replacement arrives. Moving a
control marks dependent results without visible words, and their accessible description keeps the
reason. A cell with no output has no label and no height. Once a run outlasts `SWEEP_DELAY_MS`, a
thin accent line sweeps above the output, taking no room. A state that needs words sits on that same
line. See `OutputOverlay` and `sweepLine`.

Both components share one output frame that keeps the region's identity, its retained-result
description and its changed-input announcement. `Editor/CellView` in Storybook shows every output
state with the real cell component.

Published readers admit prose once all its code inputs are reached, even below the fold. A slider's
chart and a sentence that reads the slider share live values without starting unrelated offscreen
code.

## Run announcements

Runs speak through `ui`'s shared polite announcer, never moving focus or adding visible text:

- An explicit cell run names its result or error once.
- Run all summarizes the batch.
- Opening and automatic reruns stay silent, failures included.
- A changed input gets one combined readout once the output holds still.

Speech waits for a quiet period and rechecks the displayed result before speaking. A newer input or
run drops pending speech. See `runAnnouncer.ts`. `ViewReadout` uses `aria-live="off"` and owns no
live region.

## Outputs, figures and views

An empty output in Edit reserves its run hint's height through every run state. The first export
replaces it without moving later cells. View cells own their size and get no reservation. While a
control is in use, output hosts keep their tallest height and the page keeps the control in place.

Views and figures reuse their remembered height while their sandbox loads. Only a drawn figure
updates that height. Figures without a saved picture show a spinner in the recorded box until they
draw. A figure has 30 seconds to draw after its chart library loads before it times out.

### Saved pictures

The recorder saves a picture for Matplotlib, base R, ggplot and self-contained image figures,
keeping the smaller of a verified SVG and a 2× PNG. Each picture is capped at 256 KiB and a page's
unique pictures at 8 MiB. A figure over a cap reserves the same box while its live renderer loads.

A picture is saved only when the figure's inputs are recorded and its cells and imports read nothing
nondeterministic: no network, clock, random, dynamic code or external notebook imports. Calls into
pinned R and Python packages count as deterministic. Lua counts its pure standard library and the
figure's own functions, but not hash order, `tostring`, `string.format`, `table.sort` or the
collector. TypeScript must draw on its own canvas from its own pixels. Moving a control hides
affected saved pictures at once.

Markdown images keep their decoded width, height and aspect ratio. An image the recorder can't load
stays out of the record and loads unsized in the reader.

### Tables

`DataTable` adapts runtime selection descriptors once, into `SingleRowSelection` or
`MultipleRowSelection`, which share one table frame. Queries wait while the table's cell runs, and a
reply retired by that run never shows as an unanswered query.

## Prose and diagrams

`TextProse` keeps editing's last good formulas and diagrams. `ArticleProse` shows current failures
instead of outdated drawings. A shared rendering hook keeps their surface, template filling, styles
and anchor navigation together. `TextNotes` fixes that surface to note-only markup. Preview's
`ArticleProse` publishes newly prepared metadata so citations and notes follow edits.

A Mermaid drawing that misses its five-second deadline keeps rendering and replaces the notice when
it settles. The drawing queue keeps Mermaid's global configuration exclusive until then. An edited
or removed diagram never receives an old result.

## The reader

`NotebookReader` accepts `headingLevel` for a notebook embedded under a host's section heading. The
default is `h1`. Recorded values and their lightweight inspector hydrate with the page. Only the
interactive value tree loads later, inside its resting layout.

## Dependencies

The Dependencies panel lists, per language, the packages cells use, with sub-dependencies beneath
and links to the cells that use them. Notebook references share the same rows.

Version menus load registry lists only after a hover dwell or a press, cached by TanStack Query. A
chosen version stays busy until its preview and the notebook's next check settle. Each row has its
own preview checker. Only a preview whose notebook snapshot is still current can commit. A stale one
restores its previous version and shows why.

Add opens the package form in a non-modal popover. Menu and popover triggers share the sheet-entry
guard, because a phone sheet still entering would make a child overlay inert.

## History

History lives in the authoring panel and previews source without opening another notebook or running
cells. Current draft is the first row. A restore creates an ordinary saved-version row.
`createHistoryDates` groups rows by the reader's calendar day and locale, and
`capitalizeHistoryLabel` keeps labels in sentence case. Previews use `ReadCodeBlock`.

Stores may revoke a mounted History through `versions.subscribeUnavailable`. Revoking cancels
pending source reads, drops cached source and shows the store's refusal in place of rows or preview.

## Stories and tests

Editor stories use `Editor/<ComponentName>` with production component metadata, one named story per
case. Use the real components, such as `CellControls`, `ColumnPanel` and `DraftConflict`, rather
than arrangements of `ui` primitives.

- **Announcements:** inspect the shared `[role="log"][aria-live="polite"]` outside the notebook.
  React Aria removes each message after seven seconds. Observe additions from before the action
  rather than the final tree. `executionAnnouncements.spec.ts` covers the cross-browser cases.
- **Retained opening results:** wait for host readiness before a cell press.
- **Sidebar persistence:** move the pointer off the toggle before remounting a closed shell. A
  toggle under a still pointer may peek.
