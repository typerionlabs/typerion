# Extending the app

Contributor reference for the behavior of the current implementation. For notebook-writing instructions, start with the [author guide](../packages/library/src/guide/start.md).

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

`LibraryPage.path` accepts the host's header crumb. `PagePath`, exported by both `app` and `reader`,
draws its optional parent link and title in the same form as an account notebook. The title uses the
room left by the bar's controls at every width and ellipsizes only when it cannot fit. A long parent
yields after the title reaches its minimum. Omitting both `href` and `label` draws the title alone.
The local app links to its home page's Articles and Constants sections.
`LibraryIndex` sections accept an optional `id` for those anchors and leave the sticky header clear.
Constants occupy their own catalog section, separate from example notebooks.

`AppShell` owns the sidebar. `PageFrame` owns the page's single main landmark, title and actions.
Hosts can use `barTitle="brand"` with `PageHeading titleVisibility="sidebar"` to move a home page's
lockup into the bar below the sidebar breakpoint, where the sidebar becomes a drawer. There the bar's
lockup sits exactly where the drawer's does, and the heading stays accessible without taking layout
space. At and above the breakpoint the heading shows the lockup and the bar shows none, whether the
sidebar is open or closed. The early drawer's root attribute and hydrated shell's `isDrawerOpen` hide
the bar's lockup while a drawer covers it. `barTitle="hidden"` omits the bar title at every width.
Its optional `modes` supplies Edit and Preview, which join the actions in **More actions** when the
bar narrows. Draft titles keep their start, take the room their text needs up to what the row leaves,
and truncate their end, with the full title on hover.
Its optional `status` sits after the title menu. A draft fills it with whether its edits are saved and
when it was last edited. Below 24 rem of room after the sidebar toggle and bar controls, the whole
settled status leaves layout, including its measuring copy. A failure stays visible and folds to its
short form when its sentence cannot fit, with the full reason on its info button.
The title menu and save line share a compact row. A menu confirmation keeps the save word's origin.
The same action callbacks serve the bar and its folded menu. Hosts extend navigation, settings,
the sidebar corner and front-page content through the existing slots.
An action's optional `onPrepare` loads its surface without opening it. `PageFrame` calls it on pointer
enter, focus, touch start and post-paint idle, and folded menu items prepare on intent too. Hosts can
use `useIntentPreparation` from `ui` for the same scheduling on their own controls.

`EditorHost.paths.about` adds **About** to `CornerMenuItems`, using the shared info glyph.
Hosts without that path show no About item. The local app serves `/about` as a prose-only notebook
in `PageFrame`, without notebook actions. Its Privacy and Terms headings expose stable fragments.
Hosted service policies belong to the extending app, never to this local notebook.

The About notebook and its checked reader build live together in `apps/local/src/about/`.
After changing or formatting its text, regenerate the build with `readNotebookFile`, `buildNotebook`,
`prepareNotebookReader` and `writeReaderBuild`, the same pipeline as library notebooks.
The colocated test checks the rendered policy headings before hydration.

Every idle preparation on a page shares one queue. It starts after the page's `load` event and two
paint frames, then runs one preparation per idle callback (a 1 s timer where the browser has no
`requestIdleCallback`). A preparation that returns its load holds the queue until that load settles,
or for 5 s at most. A page bar's actions pass `first` and run ahead of app-wide preparations. A surface
whose code is too large to fetch on speculation passes `intent` and prepares only on intent. A visitor
whose browser reports Save-Data gets no idle preparation, and intent still prepares. Pair a prepared
surface with `createLazyPart` and `useLazyPart`, not `lazy` and `Suspense`: React reveals suspended
content at most once every 300 ms, which delays even a cached chunk.
`createLazyPart` and `useLazyPart` from `ui` share prepared code without a new Suspense delay on opening.

`AppShell` prepares Settings and Keyboard shortcuts through native dynamic imports on idle after two
paint frames. The corner trigger also prepares them on pointer entry, pointer down and focus, and
the shortcut key starts preparation immediately. An in-flight import keeps the requested open state,
without a Suspense fallback delay. The menu's focus handoff remains separate from code loading.
Preparation failures surface only on an explicit open, so optional code never interrupts the page.
`AppShell.sidebarMount` never schedules this dialog preparation for a published reader's sidebar.

`EditorHost.slots.loadSettings` loads the complete section code, not its request-backed values.
Each section shows cached or default values while refreshing inside its final layout. A host must
reconcile field-level edits against the fresh answer or disable an unconfirmed destructive control.
Ordinary page destinations continue to use TanStack Router's `preloadRoute`, not the dialog loader.

Notebook menu slots can read state outside React, such as a publication ledger. Notify the notebook's
store subscribers when that state changes. Core refreshes the menu's actions, note and deletion text
from those notifications, even when its notebook props stay the same. Opening a menu also reads the
latest state, including changes made while it was closed.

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
Editor-only cell renames, deletions and their pending-run cleanup live in `runCellIdentity.ts`,
outside the reader's shared run store. Result captions remain synchronous in both views.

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

Any host can fill `slots.appAction` with one action of its own that every page bar in the app shows,
just before the theme toggle, so the theme toggle always ends the bar. It looks like the page's other
actions, and `shape: 'icon'` shows it as an icon button beside the toggle. A narrow bar's ⋮ holds it
last, and it counts toward when the bar folds, as the page's own actions do.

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
These extensions are optional. Hosts that omit them keep the existing page and dialog behavior.

`slots.draftNotice` renders a host-owned opening note with `DraftIdentity` props. The host owns its
one-time lifetime and dismissal state. Keep its component type stable across editor updates.

`save()` returns confirmed source and version. After confirmation, `replaceSaved()` pauses autosave
and calls the host's version-checked replacement. It reopens readable canonical source before retiring
the old editor. A failed reopen keeps local edits and recovery journals. Stores implement `readSaved`
without adopting or pruning recovery. Their `save` writes canonical content only. The active editor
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

`NotebookGroup.listFailure(error)` can replace an inline list error with a heading glyph and one
tooltip sentence. The tip opens on hover, keyboard focus or a tap without moving the heading or rows.
Touch headings reserve the 44px trigger height from first paint, so its hit area cannot reach a row.
Failed attempts remain marked during retries and return to the normal glyph after a successful read.
The query keeps its last rows and retries through TanStack Query, including on reconnect and tab return.

A store may supply `readIsCreationPending(id)` while a new notebook awaits confirmation. Notify
`subscribe` when it changes. Omitting this callback means no creation is pending.

The notebook's check line reserves one line before its first result. Its visible sentence keeps one
left edge through pending states, results and changing timing digits. A separate live outcome omits
timings, so routine rechecks with the same outcome stay quiet for screen readers.

An explicit Run announces one polite outcome without moving focus. Progress stays silent.
A single cell speaks a short console result or export value, or counts console lines, exports or table
rows. Long results stay in the named output region after the cell's source. Run all counts the cells
that ran, says whether any failed and names the first failure. A one-cell batch includes its short outcome.
A blocked run announces its type-error count, including on repeated presses. A control change speaks
its settled readout, including one updated without rerunning its cell. Automatic runs stay silent,
including failures. Rapid changes coalesce, and later background updates stay quiet until the next
interaction.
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
