import {useQuery} from '@tanstack/react-query';
import {createNotebookChecker, listPackageVersions} from '@typerionlabs/compiler/browser';
import type {NotebookChecker} from '@typerionlabs/compiler/browser';
import {writeNotebookFile} from '@typerionlabs/format';
import {announce, VersionSelect} from '@typerionlabs/ui';
import {useEffect, useId, useRef, useState} from 'react';
import type {ReactNode} from 'react';

import {previewPackageVersion} from '#/checkedDependencies.ts';
import type {PackagePreview} from '#/checkedDependencies.ts';
import {useEditor} from '#/EditorProvider.tsx';
import {
  packageVersionCheckApplied,
  packageVersionCheckEnded,
  packageVersionCheckStarted,
  selectPackageChoice
} from '#/state/dependencies.ts';
import {useEditorDispatch, useEditorSelector} from '#/state/store.ts';
import type {DraftActionApi} from '#/types/draftActions.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

export type VersionChooserProps = {
  readonly api: DraftActionApi;
  readonly source: 'npm' | 'pypi' | 'luarocks';
  readonly name: string;
  readonly pinned: string;
  readonly description: ReactNode;
};

/*
 * Components.
 */

/** Lists versions on intent and checks a selection before applying it to the current notebook. */
export function VersionChooser(props: VersionChooserProps) {
  const {name, source, pinned, description} = props;
  const {listing, request} = useVersionListing(source, name);
  const {optimistic, isPending, problem, pick} = useVersionChange(props);
  const [isOpen, setIsOpen] = useState(false);
  const selectRef = useRef<HTMLButtonElement>(null);
  const descriptionId = useId();
  const choosing = useEditorSelector(selectPackageChoice);
  useEffect(() => {
    if (choosing?.source === source && choosing.name === name) {
      selectRef.current?.focus();
    }
  }, [choosing, source, name]);
  const shown = optimistic ?? pinned;
  return (
    <>
      <VersionSelect
        ref={selectRef}
        label={`${name}, pinned to ${shown}. Change version`}
        value={shown}
        versions={listing.data}
        error={listing.isFetching ? undefined : listing.error?.message}
        isOpen={isOpen}
        isPending={isPending}
        onOpenChange={setIsOpen}
        onChange={candidate => {
          setIsOpen(false);
          void pick(candidate);
        }}
        onIntent={request}
        descriptionId={descriptionId}
      />
      <p id={descriptionId} className={meta}>
        <span className={truncated} title={problem}>
          {problem ?? description}
        </span>
      </p>
    </>
  );
}

/*
 * Styles.
 */

const meta = css({
  gridColumn: '1',
  display: 'flex',
  gap: 'control.gap',
  minWidth: 'none',
  fontSize: 'hint',
  color: 'text.muted',
  minHeight: 'readout.line'
});
const truncated = css({minWidth: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'});

/*
 * Hooks.
 */

function useVersionListing(source: VersionChooserProps['source'], name: string) {
  const [hasIntent, setHasIntent] = useState(false);
  const listing = useQuery({
    queryKey: ['package-versions', source, name],
    queryFn: async () => {
      if (source === 'luarocks') {
        const {listLuaPackageVersions} = await import('@typerionlabs/lua');
        return listLuaPackageVersions(name);
      }
      return listPackageVersions(source, name);
    },
    enabled: hasIntent,
    staleTime: Infinity,
    retry: false
  });
  const request = (intent: 'hover' | 'press'): void => {
    setHasIntent(true);
    if (intent === 'press') {
      if (listing.isError) {
        void listing.refetch();
      }
    }
  };
  return {listing, request};
}

function useVersionChange({api, source, name, pinned}: VersionChooserProps) {
  const {host} = useEditor();
  const dispatch = useEditorDispatch();
  const checkId = useId();
  const isPending = useEditorSelector(state => state.dependencies.versionChecks[checkId] !== undefined);
  const [optimistic, setOptimistic] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const requestRef = useRef(0);
  const checkerRef = useRef<NotebookChecker | undefined>(undefined);
  useEffect(
    () => () => {
      requestRef.current += 1;
      checkerRef.current?.dispose();
      dispatch(packageVersionCheckEnded(checkId));
    },
    [dispatch, checkId]
  );
  const pick = async (candidate: string): Promise<void> => {
    const requestId = ++requestRef.current;
    checkerRef.current?.dispose();
    setProblem(undefined);
    setOptimistic(candidate === pinned ? undefined : candidate);
    if (candidate === pinned) {
      return;
    }
    const checker = createNotebookChecker({resolve: host.resolve});
    checkerRef.current = checker;
    dispatch(packageVersionCheckStarted(checkId));
    try {
      const notebook = api.readNotebook();
      const snapshot = writeNotebookFile(notebook);
      const preview = await previewPackageVersion(checker, notebook, source, name, candidate);
      if (requestId !== requestRef.current) {
        return;
      }
      dispatch(packageVersionCheckApplied(checkId));
      const brokenCells = applyPreview(api, preview, snapshot);
      announce(brokenCells.length > 0 ? `Breaks ${brokenCells.join(', ')}.` : `Pinned ${name} ${candidate}.`);
    } catch (error) {
      if (requestId === requestRef.current) {
        const message = error instanceof Error ? error.message : String(error);
        setProblem(message);
        announce(message);
        dispatch(packageVersionCheckEnded(checkId));
      }
    } finally {
      checker.dispose();
      if (requestId === requestRef.current) {
        checkerRef.current = undefined;
      }
    }
  };
  return {optimistic: isPending ? optimistic : undefined, isPending, problem, pick};
}

/*
 * Helpers.
 */

/** @sideEffect Applies the checked version only while its captured notebook is still current. */
function applyPreview(api: DraftActionApi, preview: PackagePreview, snapshot: string): readonly string[] {
  if (preview.kind === 'unavailable') {
    throw new Error(preview.message);
  }
  if (writeNotebookFile(api.readNotebook()) !== snapshot) {
    throw new Error('The notebook changed. Choose the version again to check it.');
  }
  if (api.applySaved(preview.notebook) !== 'applied') {
    throw new Error("This notebook couldn't take the changed pin. Reopen it and try again.");
  }
  return preview.brokenCells;
}
