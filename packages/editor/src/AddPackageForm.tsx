import {useQuery, useQueryClient} from '@tanstack/react-query';
import type {QueryClient} from '@tanstack/react-query';
import {findPackageVersions} from '@typerionlabs/compiler/browser';
import type {LockEcosystem, Notebook} from '@typerionlabs/format';
import {checkIsRProvidedPackage} from '@typerionlabs/format/cells';
import {CRAN_PACKAGE_NAME_PATTERN} from '@typerionlabs/format/cran-packages';
import {readPackageIndexInWorker} from '@typerionlabs/runtime/r-packages';
import {announce, Button, NativeSelect, TextField} from '@typerionlabs/ui';
import {useEffect, useRef, useState} from 'react';

import {computeAddedPackagePin} from '#/checkedDependencies.ts';
import type {DraftActionApi} from '#/types/draftActions.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type PackageListing = {readonly name: string; readonly versions: readonly string[]};
type FindableEcosystem = LockEcosystem;

/*
 * Components.
 */

/** Finds a package without editing the notebook until the author presses Pin. */
export function AddPackageForm({
  api,
  source,
  onDone
}: {
  readonly api: DraftActionApi;
  readonly source: LockEcosystem;
  readonly onDone: () => void;
}) {
  const [name, setName] = useState('');
  const [lookup, setLookup] = useState<string | undefined>();
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    formRef.current?.querySelector('input')?.focus({preventScroll: true});
  }, []);
  return (
    <form
      ref={formRef}
      aria-label="Add a package"
      className={content}
      onSubmit={event => {
        event.preventDefault();
        setLookup(name.trim());
      }}
    >
      <TextField
        label="Name"
        autoComplete="off"
        value={name}
        onChange={value => {
          setName(value);
          setLookup(undefined);
        }}
      />
      <div className={actions}>
        <Button size="sm" type="submit" isDisabled={name.trim() === ''}>
          Find
        </Button>
        <Button size="sm" onPress={onDone}>
          Cancel
        </Button>
      </div>
      {lookup !== undefined && (
        <PackageLookup key={lookup} name={lookup} source={source} api={api} onDone={onDone} />
      )}
    </form>
  );
}

function PackageLookup({
  name,
  source,
  api,
  onDone
}: {
  readonly name: string;
  readonly source: FindableEcosystem;
  readonly api: DraftActionApi;
  readonly onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const listing = useQuery({
    queryKey: ['package-find', source, name],
    queryFn: () => findPackage(queryClient, source, name),
    retry: false
  });
  const [selected, setSelected] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const version = selected ?? listing.data?.versions[0];
  const [pinning, setPinning] = useState(false);
  const pin = async (): Promise<void> => {
    if (pinning) {
      return;
    }
    setPinning(true);
    try {
      if (listing.data === undefined || version === undefined) {
        throw new Error('Find a package version before pinning it.');
      }
      const original = api.readNotebook();
      const next = computeAddedPackagePin(original, source, listing.data.name, version);
      const pinned = source === 'luarocks' ? await prepareLuaPin(api, original, next) : next;
      if (api.applySaved(pinned) !== 'applied') {
        throw new Error("This notebook couldn't take the new pin. Reopen it and try again.");
      }
      announce(`Pinned ${listing.data.name} ${version}.`);
      onDone();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setPinning(false);
    }
  };
  return (
    <div className={content}>
      {listing.isPending && <p role="status">Finding {name}…</p>}
      {listing.error !== null && <p role="alert">{listing.error.message}</p>}
      {listing.data !== undefined && version !== undefined && (
        <>
          <NativeSelect
            label="Version"
            value={version}
            onChange={setSelected}
            options={listing.data.versions.map(value => ({value, label: value}))}
          />
          <Button size="sm" variant="primary" onPress={pin} isDisabled={pinning}>
            Pin {listing.data.name}
          </Button>
        </>
      )}
      {problem !== undefined && <p role="alert">{problem}</p>}
    </div>
  );
}

/*
 * Styles.
 */

const content = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 'form.actions',
  fontSize: 'hint'
});
const actions = css({display: 'flex', flexWrap: 'wrap', gap: 'control.gap'});

/*
 * Helpers.
 */

/** @sideEffect Requests registry metadata, reusing webR's off-thread catalog across lookups. */
async function findPackage(
  queryClient: QueryClient,
  source: FindableEcosystem,
  name: string
): Promise<PackageListing> {
  if (source === 'luarocks') {
    // LuaRocks archive tooling loads only when an author manages Lua packages.
    const {listLuaPackageVersions} = await import('@typerionlabs/lua');
    const trimmed = name.trim();
    return {name: trimmed, versions: await listLuaPackageVersions(trimmed)};
  }
  if (source !== 'cran') {
    return findPackageVersions(source, name);
  }
  if (!CRAN_PACKAGE_NAME_PATTERN.test(name)) {
    throw new Error('Enter an R package name, without a version.');
  }
  if (checkIsRProvidedPackage(name)) {
    throw new Error(`${name} comes with R and needs no package pin.`);
  }
  const index = await queryClient.ensureQueryData({
    queryKey: ['cran-package-index'],
    queryFn: readPackageIndexInWorker,
    staleTime: Infinity,
    retry: false
  });
  if (index.size === 0) {
    throw new Error("webR's package index could not be read.");
  }
  const version = index.get(name);
  if (version === undefined) {
    throw new Error(`webR's build of CRAN has no package named ${name}.`);
  }
  return {name, versions: [version]};
}

/** @sideEffect Resolves and verifies the Lua package before changing the current notebook. */
async function prepareLuaPin(api: DraftActionApi, original: Notebook, next: Notebook): Promise<Notebook> {
  const {createLuaPackageResolver} = await import('@typerionlabs/lua');
  const resolved = await createLuaPackageResolver().prepare(next.lock);
  const current = api.readNotebook();
  if (JSON.stringify(current.lock) !== JSON.stringify(original.lock)) {
    throw new Error('The notebook changed while the package was being pinned. Try again.');
  }
  return {
    ...current,
    lock: {
      ...current.lock,
      packages: {...current.lock.packages, luarocks: resolved.packages},
      resolved: {...current.lock.resolved, luarocks: resolved.resolved}
    }
  };
}
