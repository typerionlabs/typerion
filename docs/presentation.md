# Notebook presentation and readers

Contributor reference for the behavior of the current implementation. For notebook-writing instructions, start with the [author guide](../packages/library/src/guide/start.md).

## Overview

This doc covers how a notebook looks and behaves once it is on a page: in the editor's Edit and
Preview modes, in library articles and in published readers. It also covers the app chrome around a
notebook and the `ui` components that chrome is built from.

The main pieces:

- **App chrome** (`@typerionlabs/editor/app`): `AppProvider`, the sidebar, page bar, Settings and
  notebook menus.
- **Editor** (`@typerionlabs/editor`): `DraftPage`, which edits one notebook.
- **Standalone reader** (`@typerionlabs/editor/reader` and its `prepare` and `reader-island`
  entries): a prepared notebook without the editor, on its own page or inside another.
- **Design system** (`@typerionlabs/ui`): the controls, menus, dialogs, links and notices every
  surface uses.

Every surface paints what is already known, then hydrates without moving it. Recorded results, saved
images, size reservations and browser snapshots carry that known content. A host extends the app
through `EditorHost` and its `slots`, never by reaching into core.

## Notebook layout

### Edit and Preview

Edit and Preview share one running notebook. Switching with the mode control or Mod+E keeps module
values and chosen controls. Preview shows an article, without cell editors or Sources. History
previews show source only, with no running outputs.

The draft bar places Run all and Dependencies in a group before the mode switch, then the host's
primary action and theme. Preview omits those two edit-only controls without resizing or moving the
rest of the group.

Edit splits code and output side by side once the notebook column reaches 58 rem, and stacks output
below code otherwise. Full-width views keep their controls inset from the pane's edges in either
layout.

A cell's Code and Output menu choices persist in the notebook's `read` field:

- An omitted `read` shows output.
- `read: []` shows neither.
- `read: ['code']` shows source without starting that body. A displayed output can still run hidden
  inputs it needs.

Opening or closing an editor menu or picker keeps the page's scroll position. Adding a cell focuses
its editor and scrolls only as far as needed to reveal it. Deleting a cell takes two presses on the
same danger item, without resizing the menu. Escape, moving the pointer away or focusing another
item cancels the confirmation. Undo covers source and data edits, not notebook structure.

### Reader cards

Preview, library articles and published readers (recorded or live) share one read-mode layout. A
cell that isn't prose is one rounded card in the 58 rem code column. Its code, result and controls
are sections of that card, in that order, divided by hairlines, with no box of their own. Checker
problems, notices, errors, values, logs and Stop or Run again are sections too. Source tabs sit
inside the code section.

Every kind of result (chart, table, image, text or custom view) comes before its controls. There is
no setting for this order. An author who wants an input first puts it in a cell above.

Inside a card:

- Code text, control names and a result's content start at the card's padding (`output`).
- A frame runs edge to edge. Frame cards draw no edge. The frame and its recorded sizer keep the
  same dimensions.
- A small table starts at the padding, grows to the card's width when it needs it and scrolls inside
  the card past that.
- A custom view's legend, readout and caption stay in its figure, under its picture. Its controls
  follow the figure.

Cells sit `page.top` (32 px) apart. Text cells stay prose, with their controls in a card of their
own. Reader headings use `reader.headingBefore` (24 px) and `reader.headingAfter` (8 px). The
heading owns the gap below it: the prose block after it adds no top margin. Edit-mode prose keeps
its own margins.

Below the `narrow` breakpoint (30 rem), a table's Search and a data grid's Find fill their block's
visible width, and numeric filters fill their column panel. Table data keeps its natural width and
scrolls inside its own box. Code backgrounds may bleed past the content column while their text
stays aligned with prose.

### Author controls

Author controls stand on one grid of `controlColumn` (12.5 rem) columns, as many as fit, 16 px apart
both ways. Each control spans:

- A field: one column.
- A slider, range, date range, date and time, or file: two.
- A multiline text box: three where four columns fit, two where fewer do.
- A set of pills: the one, two or three columns its words need.

No control spans more columns than fit, and a one-column grid stacks every control. A chart's single
pick takes its own control's span. Several picks take a row, as a grid of their own.

Every control has the same label row: its name in the code face, then its typed value and Reset at
the row's end, with the field filling its columns below. A name is never cut short. When the value
and Reset leave it too little room, they drop under it, and a name longer than its row wraps. A
switch keeps its toggle at the end of the row. Edit keeps its pane layout but draws controls on the
same grid, with the same label row and the same order: result, then controls.

### Titles and descriptions

Notebook titles and descriptions keep their line boxes across Edit, Preview and published readers,
including an empty description. The `pageBody` recipe owns their heading origin and the home page's
frame edge. Its `reader` region leaves the body full width, while its nested `heading` region takes
the same centered frame as an editor.

In Edit, the title and description start at the cell frames' edge. In Preview and published readers,
`ArticleHeading` sets them in the prose column, with the same left edge and measure as a text cell's
prose. A mode switch moves the title sideways but never reflows its lines. The heading, check line
and cells change presentation in the same frame. An article inside a normal frame adds no second top
inset.

Field descriptions reserve their minimum line box even before streamed child markup arrives. Hosts
reuse `@typerionlabs/ui/recipes/page-body` rather than bundling another recipe factory. Ordinary
non-notebook page headings omit an empty description.

### Cell links and shortcuts

Link to a visible cell with `#cell-<name>`, such as `[Settings](#cell-settings)`. Edit, Preview and
the reader leave the destination below the page bar, with room for touch controls.

The app's Mod+B, Mod+E and Mod+Shift+Enter shortcuts also work from focused views and figures. Keys
handled inside a view's widget stay local.

### Problems in readers

Reader preparation drops advisory diagnostics before storing a build, using the compiler's
`checkIsShownAsError` decision. Preview applies the same filter before rendering cell and source
problems. Warnings and Python, Lua or prose notices never show in either. The reader build format is
version 4 (`READER_BUILD_VERSION`). Older builds lack a problem's severity and keep all their
diagnostics until rebuilt.

`RuntimeFrame` keeps a nonempty, transparent viewport so Chromium delivers live media-query changes.
It stays outside layout, pointer input, the tab order and the accessibility tree.

## Standalone readers

### Preparing and storing a reader

For a standalone reader, prepare the exact notebook and its real compiler build with
`prepareNotebookReader` from `@typerionlabs/editor/reader/prepare`, at the build or server boundary.
Keep that entry out of the browser bundle. Pass the trusted result to `NotebookReader` from
`@typerionlabs/editor/reader`, which needs no editor provider. Replacing its source object or
sandbox origin starts a separate runtime owner.

To store a prepared reader, write it with `writeReaderBuild` from `@typerionlabs/editor/schemas`,
which holds the notebook as its file text. Read it back with `readReaderBuild`, given the reviewed
file text. It answers `read`, `newer` or `malformed` and never throws. It refuses a build of any
other text, or one whose parts don't belong to its notebook. Read it on the server. The page then
gets the reader already read and never loads the notebook's parsers.

### When a reader runs

Prepared prose and plain source render on the server. Syntax coloring loads near its code block,
without CodeMirror. Output bodies start within 400 px of the notebook document's viewport, through
the full held manifest. Visibility separately controls clock ticks.

The recorded first view loads no run-admission or control-restoration code. The reader loads it
during asynchronous run preparation. A replacement runtime admits its own run before visible cells
start. A retry keeps controls and leaves no native view blank.

How much runs at first depends on the record:

- **A complete record containing Python or SQL,** including in imported notebooks, keeps its sandbox
  unopened until a reader points at, focuses or touches a control, moves an input, or requests a
  run. Idle hydration and visibility alone don't start those engines. The reader remembers cells
  already reached and runs them too when the first run starts. Early moves queue through the control
  handoff, with pending feedback on results rather than controls.
- **No readable record:** every cell runs at once, in reading order.
- **An incomplete record:** the cells it left out run when reached, including outputs whose network
  dependencies can't be saved.

A recorder's window marker admits every cell automatically.

The reader keeps non-file control moves until the first live checkpoint, not just until the frame is
ready. Only the latest move reaches each control. Interpreter startup queues one rerun, not extra
default-value runs.

### Reader islands

A reader island shows a notebook inside another page without loading the reader with that page.

1. On the server, call `paintReaderIsland(id, reader)` from
   `@typerionlabs/editor/reader-island/paint`. It renders `NotebookReader` with `reader` as its
   props, through `prerender`, which waits for every lazy part. It returns the island's complete
   HTML, painted from the record.
2. On the page, render `<ReaderIsland id={id} html={html} reader={reader} />` from
   `@typerionlabs/editor/reader-island`, with the same `id` and props.

The server's render needs `html`. A page hydrating it leaves `html` out of its loader data and
props. The island adopts the server markup in place. A render with no server paint beneath it, such
as after client-side navigation, needs `html` again from the server and throws without it.

The host's tree never renders inside the island. The island loads its code and hydrates on its own
React root once the page is idle, or at once on a pointer, touch, focus or key inside it. Its
`useId` values carry a prefix from `id` and match the server's. A control moved before hydration
keeps its value through `EARLY_INPUT_SCRIPT`, which the page's head must hold. Moving a control runs
its cell wherever it sits on the page. The island keeps the `html` and props it mounted with. Give
it a new `key` to show another notebook.

## First paint

### Library pages

The local home route owns `LibraryIndex`. Article pages don't load the card grid. An article's
loader resolves only its own record's saved-image URLs and includes them in its page data. The
library-wide URL index loads only while preparing a route, not while hydrating an article. Client
navigation uses the router's intent preload.

Saved images paint before hydration. A custom view keeps its image until its live output commits and
reports its height. The library recorder captures views with reduced motion.

`LibraryIndex` sets section headings in the responsive `prose.h2` scale, between page and card
titles, with the display face and section spacing and no added decoration.

### Size reservations on a copy

A copy of a library article keeps the recorded sizes of its charts and custom views, as long as the
destination sandbox and the cell's script, HTML and CSS are unchanged. It copies no run values.
These bounded hints survive reloads, even when an off-screen drawing hasn't run yet.

- First paint uses the width-dependent reservation instead of a button-height placeholder.
- Reservations follow the iframe's whole-pixel viewport width, including its breakpoints, not the
  fractional host column.
- The live frame's drawn height replaces the copied reservation. Returning frames restore remembered
  heights before paint.
- In streamed HTML, a reservation precedes its visible drawing content.

Copy-only layout storage and validation load with the editor or the copy action, never with a public
reader.

### Results carried by a copy

A copy also carries its source's recorded results: each cell's record entry, with the figure files
and saved pictures it names. `keepCopiedResults` stores them in this browser's
`typerion-carried-results` IndexedDB database, keyed by the copy's notebook id. Files are keyed by
hash and shared between copies of one page. Only the newest 20 copies keep theirs.

The editor opens on carried results through the reader's `readRecordedRun`, but only while every
cell is as it was copied. Once a run admits the program, each carried result reads its imports. An
edit then marks it the same way it marks a result the editor ran. A host passes only what readers are served
at the moment of copying. Nothing carried leaves the browser.

### Private browser snapshots

The sidebar and a pending draft can paint from browser snapshots before hydration. The server and
first hydrated render use request data only. Heading and cell snapshots paint in the inline
presentation island, and hydrated pending views may then read admitted snapshots.

A host with private browser data controls admission through two `NotebookStore` fields:

- `snapshotAdmissionScript`: a self-contained expression returning
  `(notebookId?: string) => boolean`, for the inline painters.
- `readCanPaintSnapshot`: the equivalent callback, for hydrated code.

The inline sidebar and pending-draft painters check admission before reading storage. Storage and
page-restoration events revoke a painted snapshot when admission closes. The host owns identity,
item ownership and session proof. Core has no account policy.

Snapshots live in `sessionStorage`, separate from durable draft journals. One notebook's snapshot
may hold 256 Ki UTF-16 characters, and the tab's snapshots together 1 Mi. A write evicts older
snapshots when the tab budget fills, but never unrelated browser state. An oversized notebook keeps
its previous admitted snapshot.

### Early input

Hosts render `EARLY_INPUT_SCRIPT` from `@typerionlabs/ui` in the page head, before their controls.
It captures input made before hydration:

- `TextField` adopts text, email, password and multiline input into its controlled value, including
  a cleared field, and retires the captured value after adoption.
- `NativeSelect` adopts an early choice.
- Native buttons adopt an early press once. A native button stops replay if adopting an earlier
  press disables it.
- `ChoicePills` and `MultiChoicePills` adopt early picks.

Controls disabled at hydration discard captured input. The head script also records whether an
adopted press came from a pointer or an activation key. `EarlyButton` restores that mode through
React Aria's `setInteractionModality` during replay, after document capture identifies the synthetic
click. Unmarked assistive clicks keep virtual input.

`ValueBox`, shared by numeric fields and slider value boxes, keeps unfinished text in the native
input, because a synchronous render during runtime startup could otherwise restore the previous
number before the commit handler reads the edit. Enter and blur commit within the field's bounds.
Escape and disabling restore the provided value. Enter before hydration commits on adoption, even
with the box focused. Further typing stays a draft without losing that commit.

## Host extension points

### App and editor

Hosts import `AppProvider` and app chrome from `@typerionlabs/editor/app`. Load `DraftPage` from
`@typerionlabs/editor` only for authoring. It injects the editing reducers into the provider's store
rather than creating another store.

To remember a draft's scroll place, pass `DraftPage` an `editorPlaceKey`: a complete, caller-owned
`sessionStorage` key namespaced by owner, store and draft. The local route supplies its
browser-local draft key. Hosts own their namespace and its purge. Omitting the key turns off place
persistence but keeps cell links working.

`host.onPageTitleChange(title)` receives the live page title after client commit. The host formats
and sets its document metadata. Core adds no suffix and calls nothing when the callback is absent.

`onPreferenceChange` on `AppProvider` reports explicit theme and key-binding edits only. Initial
loading, system changes, cross-tab updates and `useApp().restorePreferences(snapshot)` stay silent.
`useApp().readPreferences()` returns the page's chosen overrides. An omitted theme follows the
system. Restoring a snapshot replaces the local choices without reporting an edit.

### Sidebar notebook groups

`EditorHost.notebookGroups` supplies separate sidebar lists. Omitting it or passing an empty list
keeps the single **Notebooks** list. `host.store` still receives New and Open. Each `NotebookGroup`
has:

- A stable `key`, a `label`, and an optional `glyph` and `info`.
- Its own `store` and `edit(id)` path.
- Optional `hideWhenEmpty`.
- Optional `initialNotebooks`: serializable `NotebookSummary` rows the host already loaded. They
  seed the group's query on the server and during hydration, without a refetch on mount. Store
  subscriptions and later refreshes still update the rows. Pass only rows for the group's current
  owner and store.
- An explicit `ownerKey`, covered below.

An empty-state sentence appears only after a confirmed empty result, never for loading or
placeholder rows.

A row's optional fields:

- `status`: an accessible dot in `accent`, `warning` or `muted`.
- `description`: extra context announced with the row.
- `detail`: a muted second line under the title and part of the link's name, such as a file path
  that tells apart two rows with one title. A saved first paint draws it too.

**Owner-scoped caches.** When `ownerKey` is defined, the group's store's `keptListStorageKey` must
hold `{ownerKey, entries}` with that exact key. Another owner's cache never paints. An undefined
`ownerKey` uses the bare-array cache for this browser's own list. Kept entries contain only public
`NotebookSummary` fields, never notebook source or credentials. The store's `readKeptList()` and
asynchronous methods must be scoped to the same owner. Changing a group's owner or store retires the
previous query and any pending removal's UI effects.

When a route edits a group other than `host.store`, pass its store:
`<DraftPage id={id} store={group.store} />`. Opening, saving, recovery and draft actions stay in that store, even when
another store has the same id. Omitting `store` uses `host.store`. Changing it opens a new editor.

### Notebook menus

A notebook's sidebar row and its title menu share two slots.

`host.slots.notebookMenuActions(notebook, store, access)` adds operations. It receives the
notebook's `id` and current `title`, plus the store that owns it. `access` is that store's mounted
`DraftActionApi`, or `undefined` when no editor of the notebook is open in this tab. The title menu
receives its own editor's access. Sidebar rows receive it only for the same notebook and store.
Replace an open notebook's saved text with `access.replaceSaved`. It goes through the editor and
leaves no stale edit or recovery journal behind. A slot function may also take only the first two
arguments.

Return page actions, with `tone: 'danger'` for a destructive one. Normal actions come before
**Download .typerion.md** in the title menu. Destructive actions come before the confirmed
**Delete…** in both menus. Download reads the live editor and works offline. Other pages may provide
their own `PageFrame.titleMenu` node without changing their heading.

An action may return, or resolve to, a short string:

- `LINK_COPIED` from `@typerionlabs/ui` swaps the trigger's glyph for a tick through
  `useCopyConfirmation`, for `COPY_CONFIRMATION_MS`. The confirmation is announced without visible
  text or a changed button box. Sidebar triggers stay visible meanwhile, and reopening the menu
  clears it. Custom `renderTrigger` callbacks receive the confirmation glyph as their second
  argument.
- Any other string shows beside the trigger.
- Returning nothing shows nothing.

A newer action clears the previous result. Late results from an earlier action or a retired menu
stay silent.

`slots.notebookMenuNote(notebook, store)` supplies a short heading above the actions in both menus,
separate from the action list. It receives the notebook's `id`, current `title` and actual store.
Return `undefined`, or omit the slot, for no heading.

### Settings

`AppProvider` owns one lazily loaded Settings dialog, with the same sections as the sidebar gear.
Hosts open it from their own menus with `useApp().openSettings()` from `@typerionlabs/editor/app`.
Link to `#settings/<id>` on any app page to open a section directly, or `#settings` for the default.
Ordinary dismissal consumes the fragment without changing the path or query. `host.useHash()`
returns the fragment without `#`. Keep it reactive alongside `usePathname()`. Client-side navigation
must open the same section as a direct visit.

Hosts add sections in one of two ways:

- `host.slots.settings`: a list of sections, each with a stable `id`, a `label`, an optional
  `glyph`, and `render({onClose, onNavigate})`. Call `onClose` after owned work. Call `onNavigate`
  before following a same-tab link: it removes Settings and its phone drawer at once. The link keeps
  ownership of its destination.
- `host.slots.loadSettings()`: for deferred sections. It returns the same list after loading all
  section code and first-render data. Settings waits for it before showing its navigation, including
  when a fragment opens it. Nothing loads until Settings is requested.

General holds Appearance and Editor. Settings keeps its title and close X in the header, with no
Done footer. Two or more sections show a sidebar on desktop and a section list on phones, with one
detail panel at a time. On phones Settings uses the same full-window sheet as the side panels, with
Back. Fragment navigation on phones waits until the sheet has left. On desktop the frame is wider
and taller, up to a readable maximum. Only the content column scrolls, with edge shadows when there
is more. Its scrollbar reaches the frame's outer edge, with padding inside the scrolling area and a
stable gutter.

### Pages outside the app

Public pages outside `AppProvider` pass `homeHref` to `PageFrame`. They share the app's page bar,
heading layout and theme control without creating notebook storage or an account session. Their
route owns document metadata. `headerLinks` adds persistent links beside the page controls, which
stay visible on narrow screens rather than folding into the actions menu.

`PageFrame.footer` shares the page's content column and `spacing.page` bottom padding. The frame
includes the header in a `fullHeight` minimum, and flex layout places a short page's footer at the
viewport bottom. Long content grows the frame without changing the bottom padding.

## Design system components

A component below fixes its behavior and takes no prop to switch it. For different behavior, use the
sibling component.

### Choices

- **`ToggleGroup`** uses the segmented control's React Aria toggle group, with wrapping options and
  the shared button face. It can start empty, but once an option is selected exactly one stays
  selected.
- **`ChoicePills`** uses native radios and a string value for one pick. **`MultiChoicePills`** uses
  native checkboxes and a `readonly string[]` value, returning picks in option order. Both take
  `label`, `options` and `onChange` and share one pill layout. A disabled group may omit its
  callback.
- **`SegmentedControl`** shows option labels, with optional icons. **`IconSegmentedControl`**
  requires a label and icon for every option and shows name tooltips with an optional `shortcut`.
  The editor's Edit/Preview switch uses it and owns the shortcut handler. Neither exposes `show`.

In `ToggleGroup` and both segmented controls, arrows move focus and Space or Enter selects.
`ToggleGroup` gives coarse pointers a 44 px target.

### Text fields

`TextField` holds a single-line input. Use `TextAreaField` for multiline text, `EmailField` for
native email validation and `PasswordField` for masked text. They share one field frame, label,
description, problem and early-input adoption. Only `TextAreaField` accepts `rows`. None accepts
`type`. Every caller supplies `autoComplete`, including the password form's `current-password` or
`new-password`.

The label sits above the field by default. Set `labelPlacement="inline"` to place it beside a
shrinkable input. Descriptions and errors stay below in both.

The field frame supplies the input's complete slot styles. Field wrappers compose React Aria's input
surfaces directly, not the standalone `TextInput` and `TextArea` wrappers that editor composites
use.

### Date pickers

`DatePicker` takes ISO days and optional `min` and `max` day bounds. `DateTimePicker` takes ISO
date-times to the minute and an optional IANA `timeZone`. Neither exposes `granularity`. A date-time
has no day bounds, and a day has no time zone. `DateRangePicker` keeps its two-day contract and the
same face.

Both share the private `PickerField`, the lazy `DatePickerField` and `ResetButton`. One recipe owns
their resting and interactive geometry. A calendar press before hydration still opens the picker
once it loads. Date-time segments stay on one line. When the control line can't hold the field, zone
and Reset, the zone and Reset wrap below the full-width field. Resting, loaded and typed values
share this geometry.

### File pickers

Use `FileButton` for a visible picker or `FileField` for a drop zone. Inside a composite such as the
data grid's menu, use `HiddenFileInput`. Pass its required `inputRef` and open that ref within the
menu's native user gesture. It clears each selection before opening and refuses picks from dialogs
opened before it was disabled.

### Menus

`Menu` and `MenuSection` hold actions. `RadioMenuSection` holds one choice with `menuitemradio` rows
and closes on selection. `CheckboxMenuSection` holds independent `menuitemcheckbox` choices and
stays open while toggled. Both share the section header face and take selection state, not a
selection mode or dismissal policy. A consumer may still close its own menu when applying a change,
as the data grid does after changing column settings.

Menu items draw their keyboard ring from React Aria's `data-focus-visible`, not native
`:focus-visible`. An outside pointer press can blur the menu to the inert page before release closes
it. Focus containment then brings focus back to the first item, and Chromium can mark that
programmatic focus keyboard-visible even though React Aria recorded the pointer. Keep containment
and keyboard focus restoration intact. Native controls and named dialog containers keep the shared
native-focus fallback.

Sidebar overflow controls hide with opacity while idle and stay available to focus restoration.
Escape can then return focus to the control, which the row's `:focus-within` reveals. The native
stand-in and the hydrated menu share that rule from first paint. Fine pointers reveal the control on
row hover, focus or an open menu. Coarse pointers always show it.

`DataTable` loads `ColumnPanel` only when a reader opens a column's options. The table stays mounted
meanwhile. The panel still takes initial field focus and returns it on close.

### Dialogs and notices

`Dialog` and `AlertDialog` share a header with the title on the left and a close X on the right. The
close control has a tooltip and is unavailable while busy. Action dialogs keep their footer actions.
Omit `Dialog.actions` when dismissal is the only action. Bodies scroll at the frame's outer edge,
with inside padding and a stable scrollbar gutter. Tooltips share only the initial-focus marker with
overlays. The code that moves dialog focus loads with the overlay, not with a reader's tooltip
triggers.

`StatusNotice` announces page news politely. `AlertNotice` announces an urgent message immediately.
Both share a package-private notice frame and take paragraph children and optional `actions`.
Neither takes a role or urgency prop. Their layout, warning edge and focus behavior are identical.
`DraftConflict` owns the replacement confirmation, not the notice frame.

`InfoTip` combines the shared icon-button face with a `TipAnchor`. Pass `label`, `tip` and an
optional `size`. Its information glyphs switch on hover, focus and opening. The tip gives the
accessible description before opening and stays open after a press.

### Copy feedback

`CopyBlock` shows selectable code or a prompt with a copy icon at the right, centered for one line
and top-aligned for several. Pass `text` and an optional accessible `label`. On phones, long lines
wrap beside the icon.

After a successful copy, the glyph swaps to a check and the tooltip to “Copied” for
`COPY_CONFIRMATION_MS` (two seconds), with no animation. Every copy control uses that interval,
including a host's Share action. Feedback uses one polite live status that starts empty, and each
repeated copy announces once. Success is visually hidden and reserves no space. A refused copy shows
a recovery message below the block, and the text stays selectable. Timing and announcements live in
`packages/ui/src/feedback.ts`, in the reader's feedback chunk.

### Navigation and links

`TabNavigation` uses `TabBar`'s recipe for page links. Pass `label`, `links` and `currentHref`. It
renders a navigation landmark with real anchors and `aria-current="page"`, not a panel selector. A
`LinkProvider` supplies client navigation and intent preloading.

Each tab owns a square-ended underline from server paint. Its position and size stay in CSS through
hydration, font loading, resizing and zoom. Unselected hover faces keep their rounded corners.
Hover, keyboard focus and touch targets match the panel tabs. A shared hook animates only committed
selection changes, with one transform that continues from the visible position if a slide is
interrupted. Unrelated rerenders don't restart it. Keep page navigation mounted across route
changes. The underline then slides, including on Back and Forward. Reduced motion removes the slide.

`SectionNavigation` wraps vertical React Aria tabs. Pass `selected: undefined` to show the first
section on desktop and the section list on phones. A section id opens its detail on both. Section
changes keep the same content window, and phone Back restores the chosen row. Rows keep the normal
control cursor. Hover highlights its own row while the selection stays visible, and hovering the
selected row uses the shared active-hover layer.

`ButtonLink` keeps the button family's default cursor and native anchor semantics. Like `Link`, it
opens a destination on another origin, or one with `target="_blank"`, in a new tab with a trailing
arrow and the spoken “(opens in a new tab)”. Callers add none of these. `NewTabLink` takes
`arrow="hidden"` for an address on its own line, such as `CopyLinkBlock`'s, where the copy icon sits
beside it. The new tab and the spoken hint stay.

The sidebar brand resolves its home destination on activation and closes an open phone drawer before
navigating, including to the current address. This keeps route scroll restoration from interrupting
the sheet's exit.

### Icons

An `Icon` without `label` is decorative. With `label` it is a named image, not visible text.

Glyphs live in three modules:

- `glyphs.tsx`: control glyphs.
- `deferredGlyphs.tsx`: menu, dialog and authoring glyphs. Consumers import it directly. Native
  controls never load them.
- `socialGlyphs.tsx`: social-media marks, for the deferred sharing menu.

Only the Icon story's `Glyphs` gallery combines all three.

### Notebook actions

- **`NewNotebookButton`** is the page's primary native action. **`SidebarNewNotebookButton`** is the
  quiet sidebar action, with its add glyph and the sidebar's announcement for a duplicate-list
  failure. Both share store-owned creation and refusal descriptions and fix their own early-action
  identity. Neither takes a placement. Only the sidebar action takes list problems and a
  focus-return ref.
- **`OpenNotebookRow`** from `@typerionlabs/editor/app` holds the page's New notebook, Open… file
  button and drop hint, with the sidebar's leading glyphs. It owns page-wide file drops only while
  mounted. The drop hint is hidden on touch, and an optional host action has its own line below it.
  On narrow screens the actions stack at full width.
- **`OpenNotebookButton`** is the sidebar's quiet file button and claims no page drops.

`OpenNotebookRow` and `OpenNotebookButton` take `host` and an optional shared `problemId`, and share
store-owned imports, admission checks and opening or conversion feedback. `EditCopyButton` uses the
same leading pencil as the article header.

### Shortcut labels

`KeyboardShortcut` holds platform-formatted key content that assistive technology reads. Use it in
the shortcuts dialog. `ShortcutHint` wraps that content in `aria-hidden`, beside an action that
already exposes `aria-keyshortcuts`. Neither takes an exposure mode.

## Reviewing interface changes

Keep the design system's look, tokens and behavior. Group with space before adding another
background or line. Use shared alignment edges and the established reading measure. Wide code,
tables and charts scroll inside their own surface rather than widening the page.

Prefer known cached content to a placeholder. Review pending, empty, error, disabled and stale
states, including touch use. Accessible names and descriptions must survive simplified visible copy.
Give quiet updates a status announcement and urgent failures an alert. Mount the live region before
changing its message.

For a shared primitive, inspect relevant consumers and token dependencies, including the next shared
layer. Review the whole component and token organization, not only added lines. Check removed lines
for lost focus behavior, accessible names, descriptions, styling and replacement text. Classify
findings as introduced, regressed or pre-existing.

Observe the actual first paint and live result at narrow, intermediate and wide widths, with
relevant themes and zoom. Zero layout shift and a fixed outer box don't prove the drawing inside
kept its size or aspect. Compare the content through the handover, on reload and on resize. Prevent
obvious flashes and width corrections. Subpixel raster differences are not the requirement.

Add motion only for an approved interaction, using existing tokens and reduced-motion behavior. Keep
it interruptible. Prefer transforms and opacity over layout changes. Frequent actions need little or
no motion. Investigate dropped frames rather than hiding a discontinuity with another animation.

Jakub Krehel's Interface Skills, Vercel's Web Interface Guidelines and Emil Kowalski's motion
references inform this review method. They are references, not packages or skills to install.
Repository conventions, adopted primitives and existing tokens take precedence.
