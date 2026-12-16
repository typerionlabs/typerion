# Notebook presentation and readers

Contributor reference for the behavior of the current implementation. For notebook-writing instructions, start with the [author guide](../packages/library/src/guide/start.md).

## Local library loading

The local home route owns its `LibraryIndex`, so article pages do not load the card grid.
The article loader resolves only its record's saved-image URLs and includes them in its page data.
Saved images paint before hydration. A custom view keeps its image until its live output commits and
reports its height. The library recorder captures views with reduced motion.
The library-wide URL index loads only while preparing a route, not while hydrating the article.
Client navigation uses the router's existing intent preload.

Library articles retain recorded chart and custom-view sizing for a copy's destination sandbox and
unchanged script, HTML and CSS, without copying run values. These bounded hints survive reloads even
when an off-screen drawing has not run yet. Its first paint uses that width-dependent reservation
instead of a button-height placeholder. Reservations use the iframe's whole-pixel viewport width,
including their breakpoints, rather than the fractional host column. The copied reservation yields
to the live frame's own drawn height. Returning frames restore remembered heights before paint.
Reservations precede visible drawing content in streamed HTML, so a response chunk cannot paint a
loading control before its recorded box arrives.
Copy-only layout storage and validation load with the editor or the copy action, not a public reader.

A copy also carries its source's recorded results: each cell's record entry, with the figure files and
saved pictures it names, kept by `keepCopiedResults` in this browser's own `typerion-carried-results`
IndexedDB database, keyed by the copy's notebook id. Files are keyed by hash, so copies of one page
share them, and only the newest 20 copies keep theirs. The editor opens on them through the reader's
own `readRecordedRun`, but only while every cell is as it was copied. Once a run admits the program,
each carried result reads its imports, so an edit marks it as it marks a result the editor ran. A host
passes only what readers are served at the moment of copying. Nothing carried leaves the browser.

## Private browser presentation

Hosts with private browser data supply `NotebookStore.snapshotAdmissionScript`, a self-contained
expression returning `(notebookId?: string) => boolean`, and the equivalent `readCanPaintSnapshot`
callback. The inline sidebar and pending-draft painters check admission before reading storage.
Storage and page-restoration events revoke an already-painted snapshot when admission closes.
The host owns identity, item ownership and session proof. Core has no account policy.

The server and first hydrated render use request data only. Browser heading and cell snapshots
paint in the inline presentation island, then hydrated pending views may read admitted snapshots.

Heading and cell presentation stays in `sessionStorage`, separate from durable draft journals.
The combined notebook budget is 256 Ki UTF-16 characters; the tab's presentation budget is 1 Mi
characters. A write evicts older presentation when the tab budget fills, but never unrelated browser
state. An oversized notebook keeps its previous admitted snapshot.

## Single-choice groups and information controls

`ToggleGroup` uses the segmented control's React Aria toggle group, with wrapping options and the
shared button face. It can start empty, but selecting an option keeps exactly one selected.
Arrows move focus, and Space or Enter selects. Coarse pointers get a 44 px target.

`InfoTip` contains the shared icon-button face and a `TipAnchor`. Pass `label`, `tip` and optional
`size`. Its fixed information glyphs switch on hover, focus and opening. The tip supplies the
accessible description before opening and stays open after a press.

`InfoTip` has a component-named Storybook entry. `Button` and `IconButton` expose only visual emphasis
through `variant`, not this composition.

## Page navigation

`TabNavigation` uses `TabBar`'s recipe for page links. Pass `label`, `links` and `currentHref`.
It renders a navigation landmark with real anchors and `aria-current="page"`, not a panel selector.
Each tab owns a square-ended underline from server paint. Its position and size stay in CSS through
hydration, font loading, resizing and zoom. Unselected hover faces keep their rounded corners.
Hover, keyboard focus and touch targets match the panel tabs.
The shared hook animates only committed selection changes with one transform, continuing from the
visible position if a slide is interrupted. Unrelated rerenders do not restart it. Keep page navigation
mounted across route changes so the underline slides, including on Back and Forward. Reduced motion
removes the slide. Frame-sampling guards check monotonic position and width through selection changes.
A `LinkProvider` supplies client navigation and intent preloading.

`LibraryIndex` uses the responsive `prose.h2` scale for section headings, between page and card titles.
It retains the display face and section spacing without adding decoration.
The sidebar brand resolves its home destination on activation and retires an open phone drawer before
navigation, including a visit to the current address. This releases the sheet's focus scope before
route scroll restoration can interrupt its exit.

`OpenNotebookRow` keeps New notebook and Open… together with the sidebar's leading glyphs.
Its drop hint follows those actions, hidden on touch, and an optional host action has its own line
below the hint. On narrow screens the actions stack at full width. `EditCopyButton` uses the same
leading pencil as the article header.

## Icon names

An `Icon` without `label` is decorative. With `label` it is a named image, not visible text.
The `Labeled` story captions that accessible name outside the icon so the distinction can be seen.

`ButtonLink` keeps the button family's default cursor and its native anchor semantics. Like `Link`, it opens
a destination on another origin, or one given `target="_blank"`, in a new tab with the trailing arrow and the
spoken “(opens in a new tab)”, so a caller adds none of them by hand. `NewTabLink` takes `arrow="hidden"` for an
address on its own line, such as `CopyLinkBlock`'s: it reads as a link without the arrow, and the copy icon sits
beside it. The new tab and the spoken hint stay.

Social-media marks live in `socialGlyphs.tsx`, apart from control glyphs. This keeps a deferred
sharing menu's drawings out of pages that load a control glyph first.
Menu, dialog and authoring glyphs live in `deferredGlyphs.tsx`. Their consumers import that
module directly, so native controls never load those drawings through `glyphs.tsx`.
Only the Icon story combines all three sets into a gallery.

## Menu sections

`Menu` and `MenuSection` hold actions. `RadioMenuSection` holds one choice with `menuitemradio` rows
and closes on selection. `CheckboxMenuSection` holds independent `menuitemcheckbox` choices and
keeps the menu open while toggled. Both contain the shared section/header face and accept selection
state, not a selection mode or dismissal policy. A consumer may still dismiss its own menu when
applying a change, as the data grid does after changing column settings.

Menu items draw their keyboard ring from React Aria's `data-focus-visible`, not native
`:focus-visible`. An outside pointer press can blur the menu to the inert page before release closes
it. Focus containment brings focus back through the menu to its first item. Chromium can mark that
programmatic focus keyboard-visible even though React Aria recorded the pointer correctly.
Keep containment and keyboard focus restoration intact. Native controls and named dialog containers
retain the shared native-focus fallback.

Sidebar overflow controls use opacity while idle so they remain available to focus restoration.
Escape can then return focus to the control, which reveals it through the row's `:focus-within`.
The native stand-in and hydrated menu share that rule from first paint. Fine pointers reveal the
control on row hover, focus or an open menu. Coarse pointers keep the control visible instead of the dot.

`DataTable` loads `ColumnPanel` only when a reader opens a column's options. The table stays mounted
while that code loads. The panel still takes initial field focus and returns it on close.

## Shortcut content and hints

`KeyboardShortcut` contains platform-formatted key content that assistive technology can read.
Use it in the shortcuts dialog. `ShortcutHint` contains that content in an `aria-hidden` wrapper
beside an action that already exposes `aria-keyshortcuts`. Neither component takes an exposure mode.

## Text entry fields

`TextField` contains a single-line text input. Use `TextAreaField` for multiline text, `EmailField`
for native email validation and `PasswordField` for masked text. They share the same field frame,
label, description, problem and pre-hydration input adoption. Only `TextAreaField` accepts `rows`.
None accepts `type`. Every caller supplies `autoComplete`, including the password form's choice
of `current-password` or `new-password`.

The field frame supplies the input's complete slot styles. Field wrappers compose React Aria's input
surfaces directly, so a reader does not also load the standalone `TextInput` and `TextArea` styling
wrappers used by editor composites.

## Date pickers

`DatePicker` accepts ISO days and optional `min` and `max` day bounds. `DateTimePicker` accepts ISO
date-times to the minute and an optional IANA `timeZone`. Neither exposes `granularity`. A date-time
has no day bounds, and a day has no time zone.

Both contain the same private `PickerField`, lazy `DatePickerField` and `ResetButton`. The shared
recipe owns their resting and interactive geometry. A calendar press before hydration still opens
the picker when it loads. `DateRangePicker` keeps its two-day contract and the same shared face.

Date-time segments stay on one line. Where the control line cannot hold the field, zone and Reset,
the zone and Reset wrap below the full-width field. Resting, loaded and typed values share this geometry.

## Composite file pickers

`HiddenFileInput` contains the native hidden input for a composite such as the data grid's menu.
Pass its required `inputRef` and open that ref within the menu's native user gesture. It clears each
selection before opening so the same file can be picked again, and refuses picks from dialogs that
predate disabling. Use `FileButton` for a visible picker or `FileField` for a drop zone.

## Notebook creation actions

`NewNotebookButton` contains the page's primary native action. `SidebarNewNotebookButton` contains
the quiet action with its add glyph and the sidebar's duplicate-list failure announcement. Both
share store-owned creation and refusal descriptions, and fix their own early-action identity.
Neither accepts a placement. Only the sidebar action accepts list problems and a focus-return ref.

## Notebook opening actions

`OpenNotebookRow` from `@typerionlabs/editor/app` contains the page's creation action, file button
and drop hint. It owns page-wide file drops only while mounted. `OpenNotebookButton` contains the
sidebar's quiet file button and does not claim page drops. Both take `host` and an optional shared
`problemId`. They share store-owned imports, admission checks and opening or conversion feedback.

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

`RuntimeFrame` keeps a nonempty, transparent viewport so Chromium delivers live media-query changes.
It stays outside layout, pointer input, the tab order and the accessibility tree.

In Preview and reader pages a cell that isn't prose is one rounded card in the 58 rem code column.
Its code, result and controls are sections of that card, in that order, divided by hairlines, with no
box of their own. Every kind of result, a chart, table, image, text or custom view, comes first and its
controls follow in a section of their own, so a reader sees what a control changes before reaching
for it. There is no setting for the order: an author who wants an input first puts it in a cell above. Checker problems, notices, errors, values, logs and Stop or Run again are sections
too. Code text, control names and a result's content start at the card's padding (`output`). A frame
runs edge to edge inside the card. A small table starts at the padding, grows to the card's width
when it needs it and scrolls inside the card past that. A custom view's legend, readout and caption
stay in its figure, under its picture, and its controls follow the figure as every result's do. Source tabs sit inside the code section. Shared read-mode layout uses
`page.top` (32 px) between cells. Text cells remain prose, with their controls in a card of their own.
Reader headings use `reader.headingBefore` (24 px) and `reader.headingAfter` (8 px). The following prose
block adds no top margin, so the heading owns that gap. Edit-mode prose keeps its existing margins.
Authors group outputs within one cell and start sections with headings.
Frame cards draw no edge, so the frame and its recorded sizer keep the same dimensions.
This applies to Preview, library articles and recorded or live published readers. History previews
show source only, with no running outputs.

Reader preparation filters advisory diagnostics before storing a build, using the compiler's shared
`checkIsShownAsError` decision. Preview applies the same filter before rendering cell and source
problems, so warnings and Python, Lua or prose notices never appear and then disappear after paint.
The build format stays at version 4. Older builds without severity retain their diagnostics until
rebuilt because their original severity cannot always be recovered. Library builds are regenerated
with the filter.

Author controls stand on one grid of `controlColumn` (12.5 rem) columns, as many as fit, 16 px apart
both ways. A field takes one column. A slider, range, date range, date and time or file takes two. A
text box of several lines takes three where four columns fit and two where fewer do. A set of pills
takes the one, two or three columns its words need. No control spans more columns than fit, and one
column stacks every control. A chart's single pick takes its own control's span, and several picks
take a row, as a grid of their own. Each control has the same label row: its name in the code face,
then its typed value and Reset at the row's end, with the field filling its columns below. A name is
never cut short: when the value and Reset leave it too little room they drop under it, and a name
longer than its row wraps. A switch
keeps its toggle at the end of that row. Edit keeps its pane layout but draws its controls on the
same grid with the same label row, and the same order: its result, then its controls.

Below the `narrow` breakpoint (30 rem), a table's Search and a data grid's Find fill their block's
visible width, and numeric filters fill their column panel. Table data keeps its natural width
and scrolls inside its own box. Code backgrounds may bleed past the content column while their
text stays aligned with prose.

Link to a visible cell with `#cell-<name>`, such as `[Settings](#cell-settings)`. Edit, Preview and
the reader leave the destination below the page bar, with room for touch controls as well.

Hosts import `AppProvider` and app chrome from `@typerionlabs/editor/app`. Load `DraftPage` from
`@typerionlabs/editor` only for authoring. It injects the editing reducers into that provider's
existing store rather than creating another store.

`EditorHost.notebookGroups` supplies separate sidebar lists. Each `NotebookGroup` has a stable `key`,
`label`, optional `glyph` and `info`, its own `store` and `edit(id)` path, and optional `hideWhenEmpty`.
Omitting the groups or passing an empty list keeps the single **Notebooks** list unchanged.
`host.store` still receives New and Open. A row's optional `status` supplies an accessible dot using
`accent`, `warning` or `muted`. `description` supplies extra context announced with the row.
`detail` adds a muted second line under the title, part of the link's name, such as a file path
that tells apart two rows with one title. A saved first paint draws it too.

A group's optional `initialNotebooks` is a serializable list of `NotebookSummary` rows already loaded
by the host. It seeds that group's query on the server and during hydration, without a mount refetch.
Store subscriptions and later query refreshes still update the rows. Pass only rows for the group's
current owner and store. Omitting it keeps the existing browser-loaded behavior. An empty-state
sentence appears only after a confirmed empty result, never for loading or placeholder rows.

Give each group an explicit `ownerKey`. When defined, its store's `keptListStorageKey` must hold
`{ownerKey, entries}` with that exact key. Another owner's cache never paints. An undefined
`ownerKey` uses the existing bare-array cache for this browser's own list. Kept entries contain only
public `NotebookSummary` fields, never notebook source or credentials. The store's `readKeptList()`
and asynchronous methods must be scoped to the same owner. Changing a group owner or store retires
the previous query and pending removal's UI effects.

Pass a group's store to `<DraftPage id={id} store={group.store} />` when that route edits a different
list. Opening, saving, recovery and draft actions stay in that store, even when another store has the
same id. Omitting `store` uses `host.store`. Changing it opens a new editor.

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
precede **Download .typerion.md** in the title menu. Destructive actions precede the confirmed
**Delete…** in both menus. Download reads the live editor and works offline. Other pages may provide
their own `PageFrame.titleMenu` node without changing their heading.

Notebook titles and descriptions keep their line boxes between Edit, Preview and published readers,
including an empty description. `pageBody` owns their heading origin and the home page's frame edge.
Its `reader` region leaves the body full width, while its nested `heading` region takes the same
centered frame as an editor. In Edit the title and description start at the cell frames' edge. In
Preview and published readers `ArticleHeading` sets them in the prose column, with the same left edge
and measure as a text cell's prose, so a mode switch moves the title sideways but never its lines. The
heading, check line and cells change presentation in the same frame. An article inside a normal frame
adds no second top inset. Field
descriptions reserve their existing minimum line box even before streamed child markup arrives.
Hosts reuse `@typerionlabs/ui/recipes/page-body` rather than bundling another recipe factory.
Ordinary non-notebook page headings omit an empty description.

An action may return or resolve to a short string. `LINK_COPIED` from `@typerionlabs/ui` swaps the
trigger's glyph for a tick through `useCopyConfirmation`, with the shared `COPY_CONFIRMATION_MS`
lifetime. The confirmation is announced without visible text or a changed button box. Sidebar
triggers stay visible during confirmation. Reopening the menu clears it immediately. Custom
`renderTrigger` callbacks receive the confirmation glyph as their second argument.
Other results remain visible beside the trigger. A newer action clears the previous result, and late
results from an earlier action or retired menu stay silent. Returning nothing shows nothing.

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
Tooltips share only the initial-focus marker with overlays. The code that moves dialog focus loads
with the overlay, not with a reader's tooltip triggers.

`CopyBlock` from `@typerionlabs/ui` shows selectable code or a prompt with a copy icon at the right,
centered for one line and top-aligned for multiple lines. Pass `text` and an optional accessible `label`.
Long lines wrap beside the icon on phones.
After a successful copy, its glyph swaps to a check and its tooltip to “Copied” for two seconds, with
no animation. `COPY_CONFIRMATION_MS` keeps that interval consistent across copy controls, including a
host's Share action. Clipboard feedback uses one initially empty polite live status, and repeated
copies each announce once. Success is visually hidden and reserves no space, so copying moves no
content. A refused copy shows a recovery message below the block. The text remains selectable.
Feedback timing and announcements share `packages/ui/src/feedback.ts` so copy controls reuse the
reader's existing feedback chunk.

Public pages outside `AppProvider` pass `homeHref` to `PageFrame`. They share the app's page bar,
heading layout and theme control without creating notebook storage or an account session. Their route
owns document metadata. `headerLinks` accepts persistent link controls beside the page controls.
Those links stay visible on narrow screens rather than folding into the actions menu.

`PageFrame.footer` shares the page's content column and `spacing.page` bottom padding. Its frame
includes the header in a `fullHeight` minimum, and flex layout places a short page's footer at the
viewport bottom. Long content grows the frame without changing the bottom padding.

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
The head script also records whether an adopted button press came from a pointer or an activation
key. `EarlyButton` restores that mode through React Aria's `setInteractionModality` during replay,
after document capture identifies the synthetic click. Unmarked assistive clicks retain virtual input.

`ValueBox`, shared by numeric fields and slider value boxes, keeps unfinished text in the native
input. A synchronous render during runtime startup cannot restore the previous number before the
commit handler reads the edit. Enter and blur commit within the field's bounds. Escape and disabling
restore the provided value. Enter before hydration commits on adoption, even with the box focused.
Further typing stays a draft without losing the earlier commit.
The reader retains non-file control moves until the first live checkpoint, not just frame readiness.
Only the latest move reaches that control, so interpreter startup queues one rerun rather than extra
default-value runs.

`ChoicePills` uses native radios and a string value for one pick. `MultiChoicePills` uses independent
native checkboxes and a `readonly string[]` value, returning picks in option order. Both take `label`,
`options`, and `onChange`, share the same pill layout, and adopt early input. Neither takes a selection
mode. A disabled group may omit its callback.

`TextField` puts its label above the field by default. Set `labelPlacement="inline"` to place it beside
a shrinkable input. Descriptions and errors stay below both.

`SegmentedControl` shows option labels, with optional icons. `IconSegmentedControl` requires a label
and icon for every option and shows name tooltips with an optional `shortcut`. The editor's Edit/Preview
switch uses it and owns the shortcut handler. Both contain the same segmented track: arrows move
focus, and Space or Enter selects. Neither exposes `show`, and only the icon control accepts `shortcut`.

For a standalone reader, prepare the exact notebook and its real compiler build with
`prepareNotebookReader` from `@typerionlabs/editor/reader/prepare` at the build or server boundary.
Pass the trusted result to `NotebookReader` from `@typerionlabs/editor/reader`. It needs no editor
provider. Keep the preparation entry out of the browser reader bundle. Replacing its source object
or sandbox origin starts a separate runtime owner.

The recorded first view loads no run-admission or control-restoration code. The reader loads that
code during asynchronous run preparation. A replacement runtime admits its own run before visible
cells start, so retry preserves controls without leaving native views blank.

A complete recorded reader containing Python or SQL, including imported notebooks, keeps its sandbox unopened
until a reader points at, focuses or touches a control, moves an input, or requests a run. Idle
hydration and visibility alone do not start those engines. The reader remembers cells already reached,
so focusing a distant input does not leave their results behind when the first run starts. Early moves
queue through the existing control handoff, with pending feedback on results rather than controls. A
recorder's window marker still admits every cell automatically. A page with no readable record runs
every cell at once, in reading order, so its figures and prose values fill in without a scroll. An
incomplete record's left-out cells run on reach to obtain their results, including outputs whose
network dependencies cannot be saved.

To store a prepared reader, write it with `writeReaderBuild` from `@typerionlabs/editor/schemas`,
which holds the notebook as its file text, and read it back with `readReaderBuild`, given the reviewed
file text. It answers `read`, `newer` or `malformed`, never throws, and refuses a build of any other
text or one whose parts don't belong to its notebook. Read it on the server: the page gets the reader
already read, and never loads the notebook's parsers.

To show a notebook inside another page without loading the reader with that page, use a reader
island. On the server, `paintReaderIsland(id, reader)` from `@typerionlabs/editor/reader-island/paint`
renders `NotebookReader` with `reader`, its props, through `prerender`, which waits for every lazy
part. It returns the island's complete HTML, painted from the record. On the page, render
`<ReaderIsland id={id} html={html} reader={reader} />` from `@typerionlabs/editor/reader-island` with
the same `id` and props. The server's render needs `html`. A page hydrating it leaves `html` out of its
loader data and its props, so the document carries the markup once, and the island adopts the markup in
place. A render with no server paint beneath it, such as after a client-side navigation, needs `html`
again, fetched from the server, and throws without it. The host's tree never renders inside it. The island loads its code and
hydrates on its own React root once the page is idle after loading, or at once on a pointer, touch,
focus or key inside it. Its `useId` values carry a prefix from `id`, so they match the server's. A
control moved before then keeps its value through `EARLY_INPUT_SCRIPT`, which the page's head must
hold. Moving a control reaches its cell, so the cell runs wherever it sits on the page. The island
keeps the `html` and props it mounted with. Give it a new `key` to show another notebook.

Prepared prose and plain source render on the server. Syntax coloring loads near its code block,
without CodeMirror. Output bodies start within 400 px of the notebook document's viewport, through
the full held manifest. Visibility separately controls clock ticks.

The app's Mod+B, Mod+E and Mod+Shift+Enter shortcuts also work from focused views and figures.
Keys handled inside a view's widget stay local.

## Page notices

`StatusNotice` announces page news politely. `AlertNotice` announces an urgent message immediately.
Both contain the same package-private notice frame and accept paragraph children and optional
`actions`. Neither accepts a role or urgency prop. Their layout, warning edge and focus behavior
are identical. `DraftConflict` owns the replacement confirmation, not the notice frame.

## Reviewing interface changes

Keep the design system's look, tokens and behavior. Group with space before adding another
background or line. Use shared alignment edges and the established reading measure. Wide code,
tables and charts scroll inside their own surface rather than widening the page.

Prefer known cached content to a placeholder. Review pending, empty, error, disabled and stale
states, including touch use. Accessible names and descriptions must survive simplified visible
copy. Give quiet updates a status announcement and urgent failures an alert. Mount the live region
before changing its message.

For a shared primitive, inspect relevant consumers and token dependencies, including the next
shared layer. Review the whole component and token organization, not only added lines. Check removed
lines for lost focus behavior, accessible names, descriptions, styling and replacement text.
Classify findings as introduced, regressed or pre-existing.

Observe the actual first paint and live result at narrow, intermediate and wide widths, with
relevant themes and zoom. Zero layout shift and a fixed outer box do not prove the drawing inside
stayed the same size or aspect. Compare the content through the handover, on reload and resize.
Prevent obvious flashes and width corrections; subpixel raster differences are not the requirement.

Add motion for an approved interaction, using existing tokens and reduced-motion behavior. Keep it
interruptible. Prefer transforms and opacity over layout changes. Frequent actions need little
or no motion. Investigate dropped frames rather than hiding a discontinuity with another animation.

Jakub Krehel's Interface Skills, Vercel's Web Interface Guidelines and Emil Kowalski's motion
references inform this review method. They are references, not packages or skills to install.
Repository conventions, adopted primitives and existing tokens take precedence.
