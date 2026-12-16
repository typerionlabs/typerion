# Extending the app

Contributor reference for how another app builds on core. For notebook-writing instructions, start with the [author guide](../packages/library/src/guide/start.md).

Core never knows who extends it. An app, called the host, passes an `EditorHost` to the editor and fills the extension points core defines. The local app in `apps/local` is the reference host: it uses the same points as any other app.

| Piece                      | What the host supplies                                                                    |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| `EditorHost`               | Its stores, paths, router hooks, a script renderer and the sandbox origin for each draft. |
| Store                      | Reading, saving and creating notebooks, plus availability changes through `subscribe`.    |
| Slots                      | Optional actions, panels, menus, notes and settings that core places in its own pages.    |
| `AppShell` and `PageFrame` | Nothing to build. Core draws the sidebar, page bar and page body. The host passes props.  |
| Shared runtime files       | An optional origin that serves Pyodide and webR data files to every notebook.             |

Every slot and optional callback can be left out. A host that omits one keeps core's default page and dialog behavior.

## Editor hosts

`EditorHost` supplies a reactive `usePathname` and a `Script` component that renders trusted core bootstrap scripts. The local app connects them to its router and `ScriptOnce`.

`sandboxOrigin(notebookId, store)` receives the draft's selected store. A host with more than one store must use both arguments to give notebooks with the same ID in different stores separate origins. A host with one store may pass a one-argument function. The runtime frame and the Edit and Preview view frames share the chosen origin.

Route changes close the phone drawer without changing the saved desktop choice. An import that finishes after navigation never takes over the new page.

The local app reloads once when a deploy removes a module that a route or its loader needs. Loader failures share TanStack Router's session guard with lazy components. A failed guard or an already spent reload leaves the page error visible. A load cancelled while leaving a page never pulls the reader back.

## Stores

A store reads, saves and creates notebooks.

- **Saving.** `save()` writes canonical content only and returns the confirmed source and version. `readSaved` reads without adopting or pruning recovery journals. The active editor owns journal rebasing and cleanup.
- **Replacing.** After a confirmed save, `replaceSaved()` pauses autosave and calls the host's version-checked replacement. It reopens the readable canonical source before retiring the old editor. If the reopen fails, local edits and recovery journals stay.
- **Refusing creation.** `readCreationRefusal()` returns the current reason to refuse New or Open, or `undefined` to allow an attempt. A known reason shows before New or the sidebar's Open is pressed, as one explanation shared by both controls. Both stay keyboard-focusable and expose the unavailable state and its reason, on touch too. On home, a known refusal disables the file field and shows the reason. Core checks again before opening the sidebar picker, reading a chosen file and creating its notebook. `store.create` still enforces the host's authoritative limits.
- **Pending creation.** `readIsCreationPending(id)` reports a new notebook that awaits confirmation. Leaving it out means no creation is pending.
- **Changes.** Call `store.subscribe` listeners when availability, a refusal reason or a pending creation changes. Clearing a refusal reason enables the controls again.

Lists, pending imports, open editors and their saves stay bound to the store that owns them when a host changes stores.

### Lists and loading

App lists draw cached rows while they refresh and keep them beside a refresh error. A known-empty local list shows the empty state at once. An uncached remote list shows delayed skeleton rows.

`NotebookGroup.listFailure(error)` can replace an inline list error with a heading glyph and a one-sentence tooltip. The tooltip opens on hover, keyboard focus or a tap without moving the heading or rows. Touch headings reserve the 44 px trigger height from first paint. The hit area never reaches a row. Failed attempts stay marked during retries and return to the normal glyph after a successful read. The query keeps its last rows and retries through TanStack Query, including on reconnect and when the tab returns.

Opening a draft keeps its listed title in the page bar and heading. Known cells paint from this tab's snapshot while fresh data opens. Unknown bodies show placeholder blocks until their cells mount.

## Slots

Hosts extend page bars, drafts, navigation, settings, the sidebar corner and front-page content through slots.

### App and draft actions

`slots.appAction` adds one action to every page bar in the app, just before the theme toggle. The toggle always ends the bar. It looks like the page's other actions, and `shape: 'icon'` shows it as an icon button beside the toggle. In a narrow bar's ⋮ menu it comes last, and it counts toward when the bar folds.

`slots.draftAction` and `slots.draftPanel` add an action and a panel to a draft's page. The action uses the existing bar and folded menu, and its `togglePanel` callback opens or closes the panel. The panel stays mounted while closed and keeps working. It owns its responsive layout and focus.

- `DraftActionApi` reads the current notebook on demand, outside render, and reports check and run readiness. `runAll()` waits for admission, not completion.
- `focusTitle()` reveals Edit when the title is in Preview, then focuses the title without selecting text or closing a host panel.
- `DraftPanelProps.onOpen()` lets a mounted, closed panel ask to open, including after an asynchronous result. `onClose()` uses the same page-owned panel state.

### Draft notes

`slots.draftNotFound` replaces only a missing draft's body, not loading or read errors. It receives `DraftIdentity`, with the notebook ID and the actual selected store, which may differ from `host.store`.

`slots.draftNotice` renders a host's opening note with `DraftIdentity` props. The host owns its one-time lifetime and dismissal state. Keep its component type stable across editor updates.

### Notebook menus

Notebook menu slots can read state outside React, such as a host's publishing state. Notify the notebook store's subscribers when that state changes. Core then refreshes the menu's actions, note and deletion text, even when the notebook props stay the same. Opening a menu also reads the latest state.

### Settings

`EditorHost.slots.loadSettings` loads the complete section code, not its request-backed values. Each section shows cached or default values while it refreshes inside its final layout. A host must reconcile field-level edits against the fresh answer, or disable a destructive control until the answer confirms it. Ordinary page destinations use TanStack Router's `preloadRoute`, not this loader.

### About

`EditorHost.paths.about` adds **About** to `CornerMenuItems` with the shared info glyph. A host without that path shows no About item.

The local app serves `/about` as a prose-only notebook in `PageFrame`, without notebook actions. Its Privacy and Terms headings have stable fragments. An extending app's own policies belong to that app, never to this notebook. The notebook and its checked reader build live in `apps/local/src/about/`. After changing or formatting its text, regenerate the build with `readNotebookFile`, `buildNotebook`, `prepareNotebookReader` and `writeReaderBuild`, the same pipeline as library notebooks. Its colocated test checks the rendered policy headings before hydration.

## Page frame

`AppShell` owns the sidebar. `PageFrame` owns the page's single main landmark, its title and its actions.

### Bar title

`barTitle="brand"` with `PageHeading titleVisibility="sidebar"` moves a home page's lockup into the bar below the sidebar breakpoint, where the sidebar becomes a drawer. There the bar's lockup sits exactly where the drawer's does, and the heading stays accessible without taking layout space. At and above the breakpoint the heading shows the lockup and the bar shows none, with the sidebar open or closed. The bar's lockup stays painted while a drawer slides over it. `barTitle="hidden"` omits the bar title at every width.

### Bar contents

- **Modes.** The optional `modes` supplies Edit and Preview. They join the actions in **More actions** when the bar narrows.
- **Draft title.** It keeps its start, takes the room its text needs up to what the row leaves, and truncates its end, with the full title on hover.
- **Status.** The optional `status` sits after the title menu. A draft fills it with whether its edits are saved and when it was last edited. The title menu and save line share a compact row, and a menu confirmation keeps the save word's origin. With less than 24 rem of room after the sidebar toggle and bar controls, a settled status leaves layout, including its measuring copy. A failure stays visible and folds to its short form when its sentence can't fit, with the full reason on its info button.
- **Actions.** The same callbacks serve the bar and its folded menu. An action's optional `onPrepare` loads its surface without opening it (see [Preparing code ahead of use](#preparing-code-ahead-of-use)).

### Library pages

`LibraryPage.path` takes the host's header crumb. `PagePath`, exported by both `app` and `reader`, draws an optional parent link and the title in the same form as a host's notebook page. The title uses the room the bar's controls leave at every width and ellipsizes only when it can't fit. A long parent yields once the title reaches its minimum. Omitting both `href` and `label` draws the title alone.

`LibraryIndex` sections take an optional `id` for anchors and leave the sticky header clear. The local app links to its home page's Articles and Constants sections. Constants have their own catalog section, separate from example notebooks.

`LibraryPage.captureCopyTarget` optionally captures a `LibraryCopyTarget` synchronously for each **Edit a copy**, before the lazy parser loads. The target supplies only a creation store and `navigateToCopy(id)`. Without it, the copy uses the current host store, edit path and navigation. Creation and navigation failures show the existing copy error.

### Listings and cards

Notebook listings share the design system's `pageBody` frame: a centered 1200 px maximum, 16 px side padding, 32 px above the heading (20 px on phones) and 24 px between sections. `PageFrame` uses it directly. Public hosts use the same recipe and `PageHeading` from the reader entry, with `layout="listing"` and `ledeWidth="full"`. Listing titles reserve the same 44 px row with or without a brand mark.

`Card` and `CardGrid` serve every notebook listing. The grid has two columns only when each can be at least 352 px wide, with a 12 px gap. Cards reserve their preview's aspect ratio, wrapped title and clamped description from their opening attributes. A partial HTML stream can't resize them before their children arrive.

### Reading column

In read mode, prose, standalone and table controls, and small tables start at the left edge of the centered 704 px reading column. A table wider than that column grows symmetrically up to the visual column, then scrolls inside its own box. Figures keep the centered visual column. An article's title shares the reading column. A draft's title stays at the page edge in Edit and Preview. Edit mode keeps its split source and output layout.

`PageHeading` caps reader descriptions at the font-independent `readableColumn` measure, aligned with the prose. Descriptions fill each line before breaking. Draft descriptions use the full page width in Edit, Preview and their pending form. The heading doesn't move when modes switch or the page hydrates. Listing pages use `ledeWidth="full"` to fill their card column.

## Deferred reader shell

`DeferredShell` from `@typerionlabs/editor/reader` reserves the shell and its opener in server markup, for a published reader page. The host puts `READER_SHELL_HEAD_SCRIPT` in its document head, passes `DeferredSidebarProps` to `AppShell.sidebarMount`, and supplies its script renderer through `Script`, as it does for `AppShell`. The sidebar mounts into the reserved navigation landmark. Opening it never remounts the reader or its running cells.

Its `Sidebar` prepares on opener intent or post-paint idle, including the host's notebook queries. While the host is unavailable:

- Actions, the group heading, notebook rows and the corner show inert skeletons in their final layout boxes.
- The group heading stays unknown until the host supplies its label and icon. Every heading row reserves the info control's height, even without that control.
- The real brand and a working close control stay visible, with a spoken loading status. The close control keeps keyboard focus when the contents arrive.

Once the host is ready, actions work even while an uncached notebook list still loads.

An early phone drawer stays visible until the native drawer finishes entering, including when React replays hydration effects. Controls keep their tap positions and keyboard focus through the handoff, even as startup readiness changes their accessible names.

## Preparing code ahead of use

Core loads optional surfaces, such as dialogs and panels, before the reader opens them.

- **On intent.** `PageFrame` calls an action's `onPrepare` on pointer enter, focus and touch start, and again on idle. Folded menu items prepare on intent too. Hosts can use `useIntentPreparation` from `ui` for the same scheduling on their own controls.
- **On idle.** Every idle preparation on a page shares one queue. It starts after the page's `load` event and two paint frames, then runs one preparation per idle callback, or per 1 s timer where the browser has no `requestIdleCallback`. A preparation that returns its load holds the queue until that load settles, for 5 s at most. A page bar's actions pass `first` and run ahead of app-wide preparations. A surface whose code is too large to fetch on speculation passes `intent` and prepares only on intent. A browser that reports Save-Data gets no idle preparation, but intent still prepares.
- **Opening.** Pair a prepared surface with `createLazyPart` and `useLazyPart` from `ui`, not `lazy` and `Suspense`. React reveals suspended content at most once every 300 ms, which delays even a cached chunk.

`AppShell` prepares Settings and Keyboard shortcuts this way, through native dynamic imports. The corner trigger prepares them on pointer entry, pointer down and focus, and the shortcut key starts preparation at once. An import in flight keeps the requested open state, without a Suspense fallback. Focus handoff from the menu is separate from code loading. Preparation failures surface only on an explicit open. A published reader's sidebar, mounted through `AppShell.sidebarMount`, never schedules this preparation.

Reader cells load value inspection only when they have exports to show. Open rows stay with the cell output and survive the inspector loading. Editor-only cell renames, deletions and their pending-run cleanup live in `runCellIdentity.ts`, outside the reader's shared run store. Result captions stay synchronous in both views.

## Panels, sheets and focus

`SidePanel` pushes the page over while the remaining column can still split its cells. Below that, it covers the page under the bar, with the same border and layer and no shadow or scrim. An open docked sidebar makes covering start sooner. Below 40 rem (640 px) the panel is always a sheet, whatever the sidebar does. The panel keeps its original opener across layout changes.

Focus follows these rules:

- Pushing and covering panels focus their heading on opening. Tab then reaches the persistent Close control even while their content loads. Sheets and dialogs focus their first available control. Confirmations start on Cancel.
- A closing sheet returns focus after the overlay leaves the document. A pushing or covering panel returns focus as it closes, unless the reader moved focus elsewhere.
- Focus rings also show for native script-restored focus, including the return to an overlay's opener.
- A focused control's name tooltip dismisses with its enclosing overlay on the same Escape press.

`Sheet`'s optional `onExited` runs once per close, after the overlay is removed, including with reduced motion. Unmounting an open sheet or widening it into a panel doesn't report a close. While a sheet slides in, a scroll no reader started, such as focus or `scrollIntoView`, neither closes it nor leaves it short of its edge. A swipe, a wheel, Escape, a press outside and a close button still close it.

## Control states and icons

A control keeps its active look while an anchored menu or popover is open, on touch screens too. Other modal triggers return to rest.

- **State tokens.** `hoverTint`, `activeTint`, `activeHoverTint` and `pressedTint` layer over a control's own fill at 7%, 12%, 18% and 24%. Filled controls use the `filled*Tint` tokens at 15%, 30%, 45% and 60%. Both mix toward the scheme's text ink and keep label contrast at every step. Colored plain labels use full text ink on stronger layers.
- **Forced colors.** Controls use system colors with dotted, dashed or solid contours. Keyboard focus keeps its solid outer ring.
- **ARIA states.** Right-side panel toggles use `aria-pressed`. Host panel triggers use `aria-expanded` and the shared selected look. An open host panel isn't a toggled setting. The left sidebar uses `aria-expanded` without a lasting active look, and its tooltip says Show sidebar or Hide sidebar with Mod+B. The early markup and hydrated controls keep the visible action's name. `PageAction.isPressed` and `PageAction.isExpanded` carry these states to the shared button recipe.
- **Menu icons.** Within a menu, every item leads with an icon or none does. Cell-menu movement and read-mode choices use the same Nucleo Sharp family, size and stroke as the other actions. Leading glyphs, brand glyphs included, keep the row's ink. Trailing icons use `text.muted` at rest and the row's ink on hover or focus. More contrast and forced colors keep the row's ink at rest too. Sidebar collapse and row-menu controls follow the same muted-at-rest rule without changing their visibility or touch targets. The sidebar header brightens on keyboard focus only, not on pointer focus during the drawer handoff.

## Announcements

Core speaks outcomes, not progress, and never moves focus to announce.

- **Check line.** It reserves one line before its first result. Its visible sentence keeps one left edge through pending states, results and changing timing digits. A separate live outcome omits timings. Routine rechecks with the same outcome stay quiet.
- **Run.** An explicit Run announces one polite outcome. A single cell speaks a short console result or export value, or counts console lines, exports or table rows. Long results stay in the named output region after the cell's source. Run all counts the cells that ran, says whether any failed and names the first failure. A one-cell batch includes its short outcome. A blocked run announces its type-error count, on repeated presses too.
- **Controls.** A control change speaks its settled readout, including one updated without rerunning its cell. Rapid changes coalesce, and later background updates stay quiet until the next interaction.
- **Quiet cases.** Automatic runs stay silent, failures included. Refusal reasons stay in a named note in the cell, and runtime errors in a named error group, without another announcement. Both stay readable in a text cell's prose and editing modes. Data work coalesced with a refused cell run announces only new failures, not a second success.
- **Deleting a cell.** The first press announces “Press again to delete.” once and keeps the menu open with “Confirm delete” as its visible action. Leaving an armed delete with Escape, an outside click, or moving the pointer or focus away announces “Delete canceled.” once. Completing the deletion, closing an unarmed menu and letting the confirmation expire stay quiet.

### Figure names

Figures expose their cell name and the drawing's accessible name outside the sandbox. The notebook format has no figure-description field. Core takes a name from the drawing:

- Authored chart descriptions, Plotly alt text and SVG descriptions come first.
- Otherwise charts use their titles, axes and mark kinds. A chart with data points to Show data.
- Views name their canvas, SVG or image. Diagrams name their kind unless Mermaid supplies accessible words.

A figure replaces its loading name with its drawn description and speaks that description once. Resize reports, reactive redraws and remounting the same result in Preview don't repeat it. Loading and failed figures have words without changing their visible layout.

## Shared runtime files

Browsers key their HTTP cache by site. A notebook on its own sandbox origin would download Pyodide and webR again. `EditorHost.runtimeFilesOrigin` names one origin that serves their pinned data files to every notebook. Without it, every file comes from its CDN, with no extra frame, message or wait. The local app reads the origin from `VITE_RUNTIME_FILES_ORIGIN`.

To turn it on, a host serves on that origin:

- `RUNTIME_FILES_PAGE_PATH` from `RUNTIME_FILES_DIR`, both exported by `@typerionlabs/runtime/runtime-files`. Fill its config tag with `fillSandboxConfig`, and send the `Content-Security-Policy` that `computeSandboxPolicy` gives for its path, naming the app origins.
- The page's built script, from the same folder.
- Each entry of `RUNTIME_FILES` at its `servedPath`, such as `/webr/0.6.0/R.wasm`, downloaded from its `url` and checked with `checkHasPinnedHash`. Each path names one release and can be served with `Cache-Control: public, max-age=31536000, immutable`.

The app frames the page, hidden, only when a notebook first starts Python or R, and hands each notebook's runtime a port to it. Both ends check each file's hash, and each runtime Worker keeps its own copy in Cache Storage. If the page fails to load or can't give a file, the runtime fetches that file from its CDN and logs a warning to the console.
