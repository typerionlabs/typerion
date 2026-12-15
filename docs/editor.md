# Editor behavior

Contributor reference for the behavior of the current implementation. For notebook-writing instructions, start with the [author guide](../packages/library/src/guide/start.md).

`NotebookReader` accepts `headingLevel` for a notebook embedded under a host's section heading.
The default stays `h1`. Embedded titles use the smaller shared heading style, on the server and live.

Recorded values and their lightweight inspector join reader hydration before it commits. Only the
interactive value tree loads later, inside its resting layout. Server values and cell nodes stay in
place without suspending the page or replacing values with a local loading fallback.

Visible read-view source uses `CellLanguageLabel`, shared with Edit, for its abbreviation and tooltip.
The reader's badge is decorative because the code group's accessible name already gives its language.
The current reader renders the label in its server HTML, including when results come from an older
record. Hidden source has no label. Following a definition shows both its source and its label.
The label hangs above the card, outside the code's clip. Its top and side borders use the card's
frame tokens and meet its top edge with square joins. Cells with visible source reserve extra space
above the card in CSS, shared by server paint, reader islands and live pages, including older records.
Fragment scrolling leaves room for the badge below the page bar. Heading restoration applies only to
nonempty fragments. Ordinary visits leave focus and scrolling alone.

Hosts may supply `EditorHost.paths.resolveHome` to choose the sidebar logo's destination at ordinary
activation, including Enter. Its rendered `href` stays `paths.home`, as do native new-tab visits.
Direct home navigation and other home links never call the resolver.

Draft headers place Run all and Dependencies before History, the mode switch, the host's primary
action and theme. Preview removes the two authoring actions. `PageModes.hiddenActionCount` keeps
the same collapse threshold across that change, so persistent controls and the phone overflow trigger
stay in place. Keyboard order follows the visible order.
Tools, mode and the primary action use `pageBar.groupGap` between groups, twice `pageBar.gap` within
groups. Pending and loaded headers share that geometry and the existing narrow overflow menu.
The pending header's overflow stays disabled until its tools are ready, so a press cannot open a menu
that disappears when the real header replaces it.

Notebook references in Dependencies share the package rows' name, action and cell-link alignment.
Open names its full destination for assistive technology. Long paths truncate with their full name
in the tooltip. A differing notebook title, missing or unused-pin status and import failures stay
below the usage line in secondary text. Constants do not repeat their path or origin.

## Language capabilities

`EDITING_LANGUAGES` is complete over cell languages and the embedded BibTeX, HTML and CSS editors.
Each row declares grammar, completion, symbol actions, starter, prompt, accessible editor label,
wrapping, line numbers and Run-and-advance support. Documentation and highlighting use the same rows.
An unavailable grammar or feature is explicitly `undefined`.

`READING_LANGUAGES` owns reader engine deferral, stopping and preloading. It is complete over notebook
cell languages. Wire identities reuse those policies through `READING_RUNTIME_LANGUAGES`.
Reader badges and source headings use format's `LANGUAGE_NAMES`. File fences, lock metadata and
wire-to-file aliases live under `@typerionlabs/format/file-languages`. Readers never import that module,
editor grammar loaders or authoring actions.
Recorded Lua cells defer their engine until reader intent and expose Stop for long-running work.
Lua has no speculative preloader.

The runtime imports data-file pin validation through `@typerionlabs/format/data-pins`.
Notebook, front-matter and package-lock authoring schemas stay outside the reader's load graph.
Bundle-boundary guards enforce that separation.

Grammar identifiers keep CodeMirror behind the editor's existing on-demand import. Source grammar
loaders stay lazy, and Python and Markdown use original patterns to retain their closing-delimiter
backreferences. Their precompiled patterns cannot preserve those matches.

First-cell examples use identifiers in the table. Their source stays behind the live editor's
on-demand boundary.

## Keyboard shortcuts

The sidebar corner menu opens Keyboard shortcuts beside Settings, not in each notebook's menu.
The local app keeps its gear trigger. Hosts reuse `CornerMenuItems` inside their own corner menu.
Its keyboard glyph and `?` hint identify the app-wide reference. Press `?` outside an input or editable
region to open the same dialog. Escape closes it and restores focus to the corner trigger.
An open menu keeps a hover-peeked sidebar visible behind its trigger. Choosing a dialog closes the
peek without docking the sidebar or moving the notebook.

`packages/editor/src/shortcuts.ts` supplies the descriptions used by app hotkeys, custom editor
keymaps and the dialog. Standard Undo, Redo and Comment a line keys come from the installed
CodeMirror keymap in `editorKeymap.ts`. The drift test compares the live app registrations and
editor keymap against the descriptions in both directions. Contextual dismissal and unnamed
documentation and parameter gestures stay out of the list. Find and Select next match are not
installed editor commands, so the list does not advertise them.

Icon controls serialize only the request platform's accepted binding for `aria-keyshortcuts`, keeping
that platform through hydration. Shortcut display formatting stays behind tooltip, menu and dialog
boundaries. Static prose and run hints reserve one modifier box for both ⌘ and Ctrl, selected before
paint without changing their markup or width.

Dialogs and sheets use React Aria's initial container focus unless a child explicitly requests
autofocus. Confirmations keep initial focus on their safe cancel action. Keyboard focus rings remain
visible, and icon buttons show their names on deliberate keyboard focus or hover.
Tab traversal settles an entering phone sheet at its edge before its focused control acts.
Native focus scrolling cannot strand the sheet offscreen or leave its corner menu waiting for entry.

Cell editors describe Tab indentation and Escape, then Tab through a shared, visually hidden
`aria-describedby` instruction. It is stable while typing, not a live announcement. The Keyboard
shortcuts dialog lists Leave a cell editor from `EDITOR_SEQUENCES` in the same shared descriptions
module. Keyboard focus also shows the short exit instruction near the code, using `ui`'s `KeyboardHint`
and shared tooltip positioning. It adds no footer, reserved space, extra tab stop or layout shift.
Mouse focus leaves it hidden. The separate run hint in empty outputs and the optional first-cell example
action keep their own surfaces.

## Opening and diagnostics

Validate editor changes as described in [development and testing](development.md#validation-scope).
The [development reference](development.md) lists the full suites reserved for CI.

`OpenNotebookRow.action` adds an alternate action beside New notebook and Open…, replacing the static
drop hint. On phones the file actions share two columns and the alternate action spans both.
During a file drag, the hint appears over the page without moving its content. Its live region stays
mounted and empty between drags. File-only rows, including the local home, retain the static hint and
their existing phone layout.

New notebook opens one empty cell in the language last added or switched to in this browser.
TypeScript is the default on the first visit. Focus is ready for typing.
Its first empty TypeScript, Python or R cell offers a small slider example as ghost text.
Tab or Use this example accepts it and selects the starting value. Typing discards the offer
permanently, with no example text to delete or save. A fresh notebook checks its code but waits
for Run before executing it. SQL, text and data cells offer no example.
Other empty code cells keep the quiet typing prompt. Both prompts are editor chrome, never
saved notebook content.

New notebook accepts one creation at a time. A double-click counts once, even if navigation finishes
between its clicks. The outgoing editor stays inert until the new draft mounts. A refusal restores it.

Creation hands its admitted text and version directly to the first editor, keyed by the store's
saved reader so creation-only wrappers keep that handoff. It never reopens the known notebook
behind a skeleton. Existing notebooks still use their cached heading and cells,
or placeholders while their content is unknown. Known pending titles and descriptions use the
editable fields' line boxes, padding and borders. An uncached title cannot reserve unknown wrapping.
Known-empty headings paint the editable fields' placeholders in their muted color from the first
frame. A title-only list entry does not establish whether the description is empty.
The live code editor resolves its initial line metrics before first paint, so line numbers do not
drop into the content padding a frame later.

Empty source stand-ins keep the live editor's first line box. Their layout wrapper shares the live
editor's grid row, so mounting CodeMirror removes no extra track. Text previews keep one prose line,
with paragraph spacing only between blocks, so focusing or typing the first line adds no blank strip.

When output is taller, the source surface, CodeMirror content and gutter stretch to the cell's bottom.
View cells' TypeScript, HTML and CSS tabs share this layout. The taller side still sets the cell height.
This uses CSS, not per-cell layout observers.
Clicks and taps below the last line place the cursor at the document's end, including in the gutter.

New text and data notebooks prepare their first content before navigation. Grid naming comes from
`format/data`, and draft fields share a checker-free holds context. Warming that content never loads
the checker into an article page, even through a later dynamic import.

New notebook and Open keep their labels, colors and geometry from first paint through hydration.
Shared buttons remember an early press and act on it once when ready, including menus and client-only
forms. Native links navigate immediately, and Open uses the browser's file picker before hydration.
Page navigation uses the router's 400 ms pending delay and 400 ms minimum display time. Fast loads
show nothing. Slow loads show Loading… while retaining app navigation and theme controls.
Pending pages reuse an enclosing app shell. Completing navigation never retires that shell's
sidebar connection or mounts a second sidebar beside it.

A returning editor reveals its heading and cached cells together, after restoring this tab's snapshot.
Without JavaScript, the server-rendered controls and placeholders remain visible.
Cached grids retain their column tracks, virtual row positions and search placeholders. The snapshot
reader permits only text/search input types and their plain-text `placeholder`, forces those inputs
read-only and inert, and drops values, handlers, IDs and resource addresses. Pending cells remain inert,
so attempted typing cannot change a field before the live grid replaces it. Other input types keep
only their visual boxes. Drafts with data cells prepare the grid module before replacing that snapshot,
so reloads never swap it for CSV.

The header paints its save state and edited time together, never a partial line. An unchecked opening
leaves the slot empty. A known edited time keeps the line's room unseen, from before hydration, so the
title beside it never resizes when the line paints. Once opening and recovery have confirmed the state,
the whole line may paint while article preparation is still pending. The admitted sidebar list supplies
the time without another request or storage read. Narrow bars fold the whole settled line away.
Metadata dots use ui's `InlineSeparator`, with equal preserved spacing on both sides.

`LibraryIndex` owns the gap between its sections, so headings on every catalog tab keep `page.gap`
above and `libraryIndex.gap` below, including on phones.

In Edit, live and cached check-status rows reserve a small action's height, including its touch target
on coarse pointers. Their text shares the title and cell column's left edge. **Check again** and
**Try again** fit that reservation. Longer messages wrap beside the action and expand the row, moving
later cells down without overlapping them. The resting row keeps its existing height.
Preview omits the check row and its live region, uses the published reader's heading-to-cell spacing,
and reserves no check-row space. Returning to Edit shows the current check state without checking
again. Preview preparation is announced without adding a visible row.
The slot carries runtime errors and rejected requests, runtime loading and startup failure, checker
loading and progress, checker crashes and unanswered checks, notebook-level compiler problems, error
and notice counts with check timing, and Run all refusals (type errors, invalid data, import order,
missing runtime, and invalid local or imported CRAN locks). Error details and names can be arbitrary
text, so even an unbroken URL wraps within the column.
A restored data-grid layout is watched through runtime idle, not just checker completion.

An empty code output keeps room for its wrapped run hint and one exported value, including the value
row's touch target. The first scalar export replaces that space without moving later cells or their
fragment targets. This reservation stays out of view cells, which own their output dimensions.
The run hint disappears when a view commits or any output arrives, including a caption, legend,
readout, console entry, figure or control. A late frame-size report cannot leave it over a drawing.
A figure's pending action or saved cover paints alone until its live frame acknowledges its final
size. Activating a prepared presentation requests that acknowledgement again. The figure carries its
accessible name without a visible cell-name fallback sharing the drawing's track.

Vim bindings load without a loading line or announcement. Editors expose `aria-busy` while waiting
and reject typing until the requested bindings arrive, so normal-mode commands cannot become source.
A failed load still shows an alert that suggests reloading the page or turning off Vim key bindings in Settings.

Python syntax diagnostics on the line being typed wait for the existing 250 ms typing pause.
Moving the caret to another line or leaving the editor reveals them immediately. Type errors and
syntax diagnostics elsewhere remain visible. This changes presentation only, not check or run results.

The editor’s diagnostics use prose for explanations and code type for backticked instructions in both
the persistent problem list and underline tooltips. Quick fixes keep their full action labels.
After a source edit, quick fixes disappear from both surfaces until a fresh check provides current edits.
Source-location buttons include their visible line and column in their accessible name.
Missing HTML views use the same remedy during checking and running.

`runProblems.ts` in the compiler owns which problems stop a run and which stop a publish, so the
editor's run gate, its publish pre-check and a host's publish build read one rule. A type finding
never stops a run, in any language. A syntax error, an import the runtime can't wire and a notebook
problem do. Every error stops a publish except a Python or Lua type finding. A TypeScript type error
still does, since it often means a result that's wrong without failing.

Placed cell diagnostics retain `isRunStopping` and `isShownAsError` before dropping compiler-only
display codes. `checkIsShownAsError` marks what stops a run and TypeScript type errors, which run but
stop a publish. Only those use error status styling, so a TypeScript cell that ran with a type error
keeps its error count in the header above its output. Only run-stopping findings mark an output as
needing errors fixed. Advisory findings remain visible to authors with a muted notice count.

Observable-style two-argument calls to the built-in `slider` remain type errors. The diagnostic shows
`slider({min: 0, max: 100, value: 50})`. Its quick fix converts a two-item range and an options object
only when the starting `value` is explicit and the rewrite preserves the authored options. It does not
guess a starting value or change the accepted API.

## Local notebooks

Choose or drop a `.typerion.md` file on the local app’s home page to open a fresh draft in this
browser. Opening keeps the notebook’s metadata and lock, without replacing an existing draft.
Malformed files report their name and line. Fix the file and choose it again to retry.
Pending New and Open actions can change the page only while the route that started them remains current.

Drafts live in IndexedDB. A full or refusing browser reports failed opens and saves without replacing
the saved copy. Failed saves leave edits on the page. Recovery journals remain until those edits save.
Refused `localStorage` access does not fail an IndexedDB save.
Native departure callbacks bind directly to their effect's stable saver. They can journal the latest edit
even when another React root is rendering.

The local sidebar names its populated notebook section Browser, with Nucleo core's `window` outline
glyph. Empty storage shows no section heading, while failed reads keep their error available.
Cached browser rows and their heading paint together before hydration through the existing
notebook-group snapshot.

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

The host's draft panel stays selected when another notebook opens. Its contents belong to the new
draft. Explicitly closing it clears that selection. Dependencies remain notebook-specific, and
History keeps its existing notebook-bound selection.

Local app errors render inside the existing route shell, keeping one sidebar and its actions usable.
Only an error boundary replacing the shell renders a new shell around the error page.

`DeferredShell` accepts `prepareHost` for pending host-owned dialogs, including requests after mounting.
It mounts the deferred host without opening the sidebar, changing geometry or waiting for idle time.

`DeferredShell` also accepts request-rendered `sidebar` contents. It retains those contents until the
live sidebar supplies its chrome. `AppShell` can render a `sidebarMount` inline when its target is
absent, so a host server uses the same sidebar rather than a second markup implementation.

The docked column remembers a width from 232 to 420 px, starting at 288 px. Its head script restores
that width before first paint. `typerion:sidebar` accepts the old `open` and `closed` values at the
default width and extends them as `open:232` or `closed:420`. Resizing uses the design system's
`ResizeHandle`: arrow keys move 16 px, and Home and End select the limits. A pointer drag holds at
232 px, then collapses below one third of that width. Docking and collapsing are instantaneous,
including when docking interrupts a peek's fade.

The before-paint parser lives in `sidebarBootstrap.ts`, separate from the app-only persistence and
resize helpers. Reader bundle guards keep those helpers, the handle and peek interactions deferred.
The handle loads from `@typerionlabs/ui/resize-handle` when a hover-capable column is shown.
Its code stays outside the local article's first-load preloads.

On a hover-capable desktop, hovering Show sidebar peeks the same sidebar over the page at its
remembered width, from the window's top to its bottom. Its existing brand row covers the header's
left side. The sidebar toggle occupies the header toggle's exact box; clicking it docks the column
without moving the panel. Its tooltip stays disabled while peeked, keeping the notebook rows clear.
The closed header toggle still shows its shortcut on keyboard focus.
Leaving both the toggle and panel starts a 180 ms close delay. Returning cancels it. The peek fades
for 140 ms without translating, so its button is aligned even during entry. Reduced motion removes
the fade. It exposes one navigation landmark but keeps its controls outside tab order and never takes focus. The fully closed panel is
`aria-hidden`; docking restores its controls' original tab order. Escape, page focus and navigation
close a peek. Phones retain the existing sheet and never offer resizing or peeking.

Persistence tests move the pointer away from the toggle before remounting a closed shell. A fresh
toggle under a stationary pointer may peek without changing the saved docked-column preference.

`SidebarToggle` is the page trigger. `SidebarColumnToggle` contains the column's native hide
control and early phone-drawer close. `SidebarDrawerCloseButton` contains the enclosing sheet's
close button. `SidebarContents` receives its control as content, not a placement selector.

Pressing a sidebar toggle moves focus to its visible counterpart. Mod+B keeps focus in the page.
The quiet sidebar toggle stays at the far left of the top row, centered over the New notebook and
Open notebook icons. Its box stays fixed when the column or phone drawer opens and closes.
The mark and uppercase wordmark sit to its right while the sidebar is docked or peeked. Closed, the
notebook title follows the toggle instead. The real toggle and brand keep their final places from first paint.
Hover and keyboard focus belong to each control: the logo link underlines its wordmark on hover
and keeps its link focus ring. Neither state brightens the neighbouring sidebar toggle.
The toggle keeps its own button feedback and a separate 44 px touch target.
Standalone page bars use the same `SidebarBrand` link, including its underline, focus ring and touch
target. Their caller supplies the destination, so a host's own site can keep its logo link.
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
Settings sections scroll inside their existing panel on desktop and phone, leaving the dialog header
fixed. Host content grows naturally inside that panel rather than adding nested list scrollers.
Closing Settings removes its section fragment as the close starts. Hosts honor `navigate`'s
`scroll: 'preserve'` for that replacement, so a sheet finishes sliding out without resetting the
reader's position. A host remounted during the exit cannot reopen the dismissed section.
Notebook lists load most recently edited first. New notebooks join at the top without replacing the
rows already shown. Saving the open notebook may move it to the top immediately. Other rows keep their
relative order until the list is next loaded.
On hover-capable fine pointers, a notebook's status dot and More button share one end slot. Hover or
keyboard focus swaps them without moving the row. Without hover, the passive dot leads the title and
More stays visible at the trailing edge. A compact leading status column keeps titles aligned even
for notebooks without a status. The notebook link and menu button are separate sibling targets.
The row's pressed feedback follows its link's React Aria `data-pressed` state. Pressing the sibling
More button leaves the row's background unchanged.
Long notebook titles truncate inside their links. Touch rows reserve room for the More button's
44 px hit area, so the notebook list has no horizontal scroll.

Each notebook's More menu offers Delete…, which asks first. Keep it leaves the notebook untouched.
Confirming closes the dialog and removes the row immediately. A failed deletion restores the row in its
original position, even when a refresh omitted it while deletion was pending, and explains that the
notebook was not deleted.
Deleting the notebook currently open returns home and focuses the page's New notebook action.
The sidebar and title menu share that return, without replacing a later navigation or focus choice.
Deleting another notebook leaves the current page alone.
An accepted deletion retires its active saves. Local journals also respect deleted notebooks in other
tabs. Refusing a deletion preserves the current edits.
If the browser cannot reserve local retirement metadata, deletion refuses before removing the saved copy.

Choose Download in the editor to export the current notebook as `.typerion.md`, including unsaved
source, metadata and the lock. Download works offline and does not wait for checks or runs.
A save conflict still offers Download mine, keeping your local edits.

While a notebook control is in use, output hosts keep their tallest height and the page keeps the
control in place. The reader's own scroll still moves it. Outputs settle back after release without
stretching the sandboxed frame.

Clock buttons reserve their full 44 px touch targets without overlapping adjacent controls.

A reload returns to the first visible cell and its offset in that tab. A cell fragment takes priority.
It saves the last visible layout, before a departing document can change its media features.
When session storage is unavailable, navigation keeps the browser's normal behavior.

Code editors load after hydration for notebooks of up to 40 cells. Longer notebooks keep off-screen
source as focusable stand-ins until its row nears the viewport or receives focus, a pointer press,
typing, a paste, Vim navigation or a source reveal. Early input reaches the loaded editor. Once
mounted, an editor keeps its document and undo history when scrolled away.

Drafts prepare Markdown before the notebook first appears, so raw source never changes its opening
height as it becomes prose. Editable headings use intrinsic text sizing to keep the same fractional
geometry as Preview when the description is populated. Empty outputs reserve the run hint's wrapped
height through idle, running and finished states, so replacing it with “No exports.” never pulls the
following cell upward.
Empty export states stay in the named Exports group, separate from console output.

`TextProse` owns editing's last-good formulas and diagrams. `ArticleProse` shows current reader
failures instead of outdated drawings. A shared rendering hook keeps their prose surface, trusted
template filling, styles and anchor navigation together without an extra wrapper. `TextNotes` fixes
that surface's reader policy to note-only markup, requires a prepared template, and exposes no
template-publication callback.
Preview's `ArticleProse` still publishes newly prepared metadata so citations and notes follow edits.

Diagram notices use muted status text, including incomplete syntax while editing. A Mermaid drawing
that exceeds its five-second deadline keeps its renderer and temporary layout DOM alive until it
settles. A late result replaces the notice and the cached timeout without a reload. The drawing queue
keeps Mermaid's global configuration exclusive until that result settles. An edited or removed
diagram never receives the old result. Failed module loads still explain that reloading can help.

Returning views and figures reuse their remembered height while the sandbox loads at the same column
width. A view's height belongs to Edit or Preview, independently of whether its run hint is visible.
Live figures without a saved picture draw even below the viewport. Eligible native recordings
paint their drawing immediately in its intrinsic envelope. Ineligible native charts and waiting views
share a centered, muted spinner from their first pending frame. A saved picture keeps that spinner
until its image has loaded, unless its live drawing finishes first. The existing status is named
“Loading the view…” for assistive technology, with no visible text or additional live region.
Their reservation is the recorded height at the frame's width, and it remains in place when the
result arrives.

Matplotlib, base R and ggplot figures, and self-contained image outputs reserve their fixed device
dimensions before hydration. The recorder chooses the smaller verified SVG or sharp 2× PNG, packaged
for every appearance. Image markup is capped at 256 KiB per figure, with 2 MiB per page for unique
optional image assets. A figure above either cap reserves the same envelope while its live renderer
loads. The cap bounds the optional picture, not the original figure data needed by that renderer.
Saved pictures require recorded inputs and no named nondeterminism in the figure's cell or the cells
it imports. Network data, clock or random reads, dynamic code and external notebook imports keep the
pending state until a fresh run draws.
R and Python calls into their pinned packages count as known, so an ordinary analysis keeps its pictures.
Lua calls into the pure parts of its standard library, and into functions the figure's own cells define,
count as known. Hash order (`pairs`, `next`), `tostring`, `string.format`, `table.sort` and the collector
do not, since each can differ between runs. TypeScript draws on a canvas it makes, from pixels it makes. Moving a control hides affected saved pictures immediately.
Markdown images retain their original source with decoded width, height and a fixed aspect ratio, so
loading the image cannot change its reserved box. An image the recorder can't load, such as one on
a host its network refuses, is left out of the record and loads unsized in the reader's browser. The
rest of the page still records.

A fixed-width recording keeps its certified intrinsic aspect ratio below its natural width.
A frame-identity change alone leaves its saved image visible at that recorded size while a refresh
is queued. The live chart uses the same scaled box until its own size is known.
Reduced motion keeps the same immediate pending indicator and a still spinner.
An unknown figure keeps the same action row as it moves between live and deferred state.
Legacy recorded figures still show a saved picture and its description, or a named stand-in with
**Show figure** when no picture is available. Their drawing bytes and frames wait until the box nears
the viewport, its cell has focus, or the reader chooses **Show figure**, then stay mounted when scrolled
away. A completed drawing supplies its description and announces it once, including when requested
without scrolling.
Only a drawn figure updates its remembered height, never a pending loading report.
New output without a previous drawing can still change a cell's height without moving the content above it.

A figure has 30 seconds to draw after its chart library loads. A library whose bytes stop arriving
keeps its own 30-second stall deadline, then gets one fresh frame before offering **Retry**.
A retained native frame that finishes after its drawing deadline clears the timeout notice and shows
the completed figure without requiring a retry.

`createBrowserStore` from `@typerionlabs/editor/app` also exposes `importAt(id, text)`, an insert-only
import that keeps the exact source and supplied id. IDs are 16 characters drawn from lowercase letters
and digits 2–7. Existing or retired identities, including a deletion awaiting completion, are refused.

## Editing and runs

Add, rename, reorder and delete cells from their controls. Renaming a cell rewrites its readers'
imports. Cell-name changes and cross-cell symbol renames each form one undo and redo step, including
reader source whose editor has not opened. Undo newer edits in another participating cell first.

TypeScript and Python source have hover, completion, signature help, definition and reference
navigation, and symbol rename. Shared names support definition, references and rename from either side
of TypeScript/Python imports, SQL table or parameter references, and Markdown's qualified live
`${cell.owner.value}` expressions. A rename refuses a clashing binding before changing any source,
naming the cell and the new name. Plain prose and literal code stay outside the language service.

Pointer hovers and the cursor hover (`⌘/Ctrl+K`, then `⌘/Ctrl+I`, or a touch word selection)
share their symbol actions below the documentation: Go to definition (`F12`), Find references
(`Shift+F12`) and Rename… (`F2`). R offers definition only, even before it has run. Documentation with no source definition
has no symbol actions. Shortcut hints use the same platform-aware display as UI tooltips.
Pointer documentation runs only on devices that can hover. A touch device's compatibility mouse events
cannot replace or cancel the hover opened by selecting a word.
CodeMirror owns hover placement, pointer travel into the tooltip and dismissal. Documentation
stays selectable, modifier-click still follows definitions, and the browser keeps its context menu.
Hover action checks and definition navigation use separate checker request lanes. Moving the pointer
cannot cancel a pending `F12`, modifier-click or Go to definition action. Newer requests still replace
older requests within each lane.
Bare `Unknown`, `Any`, `any` and empty documentation stay hidden, without removing available
symbol actions. A signature or authored documentation containing those types still appears.
Action labels and right-aligned shortcut hints share columns with the menu trailing-gap token.
An actions-only cursor hover announces “Symbol actions” instead of the checker's placeholder.
`DefinitionHoverActions` owns the definition-only set. `SymbolHoverActions` owns definition,
references and rename. Both contain shared `HoverAction` rows, each with a `Button` and
`ShortcutHint`. The language adapter selects the component and omits actions for documentation alone.

Run or ⌘+Enter on macOS and Ctrl+Enter elsewhere runs this cell. The editor hints name only this
computer's modifier. Shift+Enter runs code and moves to the next cell.
The next text cell opens for editing. At the end, Shift+Enter adds an empty code cell of the same
language and focuses it. The empty cell runs with its predecessor, so leaving it untouched does not
block publishing and adds nothing to the reader's page.
A cell's result is current when it completed against its present source and inputs in the current
runtime, regardless of which other cells ran with it. Adding, editing or moving plain text changes
neither those execution inputs nor the result's currency once checking confirms the same program.
Host readiness includes every executable cell, including cells omitted from the latest Run cell request.
Retained results with changed source or inputs still count as unrun.
A cell press during the pending opening check replaces that request's targets. Unrelated cells
can remain unrun. Browser tests of retained opening results wait for readiness before a cell press.
Shift+Enter in a text cell inserts a newline. On a phone, these shortcuts need a hardware keyboard.
⌘/Ctrl+Shift+Enter runs all cells. Completion lists and dialogs keep their own keys.

Edit and Preview use a single-select toggle group. Tab enters and leaves without changing the mode.
Arrow keys move focus. Space or Enter selects the focused mode. Icon-only choices show their name
and shortcut on hover and keyboard focus, never touch. A focused choice keeps focus while it is
temporarily unavailable, but cannot change the selection.

Mode switches remount views from the complete runtime manifest, including views retained while
another cell runs. Execution admission still uses only the cells selected by that run.
The previous presentation stays visible at its settled dimensions while the destination draws at its
own width. Only the destination owns live frame addresses and accepts size reports. The handoff waits
for drawings that can move the viewport. Distant and reader-hidden outputs keep their lazy admission.
The preparing presentation is transparent and inert rather than visibility-hidden, so its canvas
animation callbacks can finish before it becomes interactive.
A frame receives its address only after its sandbox document loads, so origin checks never target
its initial `about:blank` document.
Size reports name their allocated viewport width, including any scrollbar gutter. A frame ignores a
report from an obsolete width, so even its first accepted measurement fits the destination's reserved box.

`DataTable` adapts runtime selection descriptors once. Its private `SingleRowSelection` contains the
current-page radio group. `MultipleRowSelection` contains checkbox rows, range picks and filter-wide
selection. Both supply header, row and footer pieces to the same table frame, preserving its layout.
Queries wait while the table's cell runs, and a reply retired by that run cannot become an unanswered
query error. A terminal unanswered query still shows its recovery action. Footer text wraps within
the table's width and never contributes to its intrinsic width.

Code and Markdown editors use Tab to indent. Press Escape, then Tab, to move on, even when Escape
also dismisses a completion or language popup.
Each editor has an accessible description and a quiet keyboard-focus hint. Its hint reserves its
space so entering or leaving the editor does not move the cells below it.

Read-only source and loading editor stand-ins keep the reader's scroll position when Tab enters
an already visible block. Offscreen blocks reveal their nearest edge. Read-only source draws its
focus ring inside the code edge, where cards cannot clip it. Arrow keys still scroll.

Read-mode source, History previews and literal code in prose share `readCodeHighlight.ts`.
Highlighting keeps grammar state across lines and yields between tasks without changing source geometry.
Python and Markdown use their original grammars because their closing quotes and fences depend on
the opening delimiter. The precompiled versions lose that match. Other languages keep precompiled
patterns, including TypeScript's larger grammar. Grammar loading stays behind the code boundary.

Mod+Shift+Enter runs every cell from notebook controls,
including a host's primary action, before a focused button can treat Enter as a press. Ordinary text fields keep
their own keys.

Source edits check once typing pauses, even while cells are still running. Recorded R types and SQL
columns update immediately, with batched redraws that leave the pending source check on schedule.

Cell headers keep their height and control positions while renaming or when the run status changes
width. Names and status share a baseline, with badge capitals centered beside them.

Only successful timings use the header's quiet period. A wait or failure clears with the replacement
result, while fast successful reruns still settle their timing after a control burst.

In Edit, Run, Run all and the run shortcuts show Running immediately, including while checking the edited
code. Output keeps its label and adds “· Updating…” until its replacement arrives. Input-driven
reruns use the same flag when execution starts. Output stays mounted, without an outline or
dimming. After the existing 250 ms typing pause, the caption says “Code changed” or names the changed
input, such as “days changed”. Several inputs use “days and 2 more changed”, counted once in notebook
order, including changes through other inputs. A deleted input says “days removed”.
A recorded page keeps each recorded result until its replacement arrives, except a saved figure whose
inputs changed. Moving a control or picking rows marks dependent results without visible words while their automatic replacement waits for the
engine, the reader to reach the cell, or execution. Their existing changed-input descriptions remain
accessible, and the delayed sweep covers that entire pending interval. Unreachable runtimes and held
cells keep their explanation and retry action. Code changes and removed inputs keep their words.
Starting a clock marks recorded results for replacement without a changed-input announcement. While
the live view starts, its accessible description says “The previous output stays visible while this
cell runs.” Clock movement remains tracked after pause. A slider or other edited input still keeps
its changed-input description and announcement, including when a clock has also played.
A cell whose inputs return to their recorded values has no flag. The tracker loads with the first
move, so an untouched page loads none of it. Moving a control reaches its own cell, even offscreen.
Published readers admit prose once all of its code inputs have been reached, even when the prose is
below the fold. A slider's live chart and its dependent sentence therefore share live values without
starting unrelated offscreen code. Prose with an unreached code input still waits for that input.
Preview and published headings omit the empty description's editable line box when the notebook has no summary.
Failed, stopped, skipped and held replacements say “Previous result”. Their reason stays in the header
and the output message. In Edit, a first run says “Not ready”, and an idle cell says “Not run”. Empty
and failed first results keep plain “Output”, because the area below already explains them.
In Preview and published pages, a cell with no output has no label, flag or description and no output
height. This includes never-run cells, first runs with nothing to show yet, and completed empty results.
Fresh reader results keep the accessible name “Output of cell …” without a visible caption or reserved
space. This applies to values, tables, charts and controls, including code shown above the output.
A reader's card shows a run without words. Once a run outlasts `SWEEP_DELAY_MS` (300 ms), past a
slider's ordinary rerun, a thin accent highlight sweeps the line above the output (`sweepLine`), taking
no room. Under reduced motion that line takes the accent's tint instead. The output's accessible
description still says the previous output stays while the cell runs. A state that needs words,
such as “days changed”, “Code changed”, “Previous result” or “Not run”, sits on that same line at the
card's content edge, its background parting the line, so it moves nothing and never covers code.
Editor headings and reader captions that explain a retained result keep their visible labels.
The word “Output” never shrinks or moves. Only the flag truncates, with the full reason in the output’s
accessible description. Fresh text has no label. A stale text caption sits inside the existing top
padding, without adding a row or moving prose. Source changes use the existing page announcer once per
changed reason.

`ResultOutput` owns the editor heading. `OutputOverlay` owns the reader and text-preview overlay,
including `hasOutput` to keep empty reader results unlabeled. Both contain the shared output frame,
which preserves the region's identity, retained-result description and changed-input announcement.

Automatic first runs keep the short loading delay, so a quick notebook opening does not flash a wider
status through the header. Fast input-driven reruns keep the last completion timing until 500 ms
after the burst stops. A rerun of a previously slow cell shows progress immediately. A previously
fast cell shows progress if its rerun reaches 300 ms. Once progress is visible, completion replaces
it with the new result, without a settling delay.
In Edit, empty results reserve the run hint's wrapped height, so hydration and a quick first run do not
move the following cell.
Published results stay labeled after a failed first live replacement, until a successful run replaces them.
`Editor/CellView` in Storybook shows each output state with the real cell component.

Run results use `ui`'s shared polite announcer without moving focus or adding visible text.
An explicit cell run names its result or error once, even when dependencies and readers also run.
It reads a readout, the first console line or an exported value, shortened to 120 characters.
Run all summarizes the batch. Completion speech waits for a 600 ms quiet period so rapid presses
do not queue stale results. It rechecks the displayed result before speaking. A newer input or run
drops pending speech and clears the superseded result from the shared polite region, including its
first deferred message. Urgent React Aria announcements stay intact.
The visible Running state still appears immediately.
A focused Run again button stays mounted while pending and through recovery, so its completion
does not send focus back to the page.
Opening and automatic reruns stay silent, including failures: an input change must not narrate
every affected cell. A changed input instead gets its readout after the words hold still for 1500 ms.
All readouts from that change share one short message. Later background updates stay quiet.
The input remains eligible while focused, or for five seconds after the change. Each change speaks once,
and clocks ticking once a second never settle.
A control can start a recorded notebook's first runtime. Admitting that initial silent run preserves
the interaction's pending readout. A replacement run still cancels it.
`ViewReadout` remains navigable with `aria-live="off"` and owns no separate live region.
Inspect the shared `[role="log"][aria-live="polite"]` outside the notebook, not the cell's status or
output region. React Aria removes each message after seven seconds. Observe additions before the
action and wait for the outcome, rather than sampling only the final tree. The empty log mounts
before its first message. `executionAnnouncements.spec.ts` checks fresh-notebook outcomes and committed
control edits in Chromium, Firefox and WebKit, with native live properties checked in Chromium.

Editor stories use `Editor/<ComponentName>` entries and production component metadata. Live
diagnostics, saved failures and output hints stay under `CellView`, with one named story per case.
Live cases check their full dependency notebook but render only the selected cell.
Data correction hints live under `DataGrid`, symbol documentation under `CellEditor`, and inspection
recovery under `ValueInspector`.
The clock transport, numeric column filter and draft replacement notice use the real `CellControls`,
`ColumnPanel` and `DraftConflict` components rather than arrangements of UI primitives.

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

Lua offers last-run columns at `rows[index].field` and `rows[index]["…"]`, including sibling tables
selected through `require` and local module aliases. `RuntimeHost.readExportColumns` queries retained
exports from any language on demand and caches names per finished run. Declared schemas preserve
empty-table columns; raw rows contribute their own keys within the existing table limits.
The query neither executes cells nor starts an interpreter, and it does not read row property values.

Check explains missing members of canonical Python cells with their owner's `__all__` contract.
General Python body diagnostics and guidance for non-Python owners remain unavailable.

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

The browser records cells while they execute. A run counts as never finished only when nothing runs
it any more: its tab closed or crashed without leaving the page. Each tab holds a Web Lock that the
browser releases when the tab dies, however it dies. On the next visit to the same notebook path, a
released lock holds that tab's unfinished cells and their readers out of automatic runs. A tab that
is still open keeps its runs, however busy or slow it is. Without Web Locks, a stamp renewed every
two seconds stands in, and a stamp six seconds old counts as released. The held cell says “Its last
run never finished, so it didn't run.” Press its Run to try it again, or Run all to release every
held cell. Records are consumed once. Leaving a page normally forgets its runs, however long they
ran. If browser storage is full or refused, notebooks still run, but the next visit cannot recover
that record.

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
readers, without restarting unrelated bodies. An idle Preview follows saved updates in place through
the same preparation path, running only renewed cells and their readers and holding its scroll until
the reader moves. It adds no loading line or new success message.

Idle means no pointer or keyboard gesture in Preview's cells, and no control or pick changed in this
notebook opening, no selected page text, no focus inside the cell list, and no preparing, queued or
running request, active playback or retained table pick. A reader gesture conservatively keeps this
opening under manual control, even if the reader returns a control to its default. A non-idle Preview
keeps the existing stale notice and Update preview button, including outputs of removed cells until
the reader updates. The gate observes the store's existing notices when they arrive, before a busy
run can postpone installation. It adds no polling or network subscription.

Presentation-only changes keep existing output. Changes only to saved package and resolved pins
recheck without running cells. A requested package-dependent run uses the updated pins.

A module or pinned chart-script load failure gets one automatic attempt in a fresh runtime.
A second failure keeps the error and offers **Try again**. A manual retry starts a new pair of attempts.
Fresh runtimes restore the latest controls and table picks.

A module graph that stops arriving for 30 seconds counts as a load failure. The watch ends when
the cell body begins, so a cell's own `await` can wait longer without replacing the runtime.

## Dependencies

Each language lists the packages cells use, with sub-dependencies collapsed beneath them. Nested
names and secondary lines take one tree-indent step while versions keep the main rows' right edge.
Cell names use the code face and link to their existing anchors. Following a cell closes the panel first.
On a phone, the jump waits until the sheet has left.

Package and notebook-reference rows keep the name and usage line together, with a larger gap between
rows. Fine pointers use 28 px and 24 px tracks; the existing coarse-pointer tracks stay 44 px.
Cell links use the shared standalone-link hit area on coarse pointers. Version controls and language
section spacing are unchanged. Names expose a native tooltip only while their text is truncated.

Version menus open with the pinned row and a fixed-height pending viewport. Registry lists load
only after a 200 ms hover dwell or a press, never on panel open or keyboard focus. TanStack Query
caches them. The pinned row stays first, followed by the remaining versions newest first.
Listing failures offer Retry inside the menu. Choices show immediately. The chosen row's version
button stays busy and unpressable, with its chevron replaced by the shared spinner, until its preview
and the notebook's subsequent check settle. The notebook's existing status line shows its checking
state for the same interval. Neither pending indicator changes its layout.

Each row has its own preview checker, so another row can check independently. Only a preview whose
notebook snapshot is still current can commit. If another choice or edit lands first, the stale preview
restores its previous version and shows its reason in the metadata line, as other failed previews do.

Add opens the existing package form in a non-modal popover without moving package rows. Escape
and outside press close it. A press on plain text returns focus to Add, including inside a phone sheet.
A press on another control leaves focus on that control. Menu and popover triggers share the
sheet-entry guard: opening a child overlay while a phone sheet enters would let the sheet make that
child inert.

The package form uses the form-action gap below its field, keeping the focused outline clear of Find
and Cancel on desktop and inside the phone sheet.

## History

History stays in the authoring panel and previews source without opening another notebook or running
its cells. Current draft is the first row, including when no older versions exist. Rows grow around
their two-line content and stay at least 44 px high. Only hover or focus adds a tint. Returning from
a preview restores focus to its row without marking a last-previewed version. A restore creates an
ordinary saved-version row.

Rows use the sidebar's typography, inset and radius. Today shows a relative time. Other day groups
show the time of day because their heading already gives the date. `createHistoryDates` uses the
reader's locale and calendar day, including across midnight and daylight-saving changes.
`capitalizeHistoryLabel` keeps headings and row labels in sentence case.
The first line holds that one time label and the optional status dot, with tabular numerals.
The second holds the optional host marker and actor columns. Both lines keep `control.gap` (6 px).
The `<time>` retains its machine-readable instant, exact-date tooltip and accessible name.
Row descriptions retain the exact timestamp and any host hint. Source previews use
`ReadCodeBlock`, with horizontal scrolling inside each block and truncated notebook titles and cell names.

The list and preview keep the same header, scroller and footer boxes. The list footer is empty and
has no divider. In a preview, the header's back arrow and “History” button returns to the opening row,
as does Escape. The top-right close control closes the panel. The preview footer contains only
“Restore this version”. Its permanent restore glyph swaps with a spinner and then a check mark after
the write commits, without shifting the words. The list returns when replacement finishes.
Opening a preview focuses its header back control. Its inset focus-visible ring stays clear of the
layered source and inside the phone sheet. Mouse and touch opens keep that ring hidden.
Announcements survive the editor replacement during restore. Internal store operations keep their
`revert` identifiers.

Stores may revoke mounted History through `versions.subscribeUnavailable`. A revocation cancels
pending source reads, removes cached source and replaces the rows or preview with the store's
refusal. The panel keeps its frame and offers no restore.
