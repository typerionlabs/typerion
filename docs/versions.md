# Notebook versions

## Overview

A version is a whole notebook's source text, kept for the History panel. It is separate from cell
undo and from the opaque concurrency token that `save` returns. Versions hold authored source only,
not execution memory or rendered results.

A store opts in through the optional `NotebookStore.versions` capability. The browser store
implements it in IndexedDB. Saves capture versions by a pure policy, and thinning keeps a bounded,
spread-out set per notebook. Both live in `@typerionlabs/editor/versions`, which a host can also run
at a server write.

Each version has an id, a capture time, a reason (`automatic`, `before-revert`, `revert`, `conflict`
or `other-writer`), and an optional opaque `origin` and `displayLabel`. Versions follow store
admission order, not the page's clock. A restored head records the id it copied in `revertedFrom`.
This is lineage, not a live reference: thinning may remove that source, even during the same revert.

## Capture

### Automatic captures on save

A changed save captures the stored predecessor, not the incoming text, when capture is due. The
incoming text stays the current draft. The first changed save always captures. Later `automatic`
captures are at least `AUTOMATIC_VERSION_INTERVAL_MS` (ten minutes) apart. A negative elapsed
interval counts as passed. Capture uses source the save already has and never serializes on a
keypress.

`save` takes an optional fourth argument with its capture reason:

- `automatic` follows the interval.
- `conflict` and `other-writer` bypass it, even for a writer without an open page.

All three capture the stored predecessor. Identical consecutive text never creates another entry.

### Explicit captures

A standalone `capture` keeps exactly the supplied `text`, for every reason. It leaves the draft and
its token unchanged, and a stale `over` writes nothing. It answers `NotebookCaptureAnswer`:
`captured`, `conflict` or `refused`.

How the editor captures when another writer is involved:

- **Keep mine** calls `save` with `conflict`.
- **Take theirs** and guarded replacement capture this page's source, with `conflict` for unsaved
  edits or `other-writer` for saved source.
- **Following another writer** captures the saved source this page replaces.

### Comparing content

`checkIsSameVersionContent` compares `{text, contentIdentity?}`. The optional identity covers
content outside the text, such as input files. Both text and identity must match.
`checkShouldCaptureVersion` takes the same optional identity on its input and on `last`. Callers
that omit both identities compare text only.

### Restore

The store's `revert` checks the save token, then:

1. Captures the current stored source as `before-revert`, when it differs from the latest entry.
2. Captures the selected source as `revert` and installs it as the draft.

Both captures and the draft update commit in one transaction. Callers save live edits before
reverting.

## Own work

Own work describes the captured source, not the writer replacing it. The store records `isOwnWork`
on version metadata and tracks it on the saved draft. Retention always keeps the newest own-work
version.

- Ordinary and Keep mine saves mark incoming source as own work. `other-writer` saves and restored
  copies don't.
- A capture during `save` (`automatic`, `conflict` or `other-writer`) and the `before-revert`
  capture inherit the stored predecessor's provenance. The first outside save protects this page's
  former work without pinning each later outside state.
- Standalone captures keep supplied page source and count as own work, except `revert`.
- Restoring outside source leaves the existing own-work pin in place. A newer own-work capture moves
  the pin.
- Older metadata without the field counts only `automatic` and `before-revert` as own work.

## Retention

A store keeps at most its limit: the newest eight, the oldest, and the newest own-work version if
one exists. The rest of the limit goes to representatives:

- The newest remaining version per UTC hour in the last day.
- Per day in the last week, up to four slots.
- Per Monday-based week beyond that, up to four slots.

Unused slots go to the newest remaining versions. Thinning runs quietly on every capture, including
a restore. Thinning at 50 and then at 25 selects the same versions as thinning directly at 25. The
limit doesn't change identical-text suppression or the capture interval.

`thinNotebookVersions(versions, {limit})` takes a store-supplied cap. The default is
`MAX_NOTEBOOK_VERSIONS` (25), which a host's server history uses. The limit must be a safe integer
of at least ten, enough for the dense tail and both pins. `createBrowserStore({versionLimit})` takes
the same limit and defaults to `BROWSER_NOTEBOOK_VERSIONS` (50).

## Browser storage

The browser database is at schema 2. The upgrade from schema 1 rewrites no existing drafts. New code
reads old data, but an older build can't open an upgraded database.

The `versions` object store keeps metadata and source in separate notebook-scoped key ranges.
Listing uses one bounded metadata read, without reading source. Reading a version loads its source
on demand. Removing a notebook removes its entries in the same transaction. The browser prepares its
thinning policy before opening a history write transaction, not during ordinary reads.

## Store contract

`NotebookStore.versions` is optional. Stores without it get no History control. A host implementing
it applies the pure capture and thinning policies at its authoritative write. A wrapper around a
versions-capable store forwards the fourth `save` argument.

`@typerionlabs/editor/versions` exports the policy: `thinNotebookVersions`, `MAX_NOTEBOOK_VERSIONS`,
`BROWSER_NOTEBOOK_VERSIONS`, `checkShouldCaptureVersion`, `checkHasCaptureIntervalPassed`,
`AUTOMATIC_VERSION_INTERVAL_MS`, `checkIsSameVersionContent` and `computeNotebookHistoryDigest`,
with the history types. The entry has no runtime React or browser imports.

### Answers

Every versions operation returns an expected storage refusal as `{kind: 'refused', message}`. `list`
and `read` wrap success in `{kind: 'ok', value}`. `list` returns metadata oldest first. `capture`
returns `NotebookCaptureAnswer`. `revert` returns `SaveAnswer`. A refused capture or revert changes
neither draft nor history.

### Capture failures

A normal save writes the draft and the capture together. If the capture fails, the browser store
retries only the draft write, with the original concurrency token. A successful retry returns
`{kind: 'saved', version, versionCaptureError}`, and the failed transaction adds no history. A
concurrent save can make the retry conflict instead. Never retry a confirmed draft because of this
warning.

The editor reports capture warnings through its console warning, with no change to save messages.
Following another writer uses the same warning path and still installs the saved source. A guarded
replacement refuses to discard unsaved page source when its protective capture fails.

### Database errors

Open connections close on `versionchange`. Their active operation fails through the `StoreRefusal`
path, with the browser-storage refusal message. `VersionError` takes the same path, which the page
renders as an opening error or a failed save in `SaveStatus`. Recovery journals still keep pending
edits on a best-effort basis. Nothing downgrades the database or deletes drafts. Browser quota,
profile isolation, cleared site data and eviction still limit recovery.

## Verified transfer

A host moving a notebook out of the browser, for example to its own server, uses the optional
`versions.export(id)` and a fenced `remove`.

`export` reads the canonical draft token, source, history token, and every retained version's
metadata and source in one IndexedDB transaction. It returns `ok(undefined)` for a missing draft and
refuses when a retained version's source is missing. It neither adopts nor removes recovery
journals.

The result is a `NotebookHistoryBundle`: `notebookId`, `version`, `text`, `historyToken`, ordered
`versions` and `digest`. Each `NotebookHistoryEntry` holds `version` metadata and `text`. After the
snapshot commits, `computeNotebookHistoryDigest` hashes its canonical tuple with SHA-256. The digest
covers both tokens, the notebook id, current source, admission order, all metadata and historical
source. It is an integrity check, not permission to read or remove anything.

Before removing the browser copy, the host verifies its destination's retained metadata, source and
required file bytes. It then passes both `over: bundle.version` and `historyOver:
bundle.historyToken` to `remove`. The browser compares both tokens and deletes draft and history in
one transaction. A mismatch, including a history-only change, returns `changed` with the current
draft token and removes nothing. The history token is opaque and needs no database upgrade. A store
unable to enforce a supplied fence refuses it with a `StoreRefusal`. Wrappers forward both fences
and fence the optional export with their own authority.

## History-only erasure

The browser store supplies the optional `versions.clear(scope: string | readonly string[]):
Promise<NotebookVersionAnswer<void>>`. One id clears one notebook's history. An array clears the
whole set atomically. A host resolves its own tags to ids under its mutation locks. Core reads no
host tags. The implementation, `browserHistoryClear.ts`, loads only when `clear` is called.

`clear` deletes all metadata and source records for those ids. Drafts, saved tokens, recovery
journals and unrelated history stay. In the same transaction it writes content-free, durable seals
outside the notebook source ranges. A delayed capture or a stale store instance can't recreate
erased history, even after the database reopens. The seal is permanent for that id. Use a new id for
new history. This is a retirement primitive, not a History menu action.

A failed `clear` rolls back the whole set, seals included. Later saves of a sealed id still keep
current source through the draft-only retry, with `versionCaptureError`, but retain no new history.
Removing the draft and journals too is a separate step. Hosts still fence outstanding read and
export answers against their own authority.

The optional `versions.subscribeUnavailable(id, listener)` returns an unsubscribe function. The
listener receives a refusal message when access is revoked. The browser's `clear` notifies a
notebook's subscribers after commit through a browser channel. A mounted consumer then cancels
pending source reads and discards cached and parsed preview source, not just the metadata list.
Erasing the disk alone doesn't remove a preview already parsed.

## History view

Stores with `versions` get a labelled History control beside the notebook's other tools. Its glyph
comes from the `@typerionlabs/ui/history-glyph` entry, which keeps it out of the reader's static
imports.

### Loading

`DraftPage` starts `open` and the metadata list together. An unknown opening waits for both. A newly
created notebook shows its editor at once while only History waits for the list. An optional
`NotebookOpening.versions` supplies initial metadata from the opening snapshot. History then opens
filled while the list request is pending. A host should share one request for the opening and the
first list, then use `list` for later refreshes.

### Layout

History uses the right panel and its phone sheet. A Current draft row sits above the versions, which
are grouped under day headings. Rows use `ui`'s menu-item recipe with `row.block` padding and the
sidebar's row gap. Their backgrounds bleed like `DisclosureRow`, with text aligned to the panel
heading. Rows fit two lines of content and stay at least 44 px high. They scroll independently of
the heading and footer.

Each visit freezes the visible rows and their relative times. A save during a visit refreshes the
cached list for the next visit, and no row moves under the pointer. Dates and exact-time tooltips
use `Intl` in the browser's locale and time zone. The panel stays mounted while a replacement
prepares and opens its next editor.

### Row names and host slots

A version row's second line credits the version:

1. `NotebookVersion.displayLabel`, as escaped, truncated text.
2. Otherwise, “You” when the version is marked `isOwnWork`.
3. Otherwise, the host's place name from `historyVersionFallbackLabel`.

Hosts add to rows through `DraftSlots`. Each slot receives `{draft, versionId, visit}`. An undefined
`versionId` means Current draft. `visit` stays stable across preview, back and metadata refresh, and
changes when History opens a new visit.

- `historyVersionStatus`: a component for passive status on the first line, on every row including
  Current draft.
- `historyVersionMarker`: `{checkHasColumn, render}`. When `checkHasColumn(draft)` is true, every
  version row reserves one icon width in the second line, even when `render` returns nothing. When
  the row shows a place name, the marker is left out of the row's name so it isn't said twice.
- `historyVersionTooltip`: extra plain text for a row's tooltip, or `undefined`.

A version row's accessible name begins with “Version,” then the time, credit, status and marker, in
reading order. Its description is the exact time, plus any tooltip text.

### Restore

Selecting a version previews its source inside the panel without changing or running the live draft.
**Restore this version** saves held edits first, then calls the store's atomic `revert` through
guarded replacement. The new head and the replaced draft both appear at the top, and restoring again
can recover either state. Closing History returns to the draft.
