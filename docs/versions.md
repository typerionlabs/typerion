# Notebook versions

A version keeps a whole notebook's saved source text. It is separate from a cell's undo and redo and
from the opaque concurrency token returned by `save`. Versions follow store admission order, not the
page's clock. Each has an id, capture time, reason and optional opaque origin. A reverted head also
records the version it copied.

## Capture

The first changed save creates an automatic version. Later changed saves create at most one automatic
version per `AUTOMATIC_VERSION_INTERVAL_MS`, currently ten minutes. Capture reuses the save's text.
It does not serialize the notebook again or run on a keypress.

A conflict choice preserves the side being replaced. Keep mine captures the current stored source in
the save transaction. Take theirs and guarded replacements capture this page's source before clearing
its recovery journals or installing another source. Following another writer's saved source also
captures the source this page replaces. Identical consecutive source does not create another version.

Revert checks the current save token, captures the current saved source when needed, and appends the
selected source as a new head. Both captures and the draft update commit in one transaction. It does
not reset history to an old id. Callers must save any live edits before calling revert.

## Storage and limits

`MAX_NOTEBOOK_VERSIONS` is 25. Overflow keeps the newest eight and prefers the oldest remaining
version. Other candidates keep the latest representative per UTC hour within the newest 24 hours,
per UTC day within seven days, and per Monday-based UTC week beyond that. If representatives still
exceed the cap, newer representatives take the remaining slots before older ones. Thinning can remove
several dense captures at once. The cap applies during revert as well as ordinary capture. It is not a
promise to keep a fixed number of days or every intermediate edit.

The browser database upgrades from schema 1 to schema 2 without rewriting existing drafts. The second
object store, `versions`, keeps metadata and source in separate notebook-scoped key ranges. Listing
reads metadata only. Reading a version loads its source on demand. Removing a notebook removes its
versions in the same transaction.

## Failure contract

Normal saves attempt draft and version writes together. If capture fails, the browser store retries
only the draft write with the original concurrency token. A successful fallback returns
`{kind: 'saved', version, versionCaptureError}`. The draft is saved, the failed capture adds no history,
and callers must not retry the draft because of this warning. The editor logs it without changing its
existing save messages. A concurrent save can still make the fallback conflict. A refused or busy
draft write keeps its existing error behavior.

Standalone protective capture and revert do not fall back. They reject or return a refusal/conflict
without discarding page source or changing the draft. A failed revert leaves both draft and history
unchanged. Browser quota, profile isolation, cleared site data and eviction still limit recovery.

## Contract and remaining work

Store implementations can import the shared constants, pure policies and version types from
`@typerionlabs/editor/versions`.

`NotebookStore.versions` is optional, so existing hosts need no implementation change. It exposes
`list`, `read`, `capture` and `revert`. `save` accepts optional capture reason and origin data. A store
that implements versions must apply the shared capture and thinning policy at its authoritative write.

This foundation adds no interface, preview, menu, shortcut, hosted persistence, history transfer,
individual-version deletion, history clearing, names, pins or identity attribution. The optional
capability and opaque ids/origin leave those decisions open. Versions preserve source, not execution
memory or an archive of rendered results.
