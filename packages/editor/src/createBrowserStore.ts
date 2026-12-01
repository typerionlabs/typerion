/*
 * Local mode's notebooks: drafts in this browser's IndexedDB, so a reload or a closed tab keeps each one
 * and its edits. Storage outlives the code that wrote it, so every read is parsed, and a browser that
 * refuses storage fails loudly rather than losing an author's work later.
 */

import {BROWSER_HOLDS_NO_FILES} from '@typerionlabs/runtime';
import * as v from 'valibot';

import {readLocal, readLocalKeys, removeLocal, writeLocal} from '#/lib/localStorage.ts';
import {computeNewNotebook} from '#/newNotebook.ts';
import {StorageBusy, StoreRefusal} from '#/storeRefusal.ts';
import type {
  NotebookHistoryBundle,
  NotebookOpening,
  NotebookStore,
  NotebookSummary,
  NotebookVersion,
  NotebookVersionCapture,
  RemoveAnswer,
  SaveAnswer
} from '#/types/host.ts';
import {checkHasCaptureIntervalPassed, checkShouldCaptureVersion} from '#/versionCapture.ts';
import {assertNotebookVersionLimit, BROWSER_NOTEBOOK_VERSIONS} from '#/versionLimit.ts';
// Readers validate options without loading the write-only thinning policy.
import type {thinNotebookVersions} from '#/versionThinning.ts';
import {computeNotebookHistoryDigest} from '#/versionTransfer.ts';

/*
 * Constants.
 */

const DATABASE_NAME = 'typerion';

const DATABASE_VERSION = 2;

const STORE_NAME = 'drafts';
const VERSIONS_STORE_NAME = 'versions';
const CLEARED_HISTORY_PREFIX = 'cleared:';
const HISTORY_UNAVAILABLE_CHANNEL = 'typerion:history-unavailable';
const HISTORY_UNAVAILABLE = 'The notebook version is no longer available.';

/** The list of drafts, kept beside them so a page draws its rows before IndexedDB answers. */
const KEPT_LIST_KEY = 'typerion:drafts';

/**
 * Where a page going away leaves a draft's latest text, as `<prefix><id>:<page>`, for the next `open` to
 * take. Each page has its own, so no page's journal is ever written over or dropped by another's.
 */
const JOURNAL_PREFIX = 'typerion:draft-journal:';

/** A deleted id stays retired so another page cannot leave its private source behind. */
const RETIRED_PREFIX = 'typerion:draft-retired:';

/**
 * Written before the delete, it doesn't stop journals, so a notebook a crashed removal leaves behind still
 * keeps its edits. It's the same size as the retired marker, so storage that held one holds the other.
 */
const PENDING_MARKER = '0';

const RETIRED_MARKER = '1';

const PAGE_ID_BYTES = 8;

/** The Web Lock a page holds while it lives, so another page never takes or drops its journal. */
const PAGE_LOCK_PREFIX = 'typerion:page:';

/** The channel the app's other tabs hear a change on, since they share this browser's drafts. */
const CHANGE_CHANNEL = 'typerion:drafts';

/** Short enough for a sandbox's host name, and from an alphabet a host name can hold. */
const ID_LENGTH = 16;

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

/** What a browser that keeps nothing says, such as a private window, in place of its own words. */
const REFUSED_STORAGE = 'This browser refuses to keep notebooks, as a private window may.';

/** A full disk, in place of the browser's quota words, which never show. */
const STORAGE_FULL = "This browser's storage is full.";

const STORAGE_BUSY = "This browser's storage is busy. Try again in a moment.";

/** A deletion refused before anything was removed. */
const DELETION_REFUSED = "This browser couldn't delete the notebook, so it's still here.";

/** How long a transaction may wait behind another tab's before it's given up, unstarted. */
const TRANSACTION_START_LIMIT_MS = 10_000;

/** A key no draft has, read only to learn that a transaction has started. */
const START_PROBE_KEY = '';

/** A draft's id, which names its sandbox's host, so only ids `createId` could make are read. */
const DRAFT_ID_PATTERN = new RegExp(`^[${ID_ALPHABET}]{${ID_LENGTH}}$`);

/*
 * Schemas.
 */

const idSchema = v.pipe(v.string(), v.regex(DRAFT_ID_PATTERN));

const draftSchema = v.strictObject({
  id: idSchema,
  text: v.string(),
  title: v.string(),
  editedAt: v.number(),
  version: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
  isOwnWork: v.optional(v.boolean(), true)
});

const summariesSchema = v.array(v.strictObject({id: idSchema, title: v.string(), editedAt: v.number()}));

/**
 * A version arrives the day the marker must say something `'0'` and `'1'` can't. Older readers treat any
 * other form as one they don't touch, which is what makes that step safe.
 */
const markerSchema = v.picklist([PENDING_MARKER, RETIRED_MARKER]);

/** `at` is when it was written, so the newest of several is taken first. */
const journalSchema = v.strictObject({text: v.string(), over: v.string(), at: v.number()});

const versionSchema = v.strictObject({
  id: v.pipe(v.string(), v.regex(/^[1-9]\d*$/)),
  capturedAt: v.pipe(v.number(), v.finite()),
  reason: v.picklist(['automatic', 'before-revert', 'revert', 'conflict', 'other-writer']),
  origin: v.optional(v.string()),
  displayLabel: v.optional(v.string()),
  revertedFrom: v.optional(v.string()),
  isOwnWork: v.optional(v.boolean())
});

const versionSourceSchema = v.strictObject({text: v.string(), title: v.string()});

/*
 * Inferred types.
 */

type Draft = v.InferOutput<typeof draftSchema>;

type Journal = v.InferOutput<typeof journalSchema>;

type Removal =
  | {readonly kind: 'removed'}
  | {readonly kind: 'deleted'}
  | {readonly kind: 'changed'; readonly version: string}
  | {readonly kind: 'absent'};

type Marker = 'none' | 'pending' | 'retired' | 'unreadable';

/**
 * Nothing touches storage until a call, so the store can be made while a page server-renders. IndexedDB
 * holds the drafts. The kept list and the journal sit in `localStorage` as best effort: a write there that
 * storage refuses is logged, and never fails a draft IndexedDB has already kept.
 * @sideEffect Holds this page's recovery lock.
 */
export function createBrowserStore({
  versionLimit = BROWSER_NOTEBOOK_VERSIONS
}: {readonly versionLimit?: number} = {}): NotebookStore {
  assertNotebookVersionLimit(versionLimit);
  // Every tab hears a change on the channel, this one included, so it's the only notice.
  const announcer: {channel: BroadcastChannel | undefined} = {channel: undefined};
  // This page, as its journals name it. A store is made once per page load.
  const pageId = createPageId();
  holdPageLock(pageId);
  // A notice that can't be sent only leaves other lists a moment behind, never a save failed.
  const announce = (): void => {
    try {
      announcer.channel ??= new BroadcastChannel(CHANGE_CHANNEL);
      announcer.channel.postMessage('change');
    } catch (error) {
      console.warn(`Other tabs couldn't be told of a change: ${describeError(error)}`);
    }
  };

  /** @sideEffect Exposes the draft to cached lists only after its transaction commits. */
  const insertDraft = async (id: string, text: string): ReturnType<NotebookStore['create']> => {
    if (!v.safeParse(idSchema, id).success) {
      throw new StoreRefusal("This isn't a notebook's id.");
    }
    // Read before the transaction opens, which would commit while the format's parser loads.
    const title = await readTitle(text);
    const draft = await withStore('readwrite', async store => {
      const found = await request(store.getKey(id));
      if (found !== undefined) {
        throw new StoreRefusal('This browser already has a notebook with this id.');
      }
      let retirement: string | null;
      try {
        retirement = localStorage.getItem(retiredKey(id));
      } catch (error) {
        throw new Error(
          `This browser couldn’t check whether the notebook was deleted, so it wasn’t added: ${describeError(error)}`
        );
      }
      if (retirement !== null) {
        throw new StoreRefusal('This notebook id cannot be used again in this browser. Make a copy instead.');
      }
      // A page that went away may hold unsaved work under this id, which a new notebook would bury. Checked
      // last before the add, so a journal written while storage opened is still seen.
      if (readHasJournalForCreate(id)) {
        throw new StoreRefusal('This browser already has unsaved work for a notebook with this id.');
      }
      const added: Draft = {id, text, title, editedAt: Date.now(), version: 1, isOwnWork: true};
      await request(store.add(added));
      return added;
    });
    updateKeptList(draft.id, computeSummary(draft));
    announce();
    return {id: draft.id, version: String(draft.version)};
  };

  return {
    list: async () => {
      const summaries = await listDrafts();
      writeKeptList(summaries);
      return summaries;
    },
    readKeptList,
    keptListStorageKey: KEPT_LIST_KEY,
    draftSnapshotKey: KEPT_LIST_KEY,
    subscribe: onChange => {
      try {
        const channel = new BroadcastChannel(CHANGE_CHANNEL);
        // Every change here is the person's own, from another of their tabs, so it carries no change.
        channel.addEventListener('message', () => onChange());
        return () => channel.close();
      } catch (error) {
        console.warn(`Changes in other tabs won't show until a reload: ${describeError(error)}`);
        return () => undefined;
      }
    },
    create: async (notebook, options) => {
      const id = options?.id ?? createId();
      const {writeNotebookFile} = await import('@typerionlabs/format');
      return insertDraft(id, writeNotebookFile(notebook ?? computeNewNotebook()));
    },
    open: async id => {
      const draft = await withStore('readonly', async store => {
        const found = await readDraft(store, id);
        if (found !== undefined) {
          forgetStalePending(id);
        }
        return found;
      });
      return draft === undefined
        ? undefined
        : computeOpening(draft, await takeJournals(id, pageId, draft.text));
    },
    readSaved: async id => {
      const draft = await withStore('readonly', store => readDraft(store, id));
      return draft === undefined ? undefined : computeOpening(draft, []);
    },
    save: async (id, text, over, capture = {reason: 'automatic'}) => {
      const title = await readTitle(text);
      const saved = await saveWithVersions(
        {id, text, title, isOwnWork: capture.reason !== 'other-writer'},
        over,
        capture,
        versionLimit
      );
      if (saved.draft === undefined) {
        return saved.answer;
      }
      updateKeptList(id, computeSummary(saved.draft));
      announce();
      return saved.answer;
    },
    versions: {
      clear: scope =>
        answerVersionOperation(async () => {
          // A static import would put retirement machinery in every reader's first-load chunk.
          const {clearBrowserHistory} = await import('#/browserHistoryClear.ts');
          await clearBrowserHistory(
            typeof scope === 'string' ? [scope] : scope,
            work => withStore('readwrite', async store => work(versionStore(store))),
            CLEARED_HISTORY_PREFIX,
            HISTORY_UNAVAILABLE_CHANNEL
          );
          return {kind: 'ok' as const, value: undefined};
        }),
      subscribeUnavailable: (id, listener) => {
        const channel = new BroadcastChannel(HISTORY_UNAVAILABLE_CHANNEL);
        channel.addEventListener('message', event => {
          const parsed = v.safeParse(v.array(idSchema), event.data);
          if (parsed.success && parsed.output.includes(id)) {
            listener(HISTORY_UNAVAILABLE);
          }
        });
        return () => channel.close();
      },
      list: id =>
        answerVersionOperation(async () => ({
          kind: 'ok' as const,
          value: await withStore('readonly', store => listVersions(store, id))
        })),
      read: (id, versionId) =>
        answerVersionOperation(async () => ({
          kind: 'ok' as const,
          value: await withStore('readonly', store => readVersionSource(store, id, versionId))
        })),
      export: id =>
        answerVersionOperation(async () => {
          const bundle = await withStore('readonly', store => exportHistory(store, id));
          return {
            kind: 'ok' as const,
            value:
              bundle === undefined
                ? undefined
                : {...bundle, digest: await computeNotebookHistoryDigest(bundle)}
          };
        }),
      capture: async (id, text, over, capture) => {
        const title = await readTitle(text);
        const {thinNotebookVersions} = await import('#/versionThinning.ts');
        return answerVersionOperation(async () => {
          return withStore('readwrite', async store => {
            const found = await readVersionDraft(store, id, over);
            if ('kind' in found) {
              return found;
            }
            await captureVersion(
              store,
              id,
              {text, title, isOwnWork: capture.reason !== 'revert'},
              capture,
              versionLimit,
              thinNotebookVersions
            );
            return {kind: 'captured'} as const;
          });
        });
      },
      revert: async (id, versionId, over) => {
        const saved = await answerVersionOperation(async () => {
          const {thinNotebookVersions} = await import('#/versionThinning.ts');
          return withStore('readwrite', async store => {
            const found = await readVersionDraft(store, id, over);
            if ('kind' in found) {
              return found;
            }
            const source = await readVersionRecord(store, id, versionId);
            if (source === undefined) {
              return {kind: 'refused', message: 'The notebook version is no longer available.'} as const;
            }
            await captureVersion(
              store,
              id,
              found,
              {reason: 'before-revert'},
              versionLimit,
              thinNotebookVersions
            );
            await captureVersion(
              store,
              id,
              {...source, isOwnWork: false},
              {reason: 'revert'},
              versionLimit,
              thinNotebookVersions,
              versionId
            );
            return saveDraft(store, {id, text: source.text, title: source.title, isOwnWork: false}, over);
          });
        });
        if ('kind' in saved) {
          return saved;
        }
        if (saved.draft !== undefined) {
          updateKeptList(id, computeSummary(saved.draft));
          announce();
        }
        return saved.answer;
      }
    },
    journal: (id, text, over) => {
      writeJournal(id, pageId, text, over);
    },
    dropJournal: (id, journal) => {
      // Without Web Locks no page can tell another's journal from a live page's, so none is dropped.
      if (journal === undefined || checkHasPageLocks()) {
        forgetLocal(journal ?? journalKey(id, pageId));
      }
    },
    remove: async (id, options): Promise<RemoveAnswer> => {
      const removal = await withStore('readwrite', store =>
        removeDraft(store, id, options?.over, options?.historyOver)
      );
      if (removal.kind === 'changed') {
        return {kind: 'changed', version: removal.version};
      }
      if (removal.kind === 'absent') {
        return {kind: 'removed'};
      }
      if (removal.kind === 'deleted') {
        keepLocal(retiredKey(id), RETIRED_MARKER);
      }
      const prefix = `${JOURNAL_PREFIX}${id}:`;
      for (const key of readLocalKeys()) {
        if (key.startsWith(prefix)) {
          forgetLocal(key);
        }
      }
      updateKeptList(id, undefined);
      announce();
      return {kind: 'removed'};
    },
    readFile: () => Promise.resolve({kind: 'refused', message: BROWSER_HOLDS_NO_FILES})
  };
}

/*
 * Helpers.
 */

/** Newest first. A draft that doesn't parse is left out and logged, never shown as a blank row. */
async function listDrafts(): Promise<readonly NotebookSummary[]> {
  const drafts = await withStore('readonly', async store => {
    const records = await request(store.getAll());
    return records.flatMap(record => {
      const parsed = v.safeParse(draftSchema, record);
      if (!parsed.success) {
        console.error(`A kept notebook doesn't read and is left out: ${parsed.issues[0].message}`);
        return [];
      }
      forgetStalePending(parsed.output.id);
      return [{id: parsed.output.id, title: parsed.output.title, editedAt: parsed.output.editedAt}];
    });
  });
  return drafts.toSorted((first, second) => second.editedAt - first.editedAt);
}

function readKeptList(): readonly NotebookSummary[] {
  const parsed = v.safeParse(summariesSchema, parseJson(readLocal(KEPT_LIST_KEY)));
  return parsed.success ? parsed.output : [];
}

/** @sideEffect Writes `localStorage`, as best effort. */
function writeKeptList(summaries: readonly NotebookSummary[]): void {
  keepLocal(KEPT_LIST_KEY, JSON.stringify(summaries));
}

/**
 * The kept list with one draft's row replaced, or removed for `undefined`, so a save never reads every
 * draft to rewrite it.
 * @sideEffect Writes `localStorage`, as best effort.
 */
function updateKeptList(id: string, summary: NotebookSummary | undefined): void {
  const others = readKeptList().filter(kept => kept.id !== id);
  const summaries = summary === undefined ? others : [summary, ...others];
  writeKeptList(summaries.toSorted((first, second) => second.editedAt - first.editedAt));
}

function computeSummary(draft: Draft): NotebookSummary {
  return {id: draft.id, title: draft.title, editedAt: draft.editedAt};
}

function journalKey(id: string, pageId: string): string {
  return `${JOURNAL_PREFIX}${id}:${pageId}`;
}

function retiredKey(id: string): string {
  return `${RETIRED_PREFIX}${id}`;
}

/** A create must not bury a journal it cannot read or enumerate. */
function readHasJournalForCreate(id: string): boolean {
  try {
    const prefix = `${JOURNAL_PREFIX}${id}:`;
    return Array.from({length: localStorage.length}, (_, index) => localStorage.key(index)).some(key =>
      key?.startsWith(prefix)
    );
  } catch {
    throw new StoreRefusal("This browser couldn't check for unsaved work, so the notebook wasn't added.");
  }
}

/** Only a readable retirement stops a journal, so a marker this code can't read never hides edits. */
function checkIsRetired(id: string): boolean {
  return readMarker(id) === 'retired';
}

/**
 * `unreadable` is a marker this code can't parse, such as a newer version's, which never lets this code
 * delete the notebook or hide its edits.
 */
function readMarker(id: string): Marker {
  try {
    const marker = localStorage.getItem(retiredKey(id));
    if (marker === null) {
      return 'none';
    }
    const parsed = v.safeParse(markerSchema, marker);
    if (!parsed.success) {
      return 'unreadable';
    }
    return parsed.output === PENDING_MARKER ? 'pending' : 'retired';
  } catch {
    return 'unreadable';
  }
}

/**
 * A pending marker met while its draft is still kept was left by a removal whose tab died before the
 * delete committed. The notebook stays, and the person can delete it again, so the marker goes.
 * @sideEffect Removes the marker from `localStorage`, as best effort.
 */
function forgetStalePending(id: string): void {
  if (readMarker(id) === 'pending') {
    forgetLocal(retiredKey(id));
  }
}

/** @sideEffect Writes this page's journal only while its notebook remains unretired. */
function writeJournal(id: string, pageId: string, text: string, over: string): void {
  if (checkIsRetired(id)) {
    return;
  }
  const key = journalKey(id, pageId);
  keepLocal(key, JSON.stringify({text, over, at: Date.now()}));
  if (checkIsRetired(id)) {
    forgetLocal(key);
  }
}

function readJournal(key: string): Journal | undefined {
  const parsed = v.safeParse(journalSchema, parseJson(readLocal(key)));
  return parsed.success ? parsed.output : undefined;
}

/** Every page's journal of the draft, newest first. */
function listJournals(id: string): readonly (Journal & {readonly key: string})[] {
  const prefix = `${JOURNAL_PREFIX}${id}:`;
  return readLocalKeys()
    .filter(key => key.startsWith(prefix))
    .flatMap(key => {
      const journal = readJournal(key);
      return journal === undefined ? [] : [{...journal, key}];
    })
    .toSorted((first, second) => second.at - first.at);
}

/**
 * The journals of pages that went away, holding something the saved text doesn't. A live page's journal
 * is its own to keep or drop, so it's left out and left alone. One holding the saved text has nothing to
 * give, and one with the text and version of a newer one says nothing more, so each goes.
 * @sideEffect Writes `localStorage`, as best effort.
 */
async function takeJournals(
  id: string,
  pageId: string,
  savedText: string
): Promise<ReturnType<typeof listJournals>> {
  const prefix = `${JOURNAL_PREFIX}${id}:`;
  const livePages = await listLivePages();
  const journals = listJournals(id).filter(entry => {
    const owner = entry.key.slice(prefix.length);
    return owner === pageId || (livePages !== undefined && !livePages.has(owner));
  });
  const kept = journals.filter(
    (entry, index) =>
      entry.text !== savedText &&
      journals.findIndex(other => other.text === entry.text && other.over === entry.over) === index
  );
  // Without Web Locks, a journal another page may still own is never dropped.
  if (livePages !== undefined) {
    for (const entry of journals.filter(journal => !kept.includes(journal))) {
      forgetLocal(entry.key);
    }
  }
  return kept;
}

/**
 * The pages holding their lock, or `undefined` where Web Locks is missing, so none can be told apart.
 */
async function listLivePages(): Promise<ReadonlySet<string> | undefined> {
  if (!checkHasPageLocks()) {
    return undefined;
  }
  const {held = []} = await navigator.locks.query();
  return new Set(
    held.flatMap(lock =>
      lock.name?.startsWith(PAGE_LOCK_PREFIX) ? [lock.name.slice(PAGE_LOCK_PREFIX.length)] : []
    )
  );
}

/** Only a browser page holds a page lock, never a server rendering one. */
function checkHasPageLocks(): boolean {
  return typeof window !== 'undefined' && 'locks' in navigator;
}

/**
 * Holds this page's lock until the page goes, never letting it go before.
 * @sideEffect Requests a Web Lock.
 */
function holdPageLock(pageId: string): void {
  if (checkHasPageLocks()) {
    void navigator.locks.request(`${PAGE_LOCK_PREFIX}${pageId}`, () => new Promise<never>(() => undefined));
  }
}

/** @sideEffect Writes `localStorage`, or logs why it couldn't. */
function keepLocal(key: string, value: string): void {
  const written = writeLocal(key, value);
  if (written.outcome === 'refused') {
    console.warn(`This browser refused to keep ${key}: ${describeError(written.error)}`);
  }
}

/** @sideEffect Removes from `localStorage`, or logs why it couldn't. */
function forgetLocal(key: string): void {
  const removed = removeLocal(key);
  if (removed.outcome === 'refused') {
    console.warn(`This browser refused to forget ${key}: ${describeError(removed.error)}`);
  }
}

/**
 * The newest journal holding text the saved one doesn't is newer than it, and the editor starts from it.
 * When the version it was written over is still the saved one, and it's the only one, its saves go on as
 * if the page that wrote it never left. Otherwise someone saved since, or several pages left edits, and
 * the opening says so, so the author chooses rather than any text replacing another unasked.
 */
function computeOpening(draft: Draft, journals: ReturnType<typeof listJournals>): NotebookOpening {
  const version = String(draft.version);
  const [newest, ...others] = journals;
  if (newest === undefined) {
    const opening = {id: draft.id, text: draft.text, savedText: draft.text, version};
    return {...opening, conflict: undefined, journals: []};
  }
  const isSettled = newest.over === version && others.length === 0;
  return {
    id: draft.id,
    text: newest.text,
    savedText: draft.text,
    version: isSettled ? version : newest.over,
    conflict: isSettled ? undefined : version,
    journals: journals.map(journal => journal.key)
  };
}

/** @sideEffect Retries only the draft, with the original concurrency fence, after a failed capture. */
async function saveWithVersions(
  draft: {readonly id: string; readonly text: string; readonly title: string; readonly isOwnWork: boolean},
  over: string,
  capture: NotebookVersionCapture,
  limit: number
): ReturnType<typeof saveDraft> {
  const attempt = {hasCapture: false};
  try {
    // Prepare the write policy before opening IndexedDB, which cannot await a module fetch.
    const {thinNotebookVersions} = await import('#/versionThinning.ts');
    return await withStore('readwrite', store =>
      saveDraft(store, draft, over, {capture, attempt, limit, thin: thinNotebookVersions})
    );
  } catch (error) {
    if (!attempt.hasCapture) {
      throw error;
    }
    const saved = await withStore('readwrite', store => saveDraft(store, draft, over));
    if (saved.answer.kind !== 'saved') {
      return saved;
    }
    return {...saved, answer: {...saved.answer, versionCaptureError: describeError(error)}};
  }
}

function versionStore(store: IDBObjectStore): IDBObjectStore {
  return store.transaction.objectStore(VERSIONS_STORE_NAME);
}

/** Metadata and source occupy disjoint key ranges, so listing never loads notebook content. */
async function listVersions(store: IDBObjectStore, id: string): Promise<readonly NotebookVersion[]> {
  const rows: readonly unknown[] = await request(
    versionStore(store).getAll(IDBKeyRange.bound([id, 'metadata'], [id, 'metadata', []]))
  );
  return rows.map(row => v.parse(versionSchema, row));
}

/** The metadata is immutable and admission-ordered, so its canonical encoding fences history changes. */
function computeHistoryToken(versions: readonly NotebookVersion[]): string {
  return JSON.stringify(versions);
}

async function exportHistory(
  store: IDBObjectStore,
  id: string
): Promise<Omit<NotebookHistoryBundle, 'digest'> | undefined> {
  const draft = await readDraft(store, id);
  if (draft === undefined) {
    return undefined;
  }
  const versions = await listVersions(store, id);
  const entries = await Promise.all(
    versions.map(async version => {
      const text = await readVersionSource(store, id, version.id);
      if (text === undefined) {
        throw new StoreRefusal('A notebook version has no source. The notebook was not exported.');
      }
      return {version, text};
    })
  );
  return {
    notebookId: id,
    version: String(draft.version),
    text: draft.text,
    historyToken: computeHistoryToken(versions),
    versions: entries
  };
}

async function readVersionRecord(
  store: IDBObjectStore,
  id: string,
  versionId: string
): Promise<v.InferOutput<typeof versionSourceSchema> | undefined> {
  if (!Number.isSafeInteger(Number(versionId)) || String(Number(versionId)) !== versionId) {
    return undefined;
  }
  const row: unknown = await request(versionStore(store).get([id, 'source', Number(versionId)]));
  if (row === undefined) {
    return undefined;
  }
  return v.parse(versionSourceSchema, row);
}

async function readVersionSource(
  store: IDBObjectStore,
  id: string,
  versionId: string
): Promise<string | undefined> {
  return (await readVersionRecord(store, id, versionId))?.text;
}

/** Checks the same authoritative draft fence for every history mutation. */
async function readVersionDraft(
  store: IDBObjectStore,
  id: string,
  over: string
): Promise<Draft | Extract<SaveAnswer, {kind: 'refused' | 'conflict'}>> {
  const found = await readDraft(store, id);
  if (found === undefined) {
    return {kind: 'refused', message: 'The saved notebook is no longer available.'};
  }
  if (String(found.version) !== over) {
    return {kind: 'conflict', current: String(found.version)};
  }
  return found;
}

/** @sideEffect Reads the durable seal inside the history writer's transaction. */
async function assertHistoryAvailable(store: IDBObjectStore, id: string): Promise<void> {
  if ((await request(versionStore(store).getKey(`${CLEARED_HISTORY_PREFIX}${id}`))) !== undefined) {
    throw new StoreRefusal(HISTORY_UNAVAILABLE);
  }
}

/** @sideEffect Captures source and metadata, then thins both in the caller's transaction. */
async function captureVersion(
  store: IDBObjectStore,
  id: string,
  source: {readonly text: string; readonly title: string; readonly isOwnWork: boolean},
  capture: NotebookVersionCapture,
  limit: number,
  thin: typeof thinNotebookVersions,
  revertedFrom?: string
): Promise<void> {
  await assertHistoryAvailable(store, id);
  const versions = await listVersions(store, id);
  const last = versions.at(-1);
  const now = Date.now();
  if (capture.reason === 'automatic' && !checkHasCaptureIntervalPassed(last?.capturedAt, now)) {
    return;
  }
  const previous = await readCapturePredecessor(store, id, last);
  if (!checkShouldCaptureVersion({last: previous, now, reason: capture.reason, text: source.text})) {
    return;
  }
  const sequence = Number(last?.id ?? 0) + 1;
  const version: NotebookVersion = {
    id: String(sequence),
    capturedAt: now,
    reason: capture.reason,
    isOwnWork: source.isOwnWork,
    origin: capture.origin,
    revertedFrom
  };
  const history = versionStore(store);
  await request(history.add(version, [id, 'metadata', sequence]));
  await request(history.add({text: source.text, title: source.title}, [id, 'source', sequence]));
  const all = [...versions, version];
  const kept = new Set(thin(all, {limit}).map(entry => entry.id));
  for (const removed of all) {
    if (!kept.has(removed.id)) {
      await request(history.delete([id, 'metadata', Number(removed.id)]));
      await request(history.delete([id, 'source', Number(removed.id)]));
    }
  }
}

async function readCapturePredecessor(
  store: IDBObjectStore,
  id: string,
  last: NotebookVersion | undefined
): Promise<{readonly capturedAt: number; readonly text: string} | undefined> {
  if (last === undefined) {
    return undefined;
  }
  const text = await readVersionSource(store, id, last.id);
  if (text === undefined) {
    throw new Error('The preceding notebook version has no source.');
  }
  return {capturedAt: last.capturedAt, text};
}

/**
 * Reads and writes in one transaction, so two tabs' saves over one version can't both land. Returns the
 * draft as kept, when the save landed.
 */
async function saveDraft(
  store: IDBObjectStore,
  {
    id,
    text,
    title,
    isOwnWork
  }: {
    readonly id: string;
    readonly text: string;
    readonly title: string;
    readonly isOwnWork: boolean;
  },
  over: string,
  versioning?: {
    readonly capture: NotebookVersionCapture;
    readonly limit: number;
    readonly thin: typeof thinNotebookVersions;
    readonly attempt: {hasCapture: boolean};
  }
): Promise<{readonly answer: SaveAnswer; readonly draft: Draft | undefined}> {
  const found = await readDraft(store, id);
  if (found === undefined) {
    return {
      answer: {kind: 'refused', message: 'This notebook was deleted, in this tab or another.'},
      draft: undefined
    };
  }
  // A save of the very text kept is no conflict, as when a closed page's save lands after a reload has
  // opened its journal of the same text, so nothing is written and the kept version answers.
  if (found.text === text) {
    return {answer: {kind: 'saved', version: String(found.version)}, draft: undefined};
  }
  if (String(found.version) !== over) {
    return {answer: {kind: 'conflict', current: String(found.version)}, draft: undefined};
  }
  if (versioning !== undefined) {
    versioning.attempt.hasCapture = true;
    await captureVersion(store, id, found, versioning.capture, versioning.limit, versioning.thin);
  }
  const draft = {...found, text, title, isOwnWork, editedAt: Date.now(), version: found.version + 1};
  await request(store.put(draft));
  return {answer: {kind: 'saved', version: String(draft.version)}, draft};
}

/**
 * The transaction serializes removals, and holds the version check, the marker and the delete together,
 * so a save in another tab can't land between them. The pending marker is written before the delete, so
 * a marker that can't be written refuses with nothing removed. `absent` is a removal over a version that
 * found no draft, so nothing is retired or forgotten. A delete that fails leaves the pending marker, which
 * the next open or list of the kept notebook clears.
 * @sideEffect Marks the id pending and removes the draft.
 * @throws `StoreRefusal` when the marker is one this code can't read or can't be written.
 */
async function removeDraft(
  store: IDBObjectStore,
  id: string,
  over: string | undefined,
  historyOver: string | undefined
): Promise<Removal> {
  const answer = await checkRemovable(store, id, over, historyOver);
  if (answer !== undefined) {
    return answer;
  }
  markBeforeDelete(id);
  await request(store.delete(id));
  await request(versionStore(store).delete(IDBKeyRange.bound([id], [id, []])));
  return {kind: 'deleted'};
}

/**
 * The answer for a removal that deletes nothing, or `undefined` when the draft is there to delete.
 * @sideEffect Finishes the retirement of a draft an earlier deletion reserved and then removed.
 */
async function checkRemovable(
  store: IDBObjectStore,
  id: string,
  over: string | undefined,
  historyOver: string | undefined
): Promise<Removal | undefined> {
  if (over === undefined && historyOver === undefined) {
    if ((await request(store.getKey(id))) !== undefined) {
      return undefined;
    }
    return finishAbsentRemoval(id);
  }
  const found = await readDraft(store, id);
  if (found === undefined) {
    return {kind: 'absent'};
  }
  const version = String(found.version);
  if (over !== undefined && version !== over) {
    return {kind: 'changed', version};
  }
  if (historyOver !== undefined && computeHistoryToken(await listVersions(store, id)) !== historyOver) {
    return {kind: 'changed', version};
  }
  return undefined;
}

/** @sideEffect Finishes an interrupted retirement only after IndexedDB confirms the draft is absent. */
function finishAbsentRemoval(id: string): Removal {
  if (readMarker(id) === 'pending') {
    keepLocal(retiredKey(id), RETIRED_MARKER);
  }
  return {kind: 'removed'};
}

/**
 * @sideEffect Writes the id's pending marker.
 * @throws `StoreRefusal` when the marker is one this code can't read or can't be written.
 */
function markBeforeDelete(id: string): void {
  const marker = readMarker(id);
  if (marker === 'unreadable') {
    throw new StoreRefusal(DELETION_REFUSED);
  }
  if (marker === 'retired') {
    return;
  }
  const written = writeLocal(retiredKey(id), PENDING_MARKER);
  if (written.outcome === 'refused') {
    throw new StoreRefusal(describeDeletionRefusal(written.error));
  }
}

/** @throws When the record doesn't parse, so a corrupt draft is never opened as an empty one. */
async function readDraft(store: IDBObjectStore, id: string): Promise<Draft | undefined> {
  const record: unknown = await request(store.get(id));
  if (record === undefined) {
    return undefined;
  }
  const parsed = v.safeParse(draftSchema, record);
  if (!parsed.success) {
    const path = v.getDotPath(parsed.issues[0]) ?? 'record';
    throw new StoreRefusal(
      `A draft this browser kept can't be read: its ${path} isn't what this version of Typerion writes.`
    );
  }
  return parsed.output;
}

/**
 * @sideEffect Opens IndexedDB, and writes it for a `readwrite` transaction.
 * @throws When the browser refuses storage.
 */
async function withStore<Result>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => Promise<Result>
): Promise<Result> {
  const database = await openDatabase();
  const state = {hasMoved: false};
  database.addEventListener('versionchange', () => {
    state.hasMoved = true;
    database.close();
  });
  try {
    const result = await runInStore(database, mode, work);
    if (state.hasMoved) {
      throw new StoreRefusal(REFUSED_STORAGE);
    }
    return result;
  } catch (error) {
    throw checkIsQuotaError(error) ? new StoreRefusal(STORAGE_FULL) : error;
  } finally {
    database.close();
  }
}

async function runInStore<Result>(
  database: IDBDatabase,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => Promise<Result>
): Promise<Result> {
  const transaction = database.transaction([STORE_NAME, VERSIONS_STORE_NAME], mode);
  const committed = new Promise<void>((resolve, reject) => {
    transaction.addEventListener('complete', () => resolve());
    transaction.addEventListener('abort', () =>
      reject(transaction.error ?? new Error('A save was cut off.'))
    );
  });
  // Awaited below. Marked handled now, since `work` can throw first, and the abort then has no reader.
  committed.catch(() => undefined);
  try {
    const store = transaction.objectStore(STORE_NAME);
    await waitForStart(transaction, store);
    const result = await work(store);
    await committed;
    return result;
  } catch (error) {
    try {
      transaction.abort();
    } catch {
      // The transaction may already have finished or aborted.
    }
    throw error;
  }
}

/**
 * A transaction waits while another tab's holds the store. One that hasn't started within the limit is
 * aborted before `work` asks anything of it, so it applies nothing, and a late start can't land a write.
 * @sideEffect Aborts the transaction at the limit.
 * @throws `StorageBusy` at the limit.
 */
function waitForStart(transaction: IDBTransaction, store: IDBObjectStore): Promise<void> {
  return new Promise((resolve, reject) => {
    const limit = setTimeout(() => {
      transaction.abort();
      reject(new StorageBusy(STORAGE_BUSY));
    }, TRANSACTION_START_LIMIT_MS);
    request(store.getKey(START_PROBE_KEY)).then(
      () => {
        clearTimeout(limit);
        resolve();
      },
      (error: unknown) => {
        clearTimeout(limit);
        reject(error);
      }
    );
  });
}

/** @sideEffect Opens IndexedDB, creating its store the first time. */
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const opening = startOpening();
    if (opening === undefined) {
      reject(new StoreRefusal(REFUSED_STORAGE));
      return;
    }
    opening.addEventListener('upgradeneeded', event => {
      if (event.oldVersion < 1) {
        opening.result.createObjectStore(STORE_NAME, {keyPath: 'id'});
      }
      if (event.oldVersion < 2) {
        opening.result.createObjectStore(VERSIONS_STORE_NAME);
      }
    });
    opening.addEventListener('success', () => resolve(opening.result));
    opening.addEventListener('error', () => {
      if (opening.error?.name === 'VersionError') {
        reject(new StoreRefusal(REFUSED_STORAGE));
        return;
      }
      const reason = opening.error === null ? '' : describeError(opening.error);
      reject(
        new StoreRefusal(
          reason === '' ? REFUSED_STORAGE : `This browser refused to open its notebook storage: ${reason}`
        )
      );
    });
  });
}

/** @sideEffect Runs a versions operation, returning expected storage failures without throwing. */
async function answerVersionOperation<Value>(
  work: () => Promise<Value>
): Promise<Value | {readonly kind: 'refused'; readonly message: string}> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof StoreRefusal || error instanceof StorageBusy || error instanceof DOMException) {
      return {kind: 'refused', message: describeError(error)};
    }
    throw error;
  }
}

function request<Result>(pending: IDBRequest<Result>): Promise<Result> {
  return new Promise((resolve, reject) => {
    pending.addEventListener('success', () => resolve(pending.result));
    pending.addEventListener('error', () => reject(pending.error ?? new Error('Storage refused a request.')));
  });
}

/**
 * The title the text names, `''` for none or for a text that doesn't read. The format's parser loads
 * only when a draft is written, so a page that lists drafts never pays for it.
 */
async function readTitle(text: string): Promise<string> {
  const {readNotebookFile} = await import('@typerionlabs/format');
  return readNotebookFile(text).notebook?.title ?? '';
}

function createId(): string {
  while (true) {
    const bytes = crypto.getRandomValues(new Uint8Array(ID_LENGTH));
    const id = Array.from(bytes, byte => ID_ALPHABET[byte % ID_ALPHABET.length]).join('');
    if (readLocal(retiredKey(id)) === undefined) {
      return id;
    }
  }
}

function parseJson(text: string | undefined): unknown {
  if (text === undefined) {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** A browser may have no IndexedDB, or throw rather than fail the request, as a private window may. */
function startOpening(): IDBOpenDBRequest | undefined {
  try {
    if (typeof indexedDB === 'undefined') {
      return undefined;
    }
    return indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
  } catch {
    return undefined;
  }
}

/** Full storage adds its own sentence, since trying again can't help until space is freed. */
function describeDeletionRefusal(error: unknown): string {
  if (checkIsQuotaError(error)) {
    return `${DELETION_REFUSED} ${STORAGE_FULL}`;
  }
  return DELETION_REFUSED;
}

function checkIsQuotaError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'QuotaExceededError';
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A page's id, made with `getRandomValues`, which works where `randomUUID` needs a secure context. */
function createPageId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(PAGE_ID_BYTES));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}
