# Notebook versions

A version keeps a whole notebook's source text for History, separate from cell undo and the opaque
concurrency token returned by `save`. Versions follow store admission order, not the page's clock.
Each has an id, capture time, reason and optional opaque origin and display label. A reverted head records the id it
copied in `revertedFrom`. This is lineage, not a live reference: thinning may remove that source,
including during the same revert.

## Capture

A changed save captures the stored predecessor, not the incoming text, when capture is due.
The first changed save captures that predecessor. Later automatic captures are at least
`AUTOMATIC_VERSION_INTERVAL_MS` apart, currently ten minutes. A negative elapsed interval counts
as passed. The incoming source remains the current draft rather than becoming a second capture.
Capture uses source already available to the save and never serializes on a keypress.

For `save`, `automatic`, `conflict` and `other-writer` all capture the stored predecessor.
The latter two bypass the interval, including for a writer without an open page.
For standalone `capture`, every reason captures exactly the supplied `text`.
Keep mine uses `save` with `conflict`. Take theirs and guarded replacement capture this page's source
with `conflict` for unsaved edits or `other-writer` for saved source.
Following another writer captures the saved source this page replaces.
Identical consecutive captured text never creates another entry.

Hosts can compare `{text, contentIdentity?}` with `checkIsSameVersionContent`. The optional identity
includes content outside the text, such as input files. Both text and identity must match.
`checkShouldCaptureVersion` accepts the same optional identity on its input and `last`.
Callers omitting both identities keep text-only equality.

Revert checks the save token, captures the current stored source as `before-revert` when it differs
from the latest entry, then captures the selected source as `revert` and installs it as the draft.
Both captures and the draft update commit in one transaction. Callers save live edits before reverting.
The History row's Restored marker identifies that new `revert` capture, not its source or the current
draft. Several retained rows can therefore carry it.

## Storage and limits

Keep at most a store's limit: the newest eight, the oldest and the newest own-work version, if one exists.
`thinNotebookVersions(versions, {limit})` accepts a store-supplied cap. Omission keeps the
`MAX_NOTEBOOK_VERSIONS = 25` policy, which a host's server history uses. The limit must be a safe integer
of at least ten, enough for the dense tail and both pins. `createBrowserStore({versionLimit})` accepts the
same limit and defaults to `BROWSER_NOTEBOOK_VERSIONS = 50`, so every browser-stored notebook keeps 50.
The browser prepares its thinning policy before opening a history write transaction, not during ordinary reading.

Choose the newest remaining representative per UTC hour in the last day, day in the last week, or
Monday-based week beyond that, reserving up to four daily and four weekly slots within the supplied cap.
Fill unused slots with the newest remaining versions and thin quietly on every capture, including revert.
Thinning at 50 and then at 25 selects the same metadata as thinning directly at 25.
Consecutive identical capture suppression and the ten-minute cadence do not change with the cap.

Own work describes the captured source, not the writer replacing it.
The store records `isOwnWork` on metadata and tracks it on the saved draft.
Ordinary and Keep mine saves mark incoming source as own work, while `other-writer` saves and
restored copies do not.
An `automatic`, `before-revert`, `conflict` or `other-writer` save capture inherits the stored
predecessor's provenance, so the first outside save protects this page's former work without
pinning each later outside state.
Standalone captures preserve supplied page source and count as own work, except `revert`.
Restoring outside source leaves the existing own-work pin in place.
A newer own-work capture moves the pin.
For older metadata without the field, only `automatic` and `before-revert` count as own work.

The browser database upgrades from schema 1 to schema 2 without rewriting existing drafts.
New code always reads old data, but an older build cannot open an upgraded database.
The `versions` object store keeps metadata and source in separate notebook-scoped key ranges.
Listing uses one bounded metadata read for the store's retained versions, without source reads.
Reading a version loads its source on demand.
Removing a notebook removes its entries in the same transaction.

## Failure contract

Normal saves attempt draft and capture writes together. If capture fails, the browser store retries
only the draft write with the original concurrency token. A successful fallback returns
`{kind: 'saved', version, versionCaptureError}`. The failed transaction adds no history.
A concurrent save can make the fallback conflict instead. Never retry a confirmed draft for this warning.

The editor reports capture warnings through its existing console warning, without changing save
messages or adding reader-facing text. Following another writer uses that same warning path and
still installs the saved source. A guarded replacement refuses to discard unsaved page source when
its protective capture fails.

Every versions operation returns an expected storage refusal as `{kind: 'refused', message}`.
`list` and `read` wrap successful values in `{kind: 'ok', value}`.
`capture` returns `NotebookCaptureAnswer`, with `captured`, `conflict` or `refused`.
`revert` returns `SaveAnswer`. Refused captures and reverts change neither draft nor history.

Open connections close on `versionchange`. Their active operation uses the existing `StoreRefusal`
path with the existing browser-storage refusal message. `VersionError` uses that same path, which
the page already renders as an opening error or a failed save in `SaveStatus`.
Recovery journals still keep pending edits best-effort. No database downgrade or draft deletion occurs.
Browser quota, profile isolation, cleared site data and eviction still limit recovery.

`NotebookStore.versions` remains optional for existing hosts. Hosts implementing it apply the pure
capture and thinning policies at their authoritative write, and wrappers forward the fourth `save`
argument. These operations retain authored source, not execution memory or archived rendered results.

`@typerionlabs/editor/versions` exports `thinNotebookVersions`, `MAX_NOTEBOOK_VERSIONS`, `BROWSER_NOTEBOOK_VERSIONS`,
`checkShouldCaptureVersion`, `checkHasCaptureIntervalPassed`, `AUTOMATIC_VERSION_INTERVAL_MS`,
`checkIsSameVersionContent` and `computeNotebookHistoryDigest`, with the history types.
This entry has no runtime React or browser imports, so a host can apply the same policy at a server write.

## Verified transfer

The browser store implements optional `versions.export(id)`. It reads the canonical draft token,
source, history token and every retained version's metadata and source in one IndexedDB transaction.
It returns `ok(undefined)` for a missing draft and refuses a retained version with missing source.
It neither adopts nor removes recovery journals.

`NotebookHistoryBundle` contains `notebookId`, `version`, `text`, `historyToken`, ordered `versions`
and `digest`. Each `NotebookHistoryEntry` contains `version` metadata and `text`.
After the snapshot commits, `computeNotebookHistoryDigest` hashes its canonical tuple with SHA-256.
The digest covers both tokens, the notebook id, current source, admission order, all metadata and
historical source. It is an integrity check, not permission to read or remove anything.

A host must verify its destination's retained metadata, source and required file bytes before
removing the browser copy. Pass both `over: bundle.version` and `historyOver: bundle.historyToken`
to `remove`. The browser compares both supplied tokens and deletes draft and history in one
transaction. A mismatch returns `changed` with the current draft token and removes nothing,
including when only history changed. The history token is opaque and needs no database upgrade.
Wrappers must forward both fences and fence the optional export operation with their own authority.

## History-only erasure

The native browser store supplies optional
`versions.clear(scope: string | readonly string[]): Promise<NotebookVersionAnswer<void>>`.
One id clears one notebook's history. An array clears the complete supplied set atomically.
A host resolves its own tags to ids under its existing mutation locks. Core reads no host tags.
The erasure implementation, `browserHistoryClear.ts`, loads only when clear is called.

Clear deletes all metadata and source records for those ids, leaving drafts, saved tokens, recovery
journals and unrelated history unchanged. It also writes content-free, durable seals outside the
notebook source ranges in the same transaction. A delayed capture or a stale store instance cannot
recreate erased history, including after reopening the database. The seal is permanent for that backing
id. Use a new id for new history. This is a retirement primitive, not a History menu action.

A failed clear rolls back the whole set, including seals. Later saves can still keep current source
through the existing draft-only fallback, with `versionCaptureError`, but cannot retain new history
for a sealed id. A stronger source-retirement policy must separately remove the draft and journals.
Hosts still fence outstanding read and export answers against their own authority.

Optional `versions.subscribeUnavailable(id, listener)` returns an unsubscribe function. The listener
receives a refusal message when access is revoked. Native clear notifies notebook-scoped subscribers
after commit through a browser channel. A mounted consumer must cancel pending source reads and
discard cached and parsed preview source, not just refresh the metadata list. Disk erasure alone does
not remove an already parsed preview.

## History view

Stores with `versions` get a labelled History control beside the notebook's other tools.
`DraftPage` starts `open` and the bounded metadata list together. An unknown opening waits for both.
A newly created notebook keeps its already known editor while only History waits for the list.
Stores without the capability have no History control.
An optional `NotebookOpening.versions` supplies initial metadata from the opening snapshot, so History
can open filled while a separate list request is pending. A host should share the initial opening/list
request, then use list for later refreshes.
The History glyph's `@typerionlabs/ui/history-glyph` entry keeps it out of the reader's static imports.

History uses the existing right panel and its phone sheet. Rows use `ui`'s menu-item recipe with
`row.block` padding and the sidebar's row gap. Their backgrounds bleed like `DisclosureRow`, keeping
text aligned with the panel heading. Rows grow around the tight two-line content and stay at least
44 px high. They scroll independently of the heading and footer. Each visit freezes the visible rows and their relative times, so a save
cannot move a row under a pointer. Save notifications refresh the cached list for the next visit.
Dates and exact-time tooltips use `Intl` in the browser's locale and time zone.
The notebook-scoped panel stays mounted while a replacement prepares and opens its next editor.

`NotebookVersion.displayLabel` is escaped text, truncated in the existing second line. A version
explicitly marked `isOwnWork` falls back to “You”. Otherwise `historyVersionFallbackLabel` can supply
the host's place name. When that name repeats the marker, the composed row name includes it only once.
`DraftSlots.historyVersionMarker` receives `{draft: DraftIdentity, versionId: string | undefined}`.
The undefined id means Current draft. Its component supplies inline text and its accessible
description, or returns nothing. Core renders it in the same second line without changing row height.
Row names compose the existing text in reading order, including the actor and marker when present.
Retained names begin with “Version,” and Current draft includes its marker. Markers retain their
own fuller descriptions.

Selecting a version previews its source inside the panel without changing or running the live draft.
Revert saves held edits first, then uses the store's atomic revert through guarded replacement.
The new head and the replaced draft appear at the top, so reverting again can recover either state.
Closing History returns to the draft.
