import type {DependencyResolver} from '@typerionlabs/compiler';
import type {Notebook} from '@typerionlabs/format';
import type {FileAnswer, PackageStores, SandboxSeparation} from '@typerionlabs/runtime';
import type {Glyph} from '@typerionlabs/ui';
import type {ComponentType, ReactNode} from 'react';

import type {OtherNotebook} from '#/otherNotebook.ts';
import type {PageAction} from '#/types/chrome.ts';
import type {DraftActionApi, DraftSlots} from '#/types/draftActions.ts';
import type {ImportableSpecifier} from '#/types/language.ts';

/*
 * Types.
 */

/** A notebook as a list of them shows it. `editedAt` is milliseconds since the epoch. */
export type NotebookSummary = {
  readonly id: string;
  readonly title: string;
  readonly editedAt: number;
  /**
   * The row's visual meaning.
   */
  readonly status?: {readonly label: string; readonly tone: 'accent' | 'warning' | 'muted'};
  /** Extra row context, announced with its link. */
  readonly description?: string;
  /** A muted second line under the title, part of the row's name, such as what tells two rows apart. */
  readonly detail?: string;
};

/** An operation whose `danger` tone marks a destructive consequence. */
export type NotebookMenuAction = Omit<PageAction, 'onAction' | 'menu'> & {
  readonly tone?: 'danger';
  /** Returned text appears briefly by the menu trigger and is announced once. */
  readonly onAction: () => void | string | Promise<void | string>;
};

/** A notebook as its editor opens it, with the version its saves go over. */
export type NotebookOpening = {
  readonly id: string;
  /** The text the editor starts from, which may be newer than the saved text. */
  readonly text: string;
  readonly savedText: string;
  readonly version: string;
  /** The version another tab saved since `text` was written, or `undefined` when none did. */
  readonly conflict: string | undefined;
  /**
   * The journals of pages that went away, newest first, which `text` came from the first of. Saving or
   * discarding the opening's text resolves them all, and `dropJournal` forgets each. Empty when `text`
   * is the saved text.
   */
  readonly journals: readonly string[];
  /** Metadata from the same opening snapshot, when the store can supply it. */
  readonly versions?: readonly NotebookVersion[];
};

export type SaveAnswer =
  | {
      readonly kind: 'saved';
      readonly version: string;
      /** The draft committed without its attempted version capture. Never retry the draft for this. */
      readonly versionCaptureError?: string;
    }
  | {readonly kind: 'conflict'; readonly current: string}
  /** The store's own words, said to the author as they are. */
  | {readonly kind: 'refused'; readonly message: string};

/**
 * What a removal did. A removal over a version, of a notebook the store doesn't hold, answers `removed`
 * and writes nothing.
 */
export type RemoveAnswer = {readonly kind: 'removed'} | {readonly kind: 'changed'; readonly version: string};

/**
 * A notebook saved to a new version, as a store that hears of it says, or one the store may have missed,
 * as while its live connection was down. A missed change names neither the version nor who saved it, so
 * an open editor re-reads the notebook and credits no one.
 */
export type NotebookChange =
  | {
      readonly notebookId: string;
      readonly version: string;
      /**
       * Who made the change, for one the person's own editors didn't make, such as an agent's. `name` is
       * the name it gave, or `undefined` when it gave none. Left out for the person's own changes.
       */
      readonly by?: ChangeAuthor;
    }
  | {readonly notebookId: string; readonly isMissed: true};

/** Who saved a change from outside the person's own editors, by the name it gave, if any. */
export type ChangeAuthor = {readonly name: string | undefined};

/** Why source was captured, not a separate kind of version. */
export type NotebookVersionReason = 'automatic' | 'before-revert' | 'revert' | 'conflict' | 'other-writer';

/** Capture metadata never selects source: `save` keeps its predecessor, `capture` keeps its `text`. */
export type NotebookVersionCapture = {
  readonly reason: NotebookVersionReason;
  readonly origin?: string;
};

/** Immutable source metadata, ordered by store admission rather than the caller's clock. */
export type NotebookVersion = NotebookVersionCapture & {
  readonly id: string;
  readonly capturedAt: number;
  /** Untrusted display text. Core gives it no authority or actor category. */
  readonly displayLabel?: string;
  /**
   * Whether the captured source belongs to the page's own editing, independent of the replacing writer.
   * Omitted legacy metadata counts only `automatic` and `before-revert` as own work.
   */
  readonly isOwnWork?: boolean;
  /** Lineage only. Thinning may remove the referenced source, including during this revert. */
  readonly revertedFrom?: string;
};

/** Expected storage refusals are answers, including for metadata and source reads. */
export type NotebookVersionAnswer<Value> =
  | {readonly kind: 'ok'; readonly value: Value}
  | {readonly kind: 'refused'; readonly message: string};

/** A capture leaves the draft and its concurrency token unchanged. */
export type NotebookCaptureAnswer =
  | {readonly kind: 'captured'}
  | {readonly kind: 'conflict'; readonly current: string}
  | {readonly kind: 'refused'; readonly message: string};

/** A complete retained source and its original metadata. */
export type NotebookHistoryEntry = {
  readonly version: NotebookVersion;
  readonly text: string;
};

/** One atomic snapshot of canonical source and retained history, suitable for verified transfer. */
export type NotebookHistoryBundle = {
  readonly notebookId: string;
  readonly version: string;
  readonly text: string;
  readonly historyToken: string;
  readonly versions: readonly NotebookHistoryEntry[];
  readonly digest: string;
};

/**
 * Optional whole-notebook source history. Version ids are independent of save concurrency tokens.
 * Revert preserves the current saved source and appends the selected source in one atomic write.
 */
export type NotebookVersions = {
  /** Oldest first, without loading source content. */
  readonly list: (id: string) => Promise<NotebookVersionAnswer<readonly NotebookVersion[]>>;
  readonly read: (id: string, versionId: string) => Promise<NotebookVersionAnswer<string | undefined>>;
  /** Keeps exactly the page's own `text` for every reason. A stale `over` writes nothing. */
  readonly capture: (
    id: string,
    text: string,
    over: string,
    capture: NotebookVersionCapture
  ) => Promise<NotebookCaptureAnswer>;
  /** A failure preserves the draft and history. Callers save any live edits before reverting. */
  readonly revert: (id: string, versionId: string, over: string) => Promise<SaveAnswer>;
  /** One snapshot, without adopting journals. Omitted when the store cannot export history atomically. */
  readonly export?: (id: string) => Promise<NotebookVersionAnswer<NotebookHistoryBundle | undefined>>;
  /** Deletes and seals history for the supplied ids without changing their drafts or journals. */
  readonly clear?: (scope: string | readonly string[]) => Promise<NotebookVersionAnswer<void>>;
  /** Revokes a mounted preview, including source already cached for this notebook. */
  readonly subscribeUnavailable?: (id: string, listener: (message: string) => void) => () => void;
};

/**
 * Where notebooks live. A version is opaque: only the store compares one with another.
 */
export type NotebookStore = {
  readonly list: () => Promise<readonly NotebookSummary[]>;
  /** Synchronous, so a list draws its rows in the first paint. */
  readonly readKeptList: () => readonly NotebookSummary[];
  /** An optional public-summary cache the shell can paint before hydration. */
  readonly keptListStorageKey?: string;
  /** Stable, owner-scoped namespace for this tab's heading and cell snapshots. */
  readonly draftSnapshotKey?: string;
  /** A self-contained expression yielding the synchronous admission check for presentation reads. */
  readonly snapshotAdmissionScript?: string;
  readonly readCanPaintSnapshot?: (id?: string) => boolean;
  /**
   * Calls `onChange` when notebooks or creation availability change in this tab or another, with the
   * change when the store knows which notebook changed and to what. Returns how to stop.
   */
  readonly subscribe: (onChange: (change?: NotebookChange) => void) => () => void;
  /**
   * Keeps `notebook`, or a new one with one empty TypeScript cell, at a new id, or at `options.id`. An id
   * the store already holds in any form, retired or journaled included, or one that isn't an id the store
   * could mint, is refused with a `StoreRefusal`, never written over or swapped for another, so a caller
   * that chooses the id must be ready for it.
   */
  readonly create: (
    notebook?: Notebook,
    options?: {
      readonly id?: string;
      /** A blank notebook may open from a locally admitted copy before remote creation finishes. */
      readonly creation?: 'new';
    }
  ) => Promise<{readonly id: string; readonly version: string}>;
  /** A host's current reason to refuse a new notebook, including a file import. */
  readonly readCreationRefusal?: () => string | undefined;
  /**
   * The store holds this notebook, but its creation is not yet confirmed. Notify `subscribe` when this
   * changes. Omitted means never pending.
   */
  readonly readIsCreationPending?: (id: string) => boolean;
  readonly open: (id: string) => Promise<NotebookOpening | undefined>;
  /** Reads canonical source and version without adopting or deleting recovery journals. */
  readonly readSaved: (id: string) => Promise<NotebookOpening | undefined>;
  /**
   * Writes canonical content. The active editor owns journal rebasing and cleanup. A save whose text
   * equals the stored version's answers `saved` with that version, whatever its base, so two editors
   * saving the same text converge instead of meeting a conflict.
   * Every reason captures the stored predecessor when due, not incoming `text`, which stays the draft.
   * `automatic` follows the interval. `conflict` and `other-writer` bypass it, including without a page.
   * A host forwarding a versions-capable store must forward the capture context as well.
   */
  readonly save: (
    id: string,
    text: string,
    over: string,
    capture?: NotebookVersionCapture & {readonly reason: 'automatic' | 'conflict' | 'other-writer'}
  ) => Promise<SaveAnswer>;
  /** Omitted by stores that do not yet retain authored source history. */
  readonly versions?: NotebookVersions;
  /**
   * Synchronous, for a page going away, which can't wait for a save. The next `open` takes it. Best
   * effort: a journal storage refuses is lost, never thrown.
   */
  readonly journal: (id: string, text: string, over: string) => void;
  /** Forgets this page's journal, or with `journal`, one an opening listed. */
  readonly dropJournal: (id: string, journal?: string) => void;
  /**
   * Removes the notebook. With `options.over` or `options.historyOver`, compares the supplied tokens
   * and deletes draft and history atomically. A mismatch answers `changed` and changes nothing.
   * A store unable to enforce a supplied fence refuses it with a `StoreRefusal`.
   */
  readonly remove: (
    id: string,
    options?: {readonly over?: string; readonly historyOver?: string}
  ) => Promise<RemoveAnswer>;
  /** One file of this notebook at `version`, by its SHA-256. A store that holds no files refuses. */
  readonly readFile: (id: string, version: string, sha256: string) => Promise<FileAnswer>;
};

/** A copy's creation store and destination, captured before its asynchronous preparation. */
export type LibraryCopyTarget = {
  readonly store: NotebookStore;
  readonly navigateToCopy: (id: string) => void;
};

/** A draft's identity within its store, including when no opening exists. */
export type DraftIdentity = {
  readonly notebookId: string;
  readonly store: NotebookStore;
};

/** A failed notebook list's heading glyph and the sentence its tip explains. */
export type NotebookListFailure = {readonly glyph: Glyph; readonly message: string};

/** A labelled notebook list with its own storage, addresses and kept-row ownership. */
export type NotebookGroup = {
  readonly key: string;
  readonly label: string;
  readonly glyph?: Glyph;
  /** Says more about the label, shown on hover and read as its description, such as where a group lives. */
  readonly labelDescription?: string;
  readonly info?: string;
  /** Replaces an inline list error with a quiet heading glyph and its hover, focus and press tip. */
  readonly listFailure?: (error: Error) => NotebookListFailure;
  readonly store: NotebookStore;
  readonly edit: (id: string) => string;
  readonly hideWhenEmpty?: boolean;
  readonly pendingRows?: 'always' | 'none';
  readonly emptyMessage?: string;
  /** Serializable rows already loaded for this group, used on the server and during hydration. */
  readonly initialNotebooks?: readonly NotebookSummary[];
  /** A defined key admits only a matching `{ownerKey, entries}` cache. */
  readonly ownerKey: string | undefined;
};

/** What an app gives the editor: where notebooks live, its addresses, and where cells run. */
export type EditorHost = {
  readonly store: NotebookStore;
  /** An omitted or empty list keeps the single default notebook group. */
  readonly notebookGroups?: readonly NotebookGroup[];
  readonly paths: {
    readonly home: string;
    readonly about?: string;
    /** Resolves an ordinary sidebar logo activation. Native new-tab links keep `home`. */
    readonly resolveHome?: () => string;
    readonly edit: (id: string) => string;
    /**
     * Where another notebook a `typerion:` import names shows its definition of `name`, or `undefined`
     * when the app can't show that notebook.
     */
    readonly node?: (specifier: string, name: string | undefined) => string | undefined;
  };
  readonly navigate: (
    href: string,
    options?: {readonly replace?: boolean; readonly scroll?: 'preserve'}
  ) => void;
  /** The app's current route, kept reactive by its own router. */
  readonly usePathname: () => string;
  /** The current URL fragment without `#`, kept reactive by the host's router. */
  readonly useHash: () => string;
  /** Receives the page's live title after client commit for the host's document metadata. */
  readonly onPageTitleChange?: (title: string) => void;
  /** Executes trusted generated chrome scripts once, including during server rendering. */
  readonly Script: ComponentType<{children: string}>;
  readonly slots?: DraftSlots & {
    readonly routes?: readonly {readonly label: string; readonly href: string; readonly glyph?: Glyph}[];
    /**
     * The app's own action on every page bar, just before the theme toggle, which a narrow bar's ⋮ holds
     * last. It counts toward when the bar folds, as the page's own actions do.
     */
    readonly appAction?: PageAction;
    /** Replaces the default Settings corner. Provides its own path to Settings. */
    readonly corner?: ReactNode;
    readonly frontPage?: ReactNode;
    /** The body of a draft whose store has no opening. */
    readonly draftNotFound?: ComponentType<DraftIdentity>;
    /** A draft's opening notice, whose content and one-time lifetime belong to the host. */
    readonly draftNotice?: ComponentType<DraftIdentity>;
    /** Notebook operations with this store's mounted editor access, or `undefined` when closed. */
    readonly notebookMenuActions?: (
      notebook: Pick<NotebookSummary, 'id' | 'title'>,
      store: NotebookStore,
      access: DraftActionApi | undefined
    ) => readonly NotebookMenuAction[];
    /** A short heading above a notebook menu's actions. */
    readonly notebookMenuNote?: (
      notebook: Pick<NotebookSummary, 'id' | 'title'>,
      store: NotebookStore
    ) => string | undefined;
    /**
     * The heading of a notebook's delete confirmation, in place of "Delete this notebook?", or
     * `undefined` or `''` to keep that heading.
     */
    readonly notebookDeletionHeading?: (
      notebook: Pick<NotebookSummary, 'id' | 'title'>,
      store: NotebookStore
    ) => string | undefined;
    /**
     * What deleting a notebook does, said in its confirmation in place of "You can't get it back.", or
     * `undefined` or `''` to keep that sentence.
     */
    readonly notebookDeletionConsequence?: (
      notebook: Pick<NotebookSummary, 'id' | 'title'>,
      store: NotebookStore
    ) => string | undefined;
    /**
     * The prompt that asks an agent to convert another tool's notebook, given the app's `origin`, in
     * place of the one that asks it for a file to open here. An empty prompt keeps that one.
     */
    readonly convertPrompt?: (other: OtherNotebook, origin: string) => string;
    /** Loads section code. Sections render cached values while their own data refreshes in place. */
    readonly loadSettings?: () => Promise<NonNullable<NonNullable<EditorHost['slots']>['settings']>>;
    readonly settings?: readonly {
      readonly id: string;
      readonly glyph?: Glyph;
      readonly label: string;
      readonly render: (section: {
        readonly onClose: () => void;
        /** Retires Settings and its containing drawer before following a link. */
        readonly onNavigate: () => void;
      }) => ReactNode;
    }[];
  };
  /**
   * The sandbox origin a notebook's cells run on. `store` identifies which of the host's stores holds
   * the notebook, so different stores holding the same ID can stand apart and keep their storage private.
   */
  readonly sandboxOrigin: (notebookId: string, store: NotebookStore) => string;
  /**
   * The `typerion:` address another notebook imports this one by, such as `typerion:@milo/stars`, or
   * `undefined` for a notebook with none yet. Absent means no notebook has one.
   */
  readonly notebookSpecifier?: (notebookId: string, store: NotebookStore) => string | undefined;
  /** How the sandbox origins stand apart from the app's, by default on a host of their own. */
  readonly sandboxSeparation?: SandboxSeparation;
  /**
   * Where pinned package archives may also be fetched, by language, when the language's own source
   * lacks one. Each is a base address. Absent means the language's own source only.
   */
  readonly packageStores?: PackageStores;
  /**
   * The origin that serves Python's and R's pinned files to every notebook, so a browser that keys its
   * cache by site downloads each once. Absent, each notebook reads them from their CDNs.
   */
  readonly runtimeFilesOrigin?: string;
  /** Finds what a `typerion:` import brings, for the checker. */
  readonly resolve: DependencyResolver;
  /**
   * The `typerion:` notebooks and constants sets this host can resolve that could complete `query`, the
   * text typed after an import's opening quote. It's a search, so a large catalogue never lists itself
   * whole. The editor waits for a pause in typing before it asks, and aborts `signal` once the text
   * moves on. Each suggestion is plain text.
   */
  readonly searchImportableNodes: (
    query: string,
    signal: AbortSignal
  ) => Promise<readonly ImportableSpecifier[]>;
};
