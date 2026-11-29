# Notebook versions

A history entry keeps a whole notebook's source text, separate from cell undo and the opaque
concurrency token returned by `save`. Entries follow store admission order, not the page's clock.
Each has an id, capture time, reason and optional opaque origin. A reverted head records the id it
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

Revert checks the save token, captures the current stored source as `before-revert` when it differs
from the latest entry, then captures the selected source as `revert` and installs it as the draft.
Both captures and the draft update commit in one transaction. Callers save live edits before reverting.

## Storage and limits

Keep at most 25 entries, including the newest eight, the oldest, and the captures immediately before
and at the start of an ongoing run from other writers.
Keep one other entry per UTC hour in the last day, day in the last week, or Monday-based week,
preferring own work over intermediate states and then newer admissions.
Reserve up to four daily and four weekly entries before filling remaining slots with newer
representatives, so intermediate states give way instead of raising the cap.

The browser database upgrades from schema 1 to schema 2 without rewriting existing drafts.
This schema bump cannot be rolled back: once upgraded, a build opening schema 1 refuses storage.
The `versions` object store keeps metadata and source in separate notebook-scoped key ranges.
Listing reads metadata only. Reading an entry loads its source on demand.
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
