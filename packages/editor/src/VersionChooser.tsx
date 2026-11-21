import {useQuery} from '@tanstack/react-query';
import {createNotebookChecker, listPackageVersions} from '@typerionlabs/compiler/browser';
import {writeNotebookFile} from '@typerionlabs/format';
import {Button, NativeSelect} from '@typerionlabs/ui';
import {useEffect, useRef, useState} from 'react';

import {previewPackageVersion} from '#/checkedDependencies.ts';
import type {PackagePreview} from '#/checkedDependencies.ts';
import {useEditor} from '#/EditorProvider.tsx';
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
  readonly onDone: () => void;
};

type Check =
  | {readonly kind: 'idle'}
  | {readonly kind: 'checking'}
  | {readonly kind: 'finished'; readonly preview: PackagePreview; readonly snapshot: string};

/*
 * Components.
 */

/** Checks a candidate in isolation and keeps the saved pin until the author presses Use. */
export function VersionChooser(props: VersionChooserProps) {
  const {source, name, pinned, onDone} = props;
  const {version, check, problem, pick, useVersion} = useVersionPreview(props);
  const chooserRef = useRef<HTMLDivElement>(null);
  const listing = useQuery({
    queryKey: ['package-versions', source, name],
    queryFn: () => listPackageVersions(source, name),
    retry: false
  });
  useEffect(() => {
    chooserRef.current?.scrollIntoView({block: 'nearest'});
  }, []);
  const versions = [...new Set([pinned, ...(listing.data ?? [])])];
  return (
    <div
      ref={chooserRef}
      role="group"
      aria-label={`Version of ${name}`}
      className={content}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onDone();
        }
      }}
    >
      {listing.isPending && <p>Loading the versions of {name}…</p>}
      {listing.error !== null && <p role="alert">{listing.error.message}</p>}
      {listing.data !== undefined && (
        <NativeSelect
          label="Version"
          value={version}
          onChange={candidate => void pick(candidate)}
          options={versions.map(value => ({value, label: value === pinned ? `${value}, pinned` : value}))}
        />
      )}
      <p aria-live="polite">
        {check.kind === 'checking' && `Checking the notebook with ${version}…`}
        {check.kind === 'finished' && describePreview(check.preview)}
      </p>
      {problem !== undefined && <p role="alert">{problem}</p>}
      <div className={actions}>
        {check.kind === 'finished' && check.preview.kind === 'checked' && (
          <Button size="sm" variant="primary" onPress={useVersion}>
            Use {version}
          </Button>
        )}
        <Button size="sm" onPress={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/*
 * Styles.
 */

const content = css({display: 'flex', flexDirection: 'column', gap: 'field.gap', fontSize: 'hint'});
const actions = css({display: 'flex', flexWrap: 'wrap', gap: 'control.gap'});

/*
 * Hooks.
 */

function useVersionPreview({api, source, name, pinned, onDone}: VersionChooserProps) {
  const {host} = useEditor();
  const [checker] = useState(() => createNotebookChecker({resolve: host.resolve}));
  const [version, setVersion] = useState(pinned);
  const [check, setCheck] = useState<Check>({kind: 'idle'});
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
    const request = ++requestRef.current;
    setVersion(candidate);
    setProblem(undefined);
    if (candidate === pinned) {
      setCheck({kind: 'idle'});
      return;
    }
    setCheck({kind: 'checking'});
    try {
      const notebook = api.readNotebook();
      const snapshot = writeNotebookFile(notebook);
      const preview = await previewPackageVersion(checker, notebook, source, name, candidate);
      if (request === requestRef.current) {
        setCheck({kind: 'finished', preview, snapshot});
      }
    } catch (error) {
      if (request === requestRef.current) {
        setCheck({kind: 'idle'});
        setProblem(error instanceof Error ? error.message : String(error));
      }
    }
  };
  const useVersion = (): void => {
    try {
      applyPreview(api, check);
      onDone();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };
  return {version, check, problem, pick, useVersion};
}

/*
 * Helpers.
 */

/** @sideEffect Applies the preview only while its captured notebook is still current. */
function applyPreview(api: DraftActionApi, check: Check): void {
  if (check.kind !== 'finished' || check.preview.kind !== 'checked') {
    throw new Error('Check this version before using it.');
  }
  if (writeNotebookFile(api.readNotebook()) !== check.snapshot) {
    throw new Error('The notebook changed. Choose the version again to check it.');
  }
  if (api.applySaved(check.preview.notebook) !== 'applied') {
    throw new Error("This notebook couldn't take the changed pin. Reopen it and try again.");
  }
}

function describePreview(preview: PackagePreview): string {
  if (preview.kind === 'unavailable') {
    return preview.message;
  }
  if (preview.brokenCells.length > 0) {
    return `Breaks ${preview.brokenCells.join(', ')}.`;
  }
  return 'No cell gains an error.';
}
