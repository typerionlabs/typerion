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
  of the reader's load graph, and bundle-boundary guards enforce it.
- **Runs stay quiet and local.** A run executes only what changed and its readers, keeps earlier
  output visible until its replacement arrives, and announces only what a person asked for.

Validate editor changes as described in [development and testing](development.md#validation-scope).
The [development reference](development.md) lists the full suites reserved for CI.

## App shell and sidebar

### Layout and preference

The sidebar starts open in the app and closed on published pages. Once a person toggles the desktop
column, that one browser preference applies everywhere, including after a reload. Blocked storage
falls back to the page's default. Phones always start with their temporary drawer closed. Theme
stays in the top bar, and page actions fold into More actions when the bar narrows.

The docked column remembers a width from 232 to 420 px, starting at 288 px. The preference lives in
`typerion:sidebar` as `open:<width>` or `closed:<width>`. Bare `open` and `closed` values read as
the default width. A head script restores the state and width before first paint. Replaying the
reader's root bootstrap during hydration keeps an app page's chosen default.

Resizing uses the design system's `ResizeHandle`. Arrow keys move 16 px, and Home and End select the
limits. A pointer drag holds at 232 px, then collapses below one third of that width. Docking and
collapsing are instant, including when docking interrupts a peek's fade.

The before-paint parser lives in `sidebarBootstrap.ts`, apart from the app-only persistence and
resize helpers. Reader bundle guards keep those helpers, the handle and peek interactions deferred.
The handle loads from `@typerionlabs/ui/resize-handle` only when a hover-capable column shows, and
stays outside the local article's first-load preloads.

### Peeking

On a hover-capable desktop, hovering Show sidebar peeks the same sidebar over the page at its
remembered width, from the window's top to its bottom. Its brand row covers the header's left side,
and its toggle occupies the header toggle's exact box. Clicking that toggle docks the column without
moving the panel. Its tooltip stays off while peeked.

Leaving both the toggle and the panel starts a 180 ms close delay, and returning cancels it. The
peek fades for 140 ms without moving. Reduced motion removes the fade. A peek exposes one navigation
landmark but keeps its controls out of tab order and never takes focus. Escape, page focus and
navigation close it. The fully closed panel is `aria-hidden`, and docking restores its controls' tab
order. An open corner menu keeps a peek visible behind its trigger, and choosing a dialog from it
closes the peek without docking the sidebar or moving the notebook. Phones keep their sheet and
never offer resizing or peeking.

### Toggle and brand

The toggle components split by where they sit:

- `SidebarToggle` is the page trigger.
- `SidebarColumnToggle` holds the column's native hide control and the early phone-drawer close.
- `SidebarDrawerCloseButton` holds the enclosing sheet's close button.
- `SidebarContents` receives its control as content, not as a placement selector.

Pressing a sidebar toggle moves focus to its visible counterpart. Mod+B keeps focus in the page. The
closed header toggle shows its shortcut on keyboard focus.

The quiet toggle sits at the far left of the top row, centered over the New notebook and Open
notebook icons. Its box stays fixed while the column or phone drawer opens and closes, and it keeps
its own button feedback and 44 px touch target. The mark and uppercase wordmark sit to its right
while the sidebar is docked or peeked. When closed, the notebook title follows the toggle instead.
The toggle and brand hold their final places from first paint.

Hover and keyboard focus belong to each control. The logo link underlines its wordmark on hover and
keeps its link focus ring, and neither state brightens the sidebar toggle beside it. Standalone page
bars use the same `SidebarBrand` link, with its underline, focus ring and touch target. Their caller
supplies the destination, such as a host's own site.

`EditorHost.paths.resolveHome` lets a host choose the logo's destination at ordinary activation,
including Enter. The rendered `href` stays `paths.home`, as do native new-tab visits. Direct home
navigation and other home links never call the resolver.

The toggle, mark, wordmark capitals, notebook title, save status and right-side controls share one
vertical center on desktop and phone. The wordmark trims to its cap height where the browser
supports `text-box`, and reserves Michroma's final glyph advances. A late font swap does not resize
it. Headings keep `font-display: optional`. `packages/ui/fonts/README.md` covers first-paint font
geometry.

### Notebook list

Notebook and action rows share one text size, padding and inset, and section icons align with action
icons. Open notebook uses the same tray icon as file selection. The current notebook has a soft tint
that deepens on hover without changing size. Touch rows stay at least 44 px tall. Notebook links
open in a new tab.

Lists load most recently edited first. New notebooks join at the top without replacing the rows
shown. Saving the open notebook may move it to the top at once, and other rows keep their order
until the list next loads.

On hover-capable fine pointers, a notebook's status dot and More button share one end slot, and
hover or keyboard focus swaps them without moving the row. Without hover, the dot leads the title
and More stays visible at the trailing edge. A compact leading status column keeps titles aligned
for notebooks without a status. The notebook link and the More button are separate sibling targets.
The row's pressed feedback follows the link's React Aria `data-pressed` state. Pressing More does
not tint the row. Long titles truncate inside their links. Touch rows reserve room for More's 44 px
hit area, and the list has no horizontal scroll.

The local sidebar names its notebook section Browser, with Nucleo core's `window` outline glyph.
Empty storage shows no section heading, while a failed read keeps its error available. Cached rows
and their heading paint together before hydration through the notebook-group snapshot.

### Deleting a notebook

Each notebook's More menu offers Delete…, which asks first. Keep it leaves the notebook untouched.
Confirming closes the dialog and removes the row at once. A failed deletion restores the row in its
original position, even when a refresh omitted it meanwhile, and explains that the notebook was not
deleted.

Deleting the open notebook returns home and focuses the page's New notebook action. The sidebar and
the title menu share that return, and neither overrides a later navigation or focus choice. Deleting
another notebook leaves the current page alone.

An accepted deletion retires the notebook's active saves, and local journals respect deletions made
in other tabs. Refusing a deletion keeps the current edits. If the browser cannot reserve its
retirement record, deletion refuses before removing the saved copy.

### Corner menu, Settings and shortcuts

The sidebar corner menu opens Keyboard shortcuts beside Settings. The local app keeps its gear
trigger, and hosts reuse `CornerMenuItems` inside their own corner menu. A host that replaces the
corner provides Settings there. Pressing `?` outside an input or editable region opens the same
Keyboard shortcuts dialog. Escape closes it and returns focus to the corner trigger.

Settings sections scroll inside their panel on desktop and phone, leaving the dialog header fixed.
Host content grows inside that panel rather than adding nested scrollers. Closing Settings removes
its section fragment as the close starts. Hosts honor `navigate`'s `scroll: 'preserve'` for that
replacement, and the sheet slides out without resetting the scroll position. A host remounted during
the exit cannot reopen the dismissed section.

### Shell hosting

`DeferredShell` accepts `prepareHost` for pending host-owned dialogs, including requests after
mounting. It mounts the deferred host without opening the sidebar, changing geometry or waiting for
idle time. It also accepts request-rendered `sidebar` contents and keeps them until the live sidebar
supplies its chrome. `AppShell` can render a `sidebarMount` inline when its target is absent. A host
server uses this instead of its own sidebar markup.

Pending pages reuse an enclosing app shell. Completing navigation never retires that shell's sidebar
connection or mounts a second sidebar. Local app errors render inside the route shell, with one
usable sidebar. Only an error boundary that replaces the shell renders a new shell around its error
page.

The host's draft panel stays selected when another notebook opens, and its contents follow the new
draft. Closing it clears that selection. Dependencies stays notebook-specific, and History keeps its
notebook-bound selection.

## Page header

Draft headers place Run all and Dependencies before History, the mode switch, the host's primary
action and theme. Preview removes the two authoring actions. `PageModes.hiddenActionCount` keeps the
same collapse threshold across that change. Persistent controls and the phone overflow trigger stay
put. Keyboard order follows visible order.

Groups (tools, mode and the primary action) sit `pageBar.groupGap` apart, twice the `pageBar.gap`
used within a group. Pending and loaded headers share that geometry and the narrow overflow menu.
The pending header's overflow stays disabled until its tools are ready.

The save state and edited time paint together, never as a partial line. An unchecked opening leaves
the slot empty. A known edited time reserves the line's room, unseen, from before hydration. Once
opening and recovery confirm the state, the line may paint while article preparation is still
pending. The sidebar list supplies the time without another request or storage read. Narrow bars
fold the whole line away. Metadata dots use `ui`'s `InlineSeparator`, with equal spacing on both
sides.

Edit and Preview form a single-select toggle group. Tab enters and leaves without changing the mode,
arrow keys move focus, and Space or Enter selects. The icon-only choices, a pencil and an eye, show
their name and shortcut on hover and keyboard focus, never on touch. A focused choice keeps focus
while temporarily unavailable but cannot change the selection.

## Creating and opening notebooks

### New notebook

New notebook opens one empty cell in the language last added or switched to in this browser, or
TypeScript on the first visit, with focus ready for typing. It accepts one creation at a time. A
double-click counts once, even if navigation finishes between its clicks. The outgoing editor stays
inert until the new draft mounts, and a refusal restores it.

The first empty TypeScript, Python or R cell offers a small slider example as ghost text. Tab or Use
this example accepts it and selects the starting value. Typing discards the offer for good, with no
example text to delete or save. SQL, text and data cells offer no example. Other empty code cells
show a quiet typing prompt. Both prompts are editor chrome, never saved content. First-cell examples
use identifiers in `EDITING_LANGUAGES`, and their source stays behind the live editor's on-demand
boundary. A fresh notebook checks its code but waits for Run before executing it.

Creation hands its admitted text and version straight to the first editor, keyed by the store's
saved reader. Creation-only wrappers keep that handoff. It never reopens the new notebook behind a
skeleton. New text and data notebooks prepare their first content before navigation. Grid naming
comes from `format/data`, and draft fields share a checker-free holds context. Warming that content
never loads the checker into an article page, even through a later dynamic import.

A host store can create a notebook at a chosen id with `create(notebook, {id})`.
`createBrowserStore` ids are 16 characters from lowercase letters and the digits 2 to 7. It refuses
an id it already holds in any form, including a retired one or one with an unsaved journal, and an
id it could not have minted.

### Opening a file

Choose or drop a `.typerion.md` file on the local app's home page to open a fresh draft in this
browser. Opening keeps the notebook's metadata and lock and never replaces an existing draft. A
malformed file reports its name and line. Fix it and choose it again to retry. Pending New and Open
actions change the page only while the route that started them is current.

`OpenNotebookRow.action` adds an alternate action beside New notebook and Open…, replacing the
static drop hint. On phones the file actions share two columns and the alternate action spans both.
During a file drag, the hint appears over the page without moving its content. Its live region stays
mounted and empty between drags. File-only rows, including the local home, keep the static hint and
their phone layout.

### Download

Download in the editor exports the current notebook as `.typerion.md`, including unsaved source,
metadata and the lock. It works offline and does not wait for checks or runs. A save conflict still
offers Download mine, which keeps your local edits.

## Browser storage

Drafts live in IndexedDB. A full or refusing browser reports failed opens and saves without
replacing the saved copy. Failed saves leave edits on the page, and recovery journals stay until
those edits save. Refused `localStorage` access does not fail an IndexedDB save. Native departure
callbacks bind directly to their effect's stable saver. They journal the latest edit even while
another React root renders.

Storage failures replace Saved in the page bar and point to Download for a separate copy, without a
notice above the notebook. Working storage shows no warning. Private windows cannot read another
profile's drafts and lose their own when the window closes.

An unreadable stored record stays out of the list and reports its error when opened. A corrupt
journal is left untouched, and opening uses another readable journal or the saved draft. Malformed
draft text reports its line and offers a download rather than opening an empty notebook. Other
notebooks stay usable.

## Opening without layout shift

### Navigation and early input

New notebook and Open keep their labels, colors and geometry from first paint through hydration.
Shared buttons remember an early press and act on it once ready, including menus and client-only
forms. Native links navigate immediately, and Open uses the browser's file picker before hydration.

Page navigation uses the router's 400 ms pending delay and 400 ms minimum display. Fast loads show
nothing. Slow loads show Loading… and keep app navigation and theme controls.

### Cached content

Existing notebooks open with their cached heading and cells, or placeholders while content is
unknown. A returning editor reveals its heading and cached cells together, after restoring this
tab's snapshot. Without JavaScript, the server-rendered controls and placeholders stay visible.

Known pending titles and descriptions use the editable fields' line boxes, padding and borders. An
uncached title cannot reserve unknown wrapping. Known-empty headings paint the fields' muted
placeholders from the first frame. A title-only list entry does not establish that the description
is empty. Preview and published headings omit the empty description's line box when the notebook has
no summary.

Cached grids keep their column tracks, virtual row positions and search placeholders. The snapshot
reader permits only text and search inputs with their plain-text `placeholder`, forces them
read-only and inert, and drops values, handlers, IDs and resource addresses. Other input types keep
only their visual boxes. Pending cells stay inert until the live grid replaces them. Drafts with
data cells prepare the grid module before replacing the snapshot, and a reload never swaps it for
CSV.

### Editors and prose

The live code editor resolves its line metrics before first paint. Empty source stand-ins keep the
live editor's first line box and share its grid row. Text previews keep one prose line, with
paragraph spacing only between blocks. Drafts prepare Markdown before the notebook first appears.
Editable headings use intrinsic text sizing to match Preview's fractional geometry when the
description is populated.

Code editors load after hydration for notebooks of up to 40 cells. Longer notebooks keep off-screen
source as focusable stand-ins until a row nears the viewport or gets focus, a pointer press, typing,
a paste, Vim navigation or a source reveal. Early input reaches the loaded editor. A mounted editor
keeps its document and undo history when scrolled away.

### Scroll and fragments

A reload returns to the first visible cell and its offset in that tab. A cell fragment takes
priority. The editor saves the last visible layout before a departing document can change its media
features. Without session storage, navigation keeps the browser's behavior.

Fragment scrolling leaves room for the language badge below the page bar. Heading restoration
applies only to nonempty fragments. Ordinary visits leave focus and scrolling alone.

`LibraryIndex` owns the gap between its sections. Headings on every catalog tab keep `page.gap`
above and `libraryIndex.gap` below, including on phones.

## Cells and editors

### Language capabilities

`EDITING_LANGUAGES` covers every cell language plus the embedded BibTeX, HTML and CSS editors. Each
row declares grammar, completion, symbol actions, starter, prompt, accessible editor label,
wrapping, line numbers and Run-and-advance support. Documentation and highlighting read the same
rows. An unavailable grammar or feature is explicitly `undefined`. Grammar identifiers keep
CodeMirror behind the editor's on-demand import, and source grammar loaders stay lazy.

`READING_LANGUAGES` owns reader engine deferral, stopping and preloading for every cell language.
Wire identities reuse those policies through `READING_RUNTIME_LANGUAGES`. Recorded Python, Lua and
SQL cells defer their engine until the reader needs it. Python, Lua and R readers expose Stop for
long-running work. Python and Lua engines may prepare early, near a reader, after load and idle on a
fast connection that isn't saving data.

Reader badges and source headings use format's `LANGUAGE_NAMES`. File fences, lock metadata and
wire-to-file aliases live in `@typerionlabs/format/file-languages`. The runtime imports data-file
pin validation from `@typerionlabs/format/data-pins`. Readers never import the file-languages
module, editor grammar loaders, authoring actions, or the notebook, front-matter and package-lock
authoring schemas.

### Highlighting read-only source

Read-mode source, History previews and literal code in prose share `readCodeHighlight.ts`.
Highlighting keeps grammar state across lines and yields between tasks without changing source
geometry. Python and Markdown use their original grammars, because their closing quotes and fences
depend on the opening delimiter and the precompiled patterns lose that backreference. Other
languages, including TypeScript's larger grammar, use precompiled patterns.

Visible read-view source shows `CellLanguageLabel`, shared with Edit, for its abbreviation and
tooltip. The reader's badge is decorative, because the code group's accessible name already gives
its language. The reader renders the label in its server HTML, including for results from an older
record. Hidden source has no label, and following a definition shows both source and label. The
label hangs above the card, outside the code's clip, with top and side borders in the card's frame
tokens meeting its top edge at square joins. Cells with visible source reserve that space in CSS,
shared by server paint, reader islands and live pages.

Read-only source and loading stand-ins keep the scroll position when Tab enters a block already in
view. Offscreen blocks reveal their nearest edge. Read-only source draws its focus ring inside the
code edge, where cards cannot clip it, and arrow keys still scroll.

### Cell layout

Add, rename, reorder and delete cells from their controls. Cell headers keep their height and
control positions while renaming or when the run status changes width. Names and status share a
baseline, with badge capitals centered beside them.

When output is taller, the source surface, CodeMirror content and gutter stretch to the cell's
bottom, in CSS rather than per-cell observers. View cells' TypeScript, HTML and CSS tabs share this
layout. The taller side sets the cell height. A click below the last line places the cursor at the
document's end.

### Keyboard

`packages/editor/src/shortcuts.ts` supplies the descriptions used by app hotkeys, custom editor
keymaps and the Keyboard shortcuts dialog. Standard Undo, Redo and Comment a line come from the
CodeMirror keymap in `editorKeymap.ts`. A drift test compares the live app registrations and editor
keymap against the descriptions in both directions. The list leaves out contextual dismissal and
unnamed documentation and parameter gestures. The list omits Find and Select next match, which are
not installed.

Code and Markdown editors use Tab to indent. Press Escape, then Tab, to move on, even when Escape
also dismisses a completion or popup. A shared, visually hidden `aria-describedby` instruction
describes Tab and Escape. It stays stable while typing and is not a live announcement. The dialog
lists Leave a cell editor from `EDITOR_SEQUENCES` in the same module. Keyboard focus also shows the
short exit hint near the code, using `ui`'s `KeyboardHint` and shared tooltip positioning. The hint
reserves its space, adding no footer, tab stop or layout shift, and mouse focus leaves it hidden.

Icon controls serialize only the request platform's binding for `aria-keyshortcuts` and keep that
platform through hydration. Shortcut display formatting stays behind tooltip, menu and dialog
boundaries. Static prose and run hints reserve one modifier box that fits both ⌘ and Ctrl, chosen
before paint without changing markup or width.

Dialogs and sheets use React Aria's initial container focus unless a child requests autofocus.
Confirmations put initial focus on their safe cancel action. Keyboard focus rings stay visible, and
icon buttons show their names on keyboard focus or hover. Tab traversal settles an entering phone
sheet at its edge before its focused control acts. Otherwise native focus scrolling can strand the
sheet offscreen.

Vim bindings load without a loading line or announcement. Editors expose `aria-busy` while waiting
and reject typing until the bindings arrive. A failed load shows an alert that suggests reloading
the page or turning off Vim key bindings in Settings.

## Code intelligence

### Navigation and rename

TypeScript and Python source have hover, completion, signature help, definition and reference
navigation, and symbol rename. Shared names support definition, references and rename from either
side of TypeScript and Python imports, SQL table or parameter references, and Markdown's live
`${cell.owner.value}` expressions. Plain prose and literal code stay outside the language service.

Renaming a cell rewrites its readers' imports. Cell-name changes and cross-cell symbol renames each
form one undo step, including in reader source whose editor has not opened. Undo newer edits in
another participating cell first. A rename that would clash with a binding refuses before changing
any source and names the cell and the new name.

### Hover and symbol actions

Pointer hovers and the cursor hover (`⌘/Ctrl+K`, then `⌘/Ctrl+I`, or selecting a word on touch) show
symbol actions below the documentation: Go to definition (`F12`), Find references (`Shift+F12`) and
Rename… (`F2`). R offers definition only, even before it has run. Documentation with no source
definition has no actions. Shortcut hints use the same platform-aware display as `ui` tooltips.

Pointer documentation runs only on devices that hover. A touch device's compatibility mouse events
cannot replace the hover opened by selecting a word. CodeMirror owns placement, pointer travel into
the tooltip and dismissal. Documentation stays selectable, modifier-click follows definitions, and
the browser keeps its context menu.

Hover checks and definition navigation use separate checker request lanes. Moving the pointer cannot
cancel a pending `F12`, modifier-click or Go to definition. Newer requests still replace older ones
within a lane. Bare `Unknown`, `Any`, `any` and empty documentation stay hidden while their actions
remain. A signature or authored documentation that contains those types still shows. An actions-only
cursor hover announces "Symbol actions" instead of the checker's placeholder.

`DefinitionHoverActions` holds the definition-only set and `SymbolHoverActions` holds definition,
references and rename. Both contain shared `HoverAction` rows, each a `Button` with a
`ShortcutHint`, in columns set by the menu trailing-gap token. The language adapter picks the
component and omits actions for documentation alone.

### Completion

Python cells get native ty hover, completion and signature help, including local names outside
`__all__`. Queries use the current source, the standard library and already-checked package sources.
They never execute Python or acquire packages. Completion edits refresh when the source changes.

R and Python complete frame columns from their exports' last successful run, including empty frames
and explicit reads from earlier cells. Suggestions name the last run and flag a recorded schema
whose source or inputs changed. Running again replaces the schema. Unknown frames keep native
completions, and known columns never hide native methods or functions.

- **R** offers columns after `$`, in quoted `[[…]]`, and inside common dplyr and tidyr verbs,
  directly or after `%>%` and `|>`. Its webR session also supplies columns for local, unshared
  frames and built-ins such as `mtcars`.
- **Python** offers columns in `df["…"]`, `df.…`, `.loc` column strings, and common pandas and
  Polars column-taking calls, including `df.select(pl.col("…"))`. Frames outside `__all__`, computed
  receivers and schemas made by unevaluated transformations stay unknown.
- **Lua** offers last-run columns at `rows[index].field` and `rows[index]["…"]`, including sibling
  tables reached through `require` and local module aliases.

`RuntimeHost.readExportColumns` queries retained exports from any language on demand and caches
names per finished run. Declared schemas keep empty-table columns, and raw rows contribute their own
keys within the table limits. Completion never executes cells, starts an interpreter, acquires
packages or reads row values.

## Diagnostics

### When a problem stops a run

`runProblems.ts` in the compiler decides which problems stop a run and which stop a publish. The
editor's run gate, its publish pre-check and a host's publish build all read it:

- A type finding never stops a run, in any language.
- A syntax error, an import the runtime can't wire and a notebook problem stop a run.
- Every error stops a publish except a Python or Lua type finding. A TypeScript type error still
  does, since it often means a result that's wrong without failing.

Placed cell diagnostics keep `isRunStopping` and `isShownAsError` before dropping compiler-only
display codes. `checkIsShownAsError` marks what stops a run plus TypeScript type errors. Only those
get error styling. A TypeScript cell that ran with a type error keeps its error count in the header
above its output. Only run-stopping findings mark an output as needing fixes. Advisory findings show
with a muted notice count.

Check explains missing members of Python cells with their owner's `__all__` contract. It offers no
general Python body diagnostics, and no such guidance for owners in other languages.

### How diagnostics read

Diagnostics use prose for explanations and code type for backticked instructions, in both the
problem list and underline tooltips. Quick fixes keep their full action labels and disappear from
both after a source edit until a fresh check supplies current edits. Source-location buttons include
their line and column in their accessible name. Missing HTML views get the same remedy while
checking and running.

Python syntax diagnostics on the line being typed wait for the 250 ms typing pause. Moving to
another line or leaving the editor shows them at once. Diagnostics elsewhere stay visible. This
changes presentation only, not check or run results.

Observable-style two-argument calls to the built-in `slider` stay type errors, and the diagnostic
shows `slider({min: 0, max: 100, value: 50})`. Its quick fix converts a two-item range and an
options object only when the starting `value` is explicit and the rewrite keeps the authored
options. It never guesses a starting value or widens the accepted API.

### The check row

In Edit, check-status rows, live and cached, reserve a small action's height, including its touch
target on coarse pointers. Their text shares the title and cell column's left edge. **Check again**
and **Try again** fit that reservation. Longer messages wrap beside the action and grow the row,
moving later cells down without overlapping them. Even an unbroken URL in error text wraps within
the column.

The row carries:

- runtime errors and rejected requests, runtime loading and startup failure
- checker loading, progress, crashes and unanswered checks
- notebook-level compiler problems
- error and notice counts with check timing
- Run all refusals: type errors, invalid data, import order, a missing runtime, and invalid local or
  imported CRAN locks

Preview omits the check row and its live region, reserves no space for it and uses the published
reader's heading-to-cell spacing. Returning to Edit shows the current check state without checking
again. Preview announces its preparation without a visible row. A restored data-grid layout is
watched through runtime idle, not just checker completion.

## Runs

### Run controls

Run, or ⌘+Enter on macOS and Ctrl+Enter elsewhere, runs this cell. The editor's hints name only this
computer's modifier. Shift+Enter runs code and moves to the next cell, opening the next text cell
for editing. At the end, it adds an empty code cell of the same language and focuses it. That empty
cell runs with its predecessor. Left untouched, it does not block publishing or appear on the
reader's page. Shift+Enter in a text cell inserts a newline. ⌘/Ctrl+Shift+Enter runs all cells, from
notebook controls too, including a host's primary action, before a focused button can treat Enter as
a press. Completion lists, dialogs and ordinary text fields keep their own keys. On a phone, these
shortcuts need a hardware keyboard.

Source edits check once typing pauses, even while cells run. Recorded R types and SQL columns update
at once, with batched redraws that keep the pending source check on schedule.

### What a run executes

A cell's Run checks the latest draft and executes that cell, its changed or never-run inputs, and
their readers. Unselected JavaScript cells keep their values and effects. Python and R cells keep
their native namespaces without evaluating their bodies again. Run all executes every runnable cell
again.

A result is current when it completed against its present source and inputs in the current runtime,
whichever other cells ran with it. Adding, editing or moving plain text changes neither, once
checking confirms the same program. Retained results with changed source or inputs count as unrun.
Host readiness includes every executable cell, including those left out of the latest Run cell
request. A cell press during the opening check replaces that request's targets. Unrelated cells can
stay unrun.

Native package pins, including Python wheel bytes, are part of the run signature. R uses the
notebook's direct and resolved CRAN pins, with direct pins taking precedence. Invalid R pins block
the run and name the refused field or limit. Changes only to saved package and resolved pins recheck
without running cells, and a later package-dependent run uses the new pins. Presentation-only
changes keep existing output.

Quick data edits share one run for the edited cells and their readers. Repairing a misfit value
resumes requests held by that data, using the latest edits to their other inputs and keeping control
values.

### Concurrency

Admitted runs can overlap across language lanes, and each lane runs one body at a time. An earlier
queued reader finishes before a later run replaces its input, and each body keeps its admitted file
and package snapshot. An ordinary rerun never cancels a running body or interrupts synchronous
JavaScript. Within one execution, Python, R and SQL cells keep notebook order. A later loop cannot
strand an earlier reader.

An R cell's exit ends its Typerion-owned SDK context. General R callbacks, including `later`
callbacks, are not cancelled when the cell runs again.

### Held cells and recovery

A cell-scoped run-stopping error holds that cell and its readers while independent cells run.
Readers keep their last output and show `Waiting on <cell>`, shortened to `Held`, naming the nearest
stopped input in notebook order. Running after the repair clears the wait. Notebook-wide errors
still block the run. Published reader builds and the CLI refuse any run-stopping error.

**A run that never finished.** The browser records cells while they execute. Each tab holds a Web
Lock that the browser releases when the tab dies, however it dies. On the next visit to the same
notebook path, a released lock holds that tab's unfinished cells and their readers out of automatic
runs. A tab still open keeps its runs, however slow. Without Web Locks, a stamp renewed every two
seconds stands in, and one six seconds old counts as released. The held cell says "Its last run
never finished, so it didn't run." Its Run tries again, and Run all releases every held cell.
Records are consumed once. Leaving a page normally forgets its runs. If storage is full or refused,
notebooks still run, but the next visit cannot recover the record.

**A frame that stops answering.** While a TypeScript, text or data body runs in the runtime frame,
the host pings it every 250 ms. With no answer for seven seconds, the host holds those bodies and
their readers out of automatic runs, replaces the frame and runs the rest. Each lost body says "This
cell ran out of memory or stopped answering, so the page restarted without it." The hold also
protects the next visit. Python, R and SQL run in workers and are not watched this way. Hidden tabs
suspend the watch, and a delayed first ping starts its own silence deadline.

**A module that fails to load.** A module or pinned chart-script load failure gets one automatic
attempt in a fresh runtime. A second failure keeps the error and offers **Try again**, which starts
a new pair of attempts. Fresh runtimes restore the latest controls and table picks. A module graph
that stops arriving for 30 seconds counts as a load failure. The watch ends when the cell body
begins. A cell's own `await` can wait longer.

### Following saved changes

In Edit, executable changes from a newer saved notebook run the changed and added cells with their
readers, without restarting unrelated bodies. An idle Preview follows saved updates in place through
the same preparation path. It runs only renewed cells and their readers, holds its scroll until the
reader moves, and adds no loading line or success message.

Preview is idle when, in this opening, none of these has happened: a pointer or keyboard gesture in
its cells, a changed control or pick, selected page text, focus inside the cell list, a preparing,
queued or running request, active playback or a retained table pick. A reader gesture keeps the
opening under manual control, even if a control returns to its default. A busy Preview keeps the
stale notice and Update preview button, including outputs of removed cells, until the reader
updates. The gate watches the store's notices as they arrive, before a busy run can postpone
installation, with no polling or network subscription.

### Mode switches

Switching between Edit and Preview remounts views from the complete runtime manifest, including
views kept while another cell runs. Execution admission still uses only the cells a run selected.
The previous presentation stays visible at its settled size while the destination draws at its own
width. Only the destination owns live frame addresses and accepts size reports. The handoff waits
for drawings that can move the viewport, while distant and reader-hidden outputs keep their lazy
admission. The preparing presentation is transparent and inert rather than visibility-hidden. Its
canvas animation callbacks keep running while it prepares.

A frame gets its address only after its sandbox document loads. Origin checks never target its
initial `about:blank`. Size reports name their allocated viewport width, including any scrollbar
gutter. A frame ignores a report from an obsolete width. Its first accepted measurement fits the
reserved box.

## Run status and output labels

### Edit

Run, Run all and the run shortcuts show Running at once, including while checking the edited code.
Output keeps its label and adds "· Updating…" until its replacement arrives. Input-driven reruns set
the same flag when execution starts. Output stays mounted, with no outline or dimming.

After the 250 ms typing pause, the caption says "Code changed" or names the changed input, such as
"days changed". Several inputs read "days and 2 more changed", counted once in notebook order,
including changes through other inputs. A deleted input reads "days removed". A cell whose inputs
return to their recorded values has no flag.

Failed, stopped, skipped and held replacements say "Previous result", with their reason in the
header and the output message. A first run says "Not ready", and an idle cell says "Not run". Empty
and failed first results keep plain "Output", because the area below explains them. The word
"Output" never shrinks or moves. Only the flag truncates, with the full reason in the output's
accessible description.

### Preview and published pages

A recorded page keeps each recorded result until its replacement arrives, except a saved figure
whose inputs changed. Moving a control or picking rows marks dependent results without visible words
while their replacement waits for the engine, for the reader to reach the cell, or for execution.
Their changed-input descriptions stay accessible through that whole interval. Unreachable runtimes
and held cells keep their explanation and retry action. Code changes and removed inputs keep their
words.

Starting a clock marks recorded results for replacement without a changed-input announcement. While
the live view starts, its accessible description says "The previous output stays visible while this
cell runs." Clock movement stays tracked after pause. An edited slider or other input keeps its
changed-input description and announcement, even when a clock has also played. The tracker loads
with the first move. Moving a control reaches its own cell, even offscreen.

Published readers admit prose once all its code inputs are reached, even below the fold. A slider's
live chart and its dependent sentence share live values without starting unrelated offscreen code.
Prose with an unreached input still waits.

A cell with no output has no label, flag, description or output height. That covers never-run cells,
first runs with nothing to show yet, and completed empty results. Fresh results keep the accessible
name "Output of cell …" without a visible caption or reserved space, for values, tables, charts and
controls, including when code shows above the output. Published results stay labeled after a failed
first live replacement, until a successful run replaces them.

A reader's card shows a run without words. Once a run outlasts `SWEEP_DELAY_MS` (300 ms), longer
than a slider's ordinary rerun, a thin accent highlight sweeps the line above the output
(`sweepLine`), taking no room. Under reduced motion the line takes the accent's tint instead. A
state that needs words, such as "days changed", "Code changed", "Previous result" or "Not run", sits
on that line at the card's content edge, its background parting the line. It takes no room and never
covers code. Editor headings and reader captions that explain a retained result keep their visible
labels. Fresh text has no label. A stale text caption sits inside the existing top padding without
adding a row or moving prose.

### Timing in the header

Automatic first runs keep a short loading delay before showing status. Fast input-driven reruns keep
the last completion timing until 500 ms after the burst stops. A rerun of a previously slow cell
shows progress at once, and a previously fast cell shows it if its rerun reaches 300 ms. Once
progress shows, completion replaces it with the new result without a settling delay. Only successful
timings use this quiet period. A wait or failure clears with the replacement result.

### Components

`ResultOutput` owns the editor heading. `OutputOverlay` owns the reader and text-preview overlay,
including `hasOutput`, which keeps empty reader results unlabeled. Both contain the shared output
frame, which keeps the region's identity, retained-result description and changed-input
announcement. `Editor/CellView` in Storybook shows each output state with the real cell component.

## Run announcements

Run results use `ui`'s shared polite announcer without moving focus or adding visible text. Source
changes use the page announcer once per changed reason.

- **An explicit cell run** names its result or error once, even when dependencies and readers also
  run. It reads a readout, the first console line or an exported value, shortened to 120 characters.
- **Run all** summarizes the batch.
- **Opening and automatic reruns** stay silent, failures included.
- **A changed input** gets its readout once the words hold still for 1500 ms. All readouts from that
  change share one short message, and later background updates stay quiet. The input stays eligible
  while focused or for five seconds after the change. Each change speaks once, and a clock ticking
  every second never settles.

Completion speech waits for a 600 ms quiet period and rechecks the displayed result before speaking.
A newer input or run drops pending speech and clears the superseded result from the shared polite
region, including its first deferred message. Urgent React Aria announcements stay intact. The
visible Running state still appears at once. A focused Run again button stays mounted and keeps
focus while pending and through recovery.

A control can start a recorded notebook's first runtime. Admitting that silent initial run keeps the
interaction's pending readout, and a replacement run still cancels it. `ViewReadout` stays navigable
with `aria-live="off"` and owns no live region of its own.

## Outputs, figures and views

### Reserved space

An empty code output in Edit keeps room for its wrapped run hint and one exported value, including
the value row's touch target. The hint's height stays reserved through idle, running and finished
states. The first scalar export, or "No exports.", replaces it without moving later cells or their
fragment targets. Empty export states stay in the named Exports group, apart from console output.
View cells own their output size and get no such reservation.

The run hint disappears when a view commits or any output arrives, including a caption, legend,
readout, console entry, figure or control. A late frame-size report cannot leave it over a drawing.
The hint and the optional first-cell example keep their own surfaces.

While a notebook control is in use, output hosts keep their tallest height and the page keeps the
control in place. The reader's own scroll still moves it. Outputs settle back after release without
stretching the sandboxed frame. Clock buttons reserve their full 44 px touch targets without
overlapping neighbors.

### Figures and views

Returning views and figures reuse their remembered height while the sandbox loads at the same column
width. A view's height belongs to Edit or Preview, whether or not its run hint shows. Only a drawn
figure updates its remembered height, never a pending loading report. New output without a previous
drawing can still change a cell's height without moving the content above it.

Live figures without a saved picture draw even below the viewport. Eligible native recordings paint
their drawing at once in its intrinsic envelope. Ineligible native charts and waiting views share a
centered, muted spinner from their first pending frame, still under reduced motion. A saved picture
keeps that spinner until its image loads, unless the live drawing finishes first. The status is
named "Loading the view…" for assistive technology, with no visible text or extra live region. The
reservation is the recorded height at the frame's width and stays in place when the result arrives.

A figure's pending action or saved cover paints alone until its live frame acknowledges its final
size. Activating a prepared presentation requests that acknowledgement again. The figure carries its
accessible name without a visible cell-name fallback beside the drawing. An unknown figure keeps the
same action row between live and deferred states.

A fixed-width recording keeps its certified aspect ratio below its natural width. A frame-identity
change alone leaves its saved image visible at that size while a refresh is queued. The live chart
uses the same scaled box until its own size is known.

Older recorded figures still show a saved picture and its description, or a named stand-in with
**Show figure** when no picture exists. Their drawing bytes and frames wait until the box nears the
viewport, its cell has focus, or the reader chooses **Show figure**, then stay mounted when scrolled
away. A finished drawing supplies its description and announces it once, including when requested
without scrolling.

A figure has 30 seconds to draw after its chart library loads. A library whose bytes stop arriving
keeps its own 30-second stall deadline, then gets one fresh frame before offering **Retry**. A
retained native frame that finishes after its deadline clears the timeout notice and shows the
figure without a retry.

### Saved pictures

Matplotlib, base R and ggplot figures, and self-contained image outputs, reserve their fixed device
size before hydration. The recorder keeps the smaller of a verified SVG and a sharp 2× PNG, packaged
for every appearance. A saved picture is capped at 256 KiB, and a page's unique saved pictures at 8
MiB together. A figure over either cap reserves the same envelope while its live renderer loads. The
cap bounds the optional picture, not the original figure data the renderer needs.

A saved picture requires recorded inputs and no named nondeterminism in the figure's cell or the
cells it imports. Network data, clock or random reads, dynamic code and external notebook imports
keep the pending state until a fresh run draws.

- **R and Python** calls into their pinned packages count as known.
- **Lua** calls into the pure parts of its standard library and into functions the figure's own
  cells define count as known. Hash order (`pairs`, `next`), `tostring`, `string.format`,
  `table.sort` and the collector do not, since each can differ between runs.
- **TypeScript** draws on a canvas it makes, from pixels it makes.

Moving a control hides affected saved pictures at once.

Markdown images keep their original source with decoded width, height and a fixed aspect ratio, so
loading the image cannot change its box. An image the recorder can't load, such as one on a host its
network refuses, stays out of the record and loads unsized in the reader's browser. The rest of the
page still records.

### Tables

`DataTable` adapts runtime selection descriptors once. Its private `SingleRowSelection` holds the
current-page radio group, and `MultipleRowSelection` holds checkbox rows, range picks and
filter-wide selection. Both supply header, row and footer pieces to the same table frame. Queries
wait while the table's cell runs, and a reply retired by that run never becomes an unanswered query
error. A final unanswered query still shows its recovery action. Footer text wraps within the
table's width and never adds to its intrinsic width.

## Prose and diagrams

`TextProse` keeps editing's last good formulas and diagrams. `ArticleProse` shows current reader
failures instead of outdated drawings. A shared rendering hook keeps their prose surface, trusted
template filling, styles and anchor navigation together without an extra wrapper. `TextNotes` fixes
that surface to note-only markup, requires a prepared template and exposes no template-publication
callback. Preview's `ArticleProse` still publishes newly prepared metadata for citations and notes.

Diagram notices use muted status text, including incomplete syntax while editing. A Mermaid drawing
that passes its five-second deadline keeps its renderer and temporary layout DOM alive until it
settles. A late result replaces the notice and the cached timeout without a reload. The drawing
queue keeps Mermaid's global configuration exclusive until that result settles. An edited or removed
diagram never receives the old result. Failed module loads still explain that reloading can help.

## The reader

`NotebookReader` accepts `headingLevel` for a notebook embedded under a host's section heading. The
default is `h1`. Embedded titles use the smaller shared heading style, on the server and live.

Recorded values and their lightweight inspector join reader hydration before it commits. Only the
interactive value tree loads later, inside its resting layout. Server values and cell nodes stay in
place without suspending the page or swapping in a local loading fallback.

## Dependencies

The Dependencies panel lists, per language, the packages cells use, with sub-dependencies collapsed
beneath them. Cell names use the code face and link to their anchors. Following a cell closes the
panel first, and on a phone the jump waits until the sheet has left.

Notebook references share the package rows' name, action and cell-link alignment. Open names its
full destination for assistive technology. A differing notebook title, a missing or unused pin, and
import failures sit below the usage line in secondary text. Constants do not repeat their path or
origin.

Rows keep the name and usage line together, with a larger gap between rows. Rows and cell links meet
the 44 px touch target on coarse pointers. Long names truncate and show a native tooltip with the
full name only while truncated.

### Versions

Version menus open with the pinned row and a fixed-height pending viewport. Registry lists load only
after a 200 ms hover dwell or a press, never on panel open or keyboard focus. TanStack Query caches
them. The pinned row stays first, then the other versions newest first. A listing failure offers
Retry inside the menu.

A choice shows at once. The chosen row's version button stays busy and unpressable, its chevron
replaced by the shared spinner, until its preview and the notebook's next check settle. The
notebook's status line shows checking for the same interval. Neither indicator changes layout.

Each row has its own preview checker and checks independently. Only a preview whose notebook
snapshot is still current can commit. If another choice or edit lands first, the stale preview
restores its previous version and shows its reason in the metadata line, as other failed previews
do.

### Adding a package

Add opens the package form in a non-modal popover without moving package rows. Escape and an outside
press close it. A press on plain text returns focus to Add, including inside a phone sheet. A press
on another control leaves focus there. Menu and popover triggers share the sheet-entry guard,
because a child overlay opened while a phone sheet enters would be made inert by the sheet. The form
uses the form-action gap below its field. The focus outline clears Find and Cancel.

## History

History lives in the authoring panel and previews source without opening another notebook or running
its cells. Current draft is the first row, even when no older versions exist. A restore creates an
ordinary saved-version row.

### Rows

Rows use the sidebar's typography, inset and radius, with `control.gap` between lines. They grow
around their two-line content, stay at least 44 px high, and take a tint only on hover or focus.

- The first line holds one time label and the optional status dot, with tabular numerals. Today
  shows a relative time. Other day groups show the time of day, since their heading gives the date.
- The second line holds the optional host marker and actor columns.

`createHistoryDates` uses the reader's locale and calendar day, including across midnight and
daylight-saving changes. `capitalizeHistoryLabel` keeps headings and row labels in sentence case.
The `<time>` keeps its machine-readable instant, exact-date tooltip and accessible name. Row
descriptions keep the exact timestamp and any host hint.

### Preview and restore

The list and the preview share the same header, scroller and footer boxes. The list footer is empty,
with no divider. In a preview, the header's back arrow and "History" button return to the list, as
does Escape, and focus returns to the row without marking it as last previewed. The top-right close
control closes the panel. Source previews use `ReadCodeBlock`, with horizontal scrolling inside each
block and truncated notebook titles and cell names.

Opening a preview focuses its back control. Its inset focus-visible ring stays clear of the layered
source and inside the phone sheet, and mouse and touch opens keep it hidden.

The preview footer holds only "Restore this version". Its restore glyph swaps to a spinner and then
a check mark once the write commits, without shifting the words. The list returns when the
replacement finishes. Announcements survive the editor replacement during restore. Internal store
operations keep their `revert` identifiers.

Stores may revoke a mounted History through `versions.subscribeUnavailable`. Revoking cancels
pending source reads, removes cached source and replaces the rows or preview with the store's
refusal. The panel keeps its frame and offers no restore.

## Stories and tests

Editor stories use `Editor/<ComponentName>` entries and production component metadata. Live
diagnostics, saved failures and output hints sit under `CellView`, one named story per case. Live
cases check their full dependency notebook but render only the selected cell. Data correction hints
sit under `DataGrid`, symbol documentation under `CellEditor`, and inspection recovery under
`ValueInspector`. The clock transport, numeric column filter and draft replacement notice use the
real `CellControls`, `ColumnPanel` and `DraftConflict` components, not arrangements of `ui`
primitives.

When testing these behaviors:

- **Announcements:** inspect the shared `[role="log"][aria-live="polite"]` outside the notebook, not
  the cell's status or output region. React Aria removes each message after seven seconds. Observe
  additions from before the action until the outcome rather than sampling the final tree. The empty
  log mounts before its first message. `executionAnnouncements.spec.ts` covers fresh-notebook
  outcomes and committed control edits in Chromium, Firefox and WebKit.
- **Retained opening results:** wait for host readiness before a cell press.
- **Sidebar persistence:** move the pointer away from the toggle before remounting a closed shell. A
  fresh toggle under a still pointer may peek without changing the saved preference.
