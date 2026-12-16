# Notebook presentation and readers

Contributor reference for the behavior of the current implementation. For notebook-writing instructions, start with the [author guide](../packages/library/src/guide/start.md).

## Overview

This doc covers how a notebook looks and behaves on a page: in the editor's Edit and Preview modes,
in library articles and in published readers. It also covers the app chrome around a notebook and
how a host extends it.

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
through `EditorHost` and its `slots` (`packages/editor/src/types/host.ts`), never by reaching into
core.

## Notebook layout

Edit and Preview share one running notebook. Switching keeps module values and chosen controls.
Preview shows an article, without cell editors or Sources. History previews show source only, with
no running outputs.

A cell's Code and Output menu choices persist in the notebook's `read` field. An omitted `read`
shows output, `read: []` shows neither, and `read: ['code']` shows source without starting that
body. A displayed output can still run hidden inputs it needs. Undo covers source and data edits,
not notebook structure.

Preview, library articles and published readers share one read-mode layout, in
`packages/editor/src/NotebookArticle.tsx`. A cell that isn't prose is one card. Its code, result and
controls are sections of that card, in that order. A result always comes before its controls, with
no setting to change it. An author who wants an input first puts it in a cell above. Edit draws
controls on the same grid, in the same order, beside or below the code.

Author controls share one column grid (`packages/ui/src/recipes/controlGrid.ts`). Each kind of
control spans a fixed number of columns, never more than fit. Every control has the same label row,
and a name is never cut short.

Titles and descriptions keep their line boxes across Edit, Preview and published readers, including
an empty description. A mode switch moves the title sideways but never reflows its lines. Hosts
reuse `@typerionlabs/ui/recipes/page-body` for this frame rather than bundling another recipe
factory.

Link to a visible cell with `#cell-<name>`, such as `[Settings](#cell-settings)`. The app's
shortcuts also work from focused views and figures. Keys handled inside a view's widget stay local.

Reader preparation drops advisory diagnostics before storing a build, using the compiler's
`checkIsShownAsError`. Preview applies the same filter. A stored build without problem severity keeps all its
diagnostics until rebuilt.

## Standalone readers

### Preparing and storing a reader

Prepare the exact notebook and its real compiler build with `prepareNotebookReader` from
`@typerionlabs/editor/reader/prepare`, at the build or server boundary. Keep that entry out of the
browser bundle. Pass the trusted result to `NotebookReader` from `@typerionlabs/editor/reader`,
which needs no editor provider. Replacing its source object or sandbox origin starts a separate
runtime owner.

To store a prepared reader, write it with `writeReaderBuild` from `@typerionlabs/editor/schemas`.
Read it back on the server with `readReaderBuild`, given the reviewed file text. It answers `read`,
`newer` or `malformed` and never throws. It refuses a build of any other text, or one whose parts
don't belong to its notebook. The page then gets the reader already read and never loads the
notebook's parsers.

### When a reader runs

Prose and plain source render on the server. Syntax coloring loads near its code block, without
CodeMirror. Output bodies start as they near the viewport. The recorded first view loads no
run-admission or control-restoration code. The reader loads it during run preparation.

How much runs at first depends on the record:

- **A complete record containing Python or SQL,** including in imported notebooks, keeps its sandbox
  unopened until a reader touches or focuses a control, moves an input, or requests a run.
  Visibility alone doesn't start those engines. The first run includes cells already reached.
- **No readable record:** every cell runs at once, in reading order.
- **An incomplete record:** the cells it left out run when reached.

A recorder's window marker admits every cell. Control moves made before the first live checkpoint
are kept, and only the latest move per control is replayed.

### Reader islands

A reader island shows a notebook inside another page without loading the reader with that page.

1. On the server, call `paintReaderIsland(id, reader)` from
   `@typerionlabs/editor/reader-island/paint`. It returns the island's complete HTML, painted from
   the record after every lazy part loads.
2. On the page, render `<ReaderIsland id={id} html={html} reader={reader} />` from
   `@typerionlabs/editor/reader-island`, with the same `id` and props.

A page hydrating server markup leaves `html` out of its loader data and props, and the island adopts
the markup in place. A render with no server paint beneath it, such as after client-side navigation,
needs `html` again and throws without it.

The island hydrates on its own React root once the page is idle, or at once on interaction inside
it. The host's tree never renders inside it. Its `useId` values carry a prefix from `id` to match the
server's. The page's head must hold `EARLY_INPUT_SCRIPT` for controls moved before hydration. The
island keeps the `html` and props it mounted with. Give it a new `key` to show another notebook.

## First paint

### Library pages

The local home route owns `LibraryIndex`, and article pages don't load the card grid. An article's
loader resolves only its own record's saved-image URLs. The library-wide URL index loads only while
preparing a route, not while hydrating an article. Saved images paint before hydration, and a custom
view keeps its image until its live output reports its height.

### Copies of a library article

A copy keeps the recorded sizes of its charts and custom views while the destination sandbox and
the cell's script, HTML and CSS are unchanged. First paint reserves that size instead of a
placeholder. The live frame's drawn height then replaces it. Copy-only layout storage loads with the
editor or the copy action, never with a public reader.

A copy also carries its source's recorded results, with the figure files and pictures they name.
`keepCopiedResults` (`packages/editor/src/lib/carriedResults.ts`) stores them in this browser's
IndexedDB, keyed by the copy's notebook id. The editor opens on them through the reader's
`readRecordedRun`, but only while every cell is as it was copied. A host passes only what readers are
served at the moment of copying. Nothing carried leaves the browser.

### Private browser snapshots

The sidebar and a pending draft can paint from `sessionStorage` snapshots before hydration. The
server and first hydrated render use request data only. A host with private browser data controls
admission through two `NotebookStore` fields:

- `snapshotAdmissionScript`: a self-contained expression returning
  `(notebookId?: string) => boolean`, for the inline painters.
- `readCanPaintSnapshot`: the equivalent callback, for hydrated code.

Painters check admission before reading storage. Storage and page-restoration events revoke a
painted snapshot when admission closes. The host owns identity, item ownership and session proof.
Core has no account policy. Snapshots have per-notebook and per-tab budgets
(`packages/editor/src/lib/draftCells.ts`), and a write never evicts unrelated browser state.

### Early input

Hosts render `EARLY_INPUT_SCRIPT` from `@typerionlabs/ui` in the page head, before their controls.
It captures typing, choices and button presses made before hydration, and the matching controls adopt
them once. Controls disabled at hydration discard captured input. `packages/ui/src/earlyInput.ts`
lists what each control adopts.

## Host extension points

### App and editor

Hosts import `AppProvider` and app chrome from `@typerionlabs/editor/app`. Load `DraftPage` from
`@typerionlabs/editor` only for authoring. It injects the editing reducers into the provider's store
rather than creating another store.

- `editorPlaceKey` on `DraftPage` remembers a draft's scroll place. It is a complete, caller-owned
  `sessionStorage` key namespaced by owner, store and draft. Hosts own its namespace and purge.
  Without it, cell links still work.
- `host.onPageTitleChange(title)` receives the live page title. The host formats and sets document
  metadata. Core adds no suffix.
- `onPreferenceChange` on `AppProvider` reports explicit theme and key-binding edits only, never
  loading, system or cross-tab changes, or `useApp().restorePreferences(snapshot)`.
  `useApp().readPreferences()` returns the page's chosen overrides.

### Sidebar notebook groups

`EditorHost.notebookGroups` supplies separate sidebar lists, each with its own `store` and
`edit(id)` path. Without it, the sidebar shows one **Notebooks** list. `host.store` still receives
New and Open.

A group's optional `initialNotebooks` seeds its list on the server and during hydration, without a
refetch on mount. Pass only rows for the group's current owner and store. An empty-state sentence
appears only after a confirmed empty result.

Give each group an explicit `ownerKey`. When it is defined, the store's `keptListStorageKey` must
hold `{ownerKey, entries}` with that exact key, and another owner's cache never paints. An undefined
`ownerKey` uses the bare-array cache for this browser's own list. Kept entries hold only public
`NotebookSummary` fields, never source or credentials. Scope the store's `readKeptList()` and
asynchronous methods to the same owner.

When a route edits a group other than `host.store`, pass its store:
`<DraftPage id={id} store={group.store} />`. Opening, saving, recovery and draft actions stay in that
store, even when another store has the same id. Changing it opens a new editor.

### Notebook menus

A notebook's sidebar row and its title menu share two slots.

`host.slots.notebookMenuActions(notebook, store, access)` adds actions. `access` is that store's
mounted `DraftActionApi`, or `undefined` when no editor of the notebook is open in this tab. Replace
an open notebook's saved text with `access.replaceSaved`. It goes through the editor and leaves no
stale edit or recovery journal behind. Mark a destructive action `tone: 'danger'`.

An action may return, or resolve to, a short string that shows beside the trigger. Returning
`LINK_COPIED` from `@typerionlabs/ui` shows a copy confirmation on the trigger instead.

`host.slots.notebookMenuNote(notebook, store)` supplies a short heading above the actions.

### Settings

`AppProvider` owns one lazily loaded Settings dialog. Hosts open it with `useApp().openSettings()`,
or link to `#settings/<id>` on any app page. `host.useHash()` must stay reactive alongside
`usePathname()`. Client-side navigation then opens the same section as a direct visit.

Hosts add sections with `host.slots.settings`, or with `host.slots.loadSettings()` when section code
should load only once Settings opens. A section's `render` receives `onClose` and `onNavigate`. Call
`onNavigate` before following a same-tab link. It removes Settings and its phone drawer at once.

### Pages outside the app

Public pages outside `AppProvider` pass `homeHref` to `PageFrame`. They share the app's page bar,
heading layout and theme control without creating notebook storage or an account session. Their
route owns document metadata.

## Design system components

A `ui` component fixes its behavior and takes no prop to switch it. For other behavior, use its
sibling, such as `ChoicePills` or `MultiChoicePills`, or `StatusNotice` or `AlertNotice`. Each
component's props, stories and tests show its contract.

A few rules reach past one component:

- Every text field caller supplies `autoComplete`.
- Inside a composite such as a menu, pick files with `HiddenFileInput`, and open its `inputRef`
  within the menu's native user gesture.
- `COPY_CONFIRMATION_MS` times every copy confirmation, including a host's Share action.
- `Link` and `ButtonLink` add the new-tab arrow and spoken hint themselves. Callers add neither.
- Glyphs live in `glyphs.tsx`, `deferredGlyphs.tsx` and `socialGlyphs.tsx`. Import the last two
  directly, never through `glyphs.tsx`.
- Keep `TabNavigation` mounted across route changes, or its underline can't slide.
