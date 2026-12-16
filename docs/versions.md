# Notebook versions

## Overview

A version is a whole notebook's source text, kept for the History panel. It is separate from cell
undo and from the opaque concurrency token that `save` returns. Versions hold authored source only,
not execution memory or rendered results.

A store opts in through the optional `NotebookStore.versions` capability
(`packages/editor/src/types/host.ts`). The browser store implements it in IndexedDB. Stores without
it get no History control. The capture and thinning policies are pure code in
`@typerionlabs/editor/versions`, with no React or browser imports, and a host applies them at its
own authoritative write. A wrapper around a versions-capable store forwards the fourth `save`
argument.

Versions follow store admission order, not the page's clock. A restored head records the id it
copied in `revertedFrom`. This is lineage only: thinning may remove that source.

## Capture

A changed `save` captures the stored predecessor, not the incoming text, when capture is due. The
incoming text stays the draft. Its optional fourth argument gives the reason. `automatic` captures
the first changed save, then at most once per `AUTOMATIC_VERSION_INTERVAL_MS`. `conflict` and
`other-writer` bypass the interval. Identical consecutive text never creates another entry.

A standalone `capture` keeps exactly the supplied `text` and leaves the draft and its token
unchanged. A stale `over` writes nothing.

`checkIsSameVersionContent` and `checkShouldCaptureVersion` take an optional `contentIdentity`
beside the text, for content outside it such as input files. Both must match for two versions to be
the same.

`revert` checks the save token, captures the current stored source as `before-revert` when it
differs from the latest entry, then captures the selected source as `revert` and installs it as the
draft, all in one transaction. Callers save live edits first.

## Own work and retention

Own work describes the captured source, not the writer replacing it. The store records `isOwnWork`
on version metadata and on the saved draft. Ordinary and Keep mine saves mark incoming source as own
work. `other-writer` saves and restored copies don't. Captures made during `save` and before a revert
inherit the predecessor's flag. Older metadata without the field counts only `automatic` and
`before-revert` as own work.

`thinNotebookVersions(versions, {limit})` runs on every capture. It always keeps the newest eight,
the oldest and the newest own-work version, then spreads the rest of the limit across hours, days
and weeks. The limit defaults to `MAX_NOTEBOOK_VERSIONS` (25) for a server. `createBrowserStore`
uses `BROWSER_NOTEBOOK_VERSIONS` (50). A limit must be a safe integer of at least ten.

## Browser storage and failures

The `versions` object store keeps metadata and source in separate notebook-scoped key ranges.
Listing reads metadata only, and reading a version loads its source on demand. Removing a notebook
removes its versions in the same transaction. An older build can't open the upgraded database.

A save writes the draft and its capture together. If the capture fails, the browser store retries
the draft alone with the original token and returns `{kind: 'saved', version, versionCaptureError}`.
Never retry a confirmed draft because of this warning. The editor logs it to the console. A guarded
replacement refuses to discard unsaved source when its protective capture fails.

Every versions operation returns an expected storage refusal as `{kind: 'refused', message}`. A
refused capture or revert changes neither draft nor history. Connections close on `versionchange`,
and the active operation fails through the `StoreRefusal` path that the page already renders.

## Verified transfer

A host moving a notebook out of the browser uses the optional `versions.export(id)` and a fenced
`remove`. `export` reads the draft token, source, history token and every retained version in one
IndexedDB transaction, as a `NotebookHistoryBundle`. Its `digest`, from
`computeNotebookHistoryDigest`, is a SHA-256 integrity check over all of it, not a permission.

Verify the destination's metadata, source and file bytes before removing the browser copy. Then
pass `over: bundle.version` and `historyOver: bundle.historyToken` to `remove`. A mismatch on either
token returns `changed` and removes nothing. A store that can't enforce a supplied fence refuses it
with a `StoreRefusal`. Wrappers forward both fences and fence `export` with their own authority.

## History-only erasure

The browser store's optional `versions.clear(scope)` deletes all history for one id or, atomically,
a set of ids. Drafts, tokens and journals stay. It also writes a permanent seal per id, and no
delayed capture or stale store instance can recreate erased history, even after a reopen. Use a new
id for new history. A host resolves its own tags to ids under its mutation locks. Core reads no host
tags.

The optional `versions.subscribeUnavailable(id, listener)` tells a mounted consumer when access is
revoked. The consumer then cancels pending source reads and discards cached and parsed preview
source. Erasing the disk alone doesn't remove a preview already parsed.

## History view

`DraftPage` starts `open` and the metadata list together. An optional `NotebookOpening.versions`
fills History from the opening snapshot while the list request is pending. Each visit freezes its
rows and relative times, and a save refreshes the list for the next visit. The panel's code is in
`packages/editor/src/HistoryPanel.tsx`.

A version row's credit is its `displayLabel`, else “You” for own work, else the host's
`historyVersionFallbackLabel`. Hosts add to rows through `DraftSlots`, whose slots each receive
`{draft, versionId, visit}`. An undefined `versionId` means the Current draft row. `visit` changes
only when History opens a new visit.

- `historyVersionStatus`: passive status on the first line of every row, Current draft included.
- `historyVersionMarker`: `{checkHasColumn, render}`. When `checkHasColumn(draft)` is true, every
  version row reserves one icon width, even when `render` returns nothing.
- `historyVersionTooltip`: extra plain text for a row's tooltip.

Selecting a version previews its source without changing or running the draft. Restoring saves held
edits, then calls the store's `revert` through guarded replacement. Both the new head and the
replaced draft appear at the top, and either can be restored again.
