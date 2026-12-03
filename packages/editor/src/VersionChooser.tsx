import {useQuery} from '@tanstack/react-query';
import {createNotebookChecker, listPackageVersions} from '@typerionlabs/compiler/browser';
import {writeNotebookFile} from '@typerionlabs/format';
import {announce, Button, VersionSelect} from '@typerionlabs/ui';
import {useEffect, useId, useRef, useState} from 'react';

import {previewPackageVersion} from '#/checkedDependencies.ts';
import type {PackagePreview} from '#/checkedDependencies.ts';
import {useEditor} from '#/EditorProvider.tsx';
import {selectPackageChoice} from '#/state/dependencies.ts';
import {useEditorSelector} from '#/state/store.ts';
import type {DraftActionApi} from '#/types/draftActions.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

export type VersionChooserProps = {
  readonly api: DraftActionApi;
  readonly source: 'npm' | 'pypi';
  readonly name: string;
  readonly pinned: string;
  readonly description: string | undefined;
};

/*
 * Components.
 */

/** Lists versions on intent and checks a selection before applying it to the current notebook. */
export function VersionChooser(props: VersionChooserProps) {
  const {name, source, pinned, description} = props;
  const {listing, hasPressed, request} = useVersionListing(source, name);
  const {isApplying, problem, pick} = useVersionChange(props);
  const selectRef = useRef<HTMLSelectElement>(null);
  const descriptionId = useId();
  const choosing = useEditorSelector(selectPackageChoice);
  useEffect(() => {
    if (choosing?.source === source && choosing.name === name) {
      selectRef.current?.focus();
    }
  }, [choosing, source, name]);
  const versions = [...new Set([pinned, ...(listing.data ?? [])])];
  const listingError = hasPressed ? listing.error?.message : undefined;
  const message = problem ?? listingError ?? description;
  return (
    <>
      <VersionSelect
        ref={selectRef}
        label={`${name}, pinned to ${pinned}. Change version`}
        value={pinned}
        options={versions.map(value => ({value, label: value}))}
        onChange={candidate => void pick(candidate)}
        isReady={listing.data !== undefined}
        isPending={isApplying || (hasPressed && listing.isFetching)}
        onIntent={intent => {
          if (!isApplying) {
            request(intent);
          }
        }}
        descriptionId={descriptionId}
      />
      <p id={descriptionId} className={meta}>
        <span className={truncated} title={message}>
          {message}
        </span>
        {listingError !== undefined && (
          <Button size="sm" variant="text" onPress={() => request('press')}>
            Retry
          </Button>
        )}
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
  const [hasPressed, setHasPressed] = useState(false);
  const listing = useQuery({
    queryKey: ['package-versions', source, name],
    queryFn: () => listPackageVersions(source, name),
    enabled: hasIntent,
    staleTime: Infinity,
    retry: false
  });
  useEffect(() => {
    if (hasPressed && listing.data !== undefined) {
      announce(`Versions of ${name} are ready. Press again to choose.`);
    }
  }, [hasPressed, listing.data, name]);
  const request = (intent: 'hover' | 'press'): void => {
    setHasIntent(true);
    if (intent === 'press') {
      setHasPressed(true);
      announce(`Loading the versions of ${name}…`);
      if (listing.isError) {
        void listing.refetch();
      }
    }
  };
  return {listing, hasPressed, request};
}

function useVersionChange({api, source, name, pinned}: VersionChooserProps) {
  const {host} = useEditor();
  const [checker] = useState(() => createNotebookChecker({resolve: host.resolve}));
  const [isApplying, setIsApplying] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const requestRef = useRef(0);
  useEffect(
    () => () => {
      requestRef.current += 1;
      checker.dispose();
    },
    [checker]
  );
  const pick = async (candidate: string): Promise<void> => {
    if (candidate === pinned || isApplying) {
      return;
    }
    const requestId = ++requestRef.current;
    setIsApplying(true);
    setProblem(undefined);
    announce(`Checking the notebook with ${candidate}…`);
    try {
      const notebook = api.readNotebook();
      const snapshot = writeNotebookFile(notebook);
      const preview = await previewPackageVersion(checker, notebook, source, name, candidate);
      if (requestId !== requestRef.current) {
        return;
      }
      const brokenCells = applyPreview(api, preview, snapshot);
      announce(brokenCells.length > 0 ? `Breaks ${brokenCells.join(', ')}.` : `Pinned ${name} ${candidate}.`);
    } catch (error) {
      if (requestId === requestRef.current) {
        const message = error instanceof Error ? error.message : String(error);
        setProblem(message);
        announce(message);
      }
    } finally {
      if (requestId === requestRef.current) {
        setIsApplying(false);
      }
    }
  };
  return {isApplying, problem, pick};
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
