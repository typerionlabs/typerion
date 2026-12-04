import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {crc32} from 'node:zlib';

import type {PythonPackageResolution} from '@typerionlabs/python';
import {describe, expect, it, vi} from 'vite-plus/test';

import {buildNotebook} from '#/buildNotebook.ts';
import {createCompileTools} from '#/compileTools.ts';
import {loadCompileTools} from '#/node.ts';
import {
  computeImportedCranLockProblems,
  computeNotebookPackageConflicts,
  computePythonNotebookPackageConflicts
} from '#/notebookImportPackages.ts';
import {
  publishImportNotebook,
  readFixtureNotebookImports,
  readImportNotebook
} from '#/notebookImports.fixture.ts';
import {loadPythonChecker} from '#/pythonChecker/pythonChecker.ts';
import {createPythonPackageTools} from '#/pythonChecker/pythonPackages.ts';
import {computePythonClosureDigest} from '#/pythonLock.ts';
import {loadTsrsChecker} from '#/tsrsChecker.ts';
import type {AcquiredNotebook} from '#/types/notebookImports.ts';

vi.mock('@typerionlabs/python/distribution', () => ({
  readPyodideDistribution: vi.fn().mockResolvedValue({
    lock: {},
    packages: new Map(),
    modules: new Set()
  })
}));

const ENTRY = 'typerion:lab/example';

describe('notebook native package conflicts', () => {
  it('rejects a fresh root closure conflicting with a captured Python closure', async () => {
    const rootWheel = wheelFixture('root-package', '1.0.0', 'shared-dep == 2.0.0');
    const childWheel = wheelFixture('child-package', '1.0.0', 'shared-dep == 1.0.0');
    const sharedOne = wheelFixture('shared-dep', '1.0.0');
    const sharedTwo = wheelFixture('shared-dep', '2.0.0');
    const childRoot = {version: childWheel.version, sha256: childWheel.sha256, isRoot: true as const};
    const childDependency = {version: sharedOne.version, sha256: sharedOne.sha256};
    const digest = await computePythonClosureDigest([
      [childWheel.name, childRoot],
      [sharedOne.name, childDependency]
    ]);
    const imported = await node(
      ENTRY,
      `---
typerion: 1
---

\`\`\`py {#result}
from child_package import value
__all__ = ["value"]
\`\`\`

\`\`\`toml {.lock}
[pypi]
child-package = {version = "1.0.0", sha256 = "${childWheel.sha256}"}
[resolved.pypi]
child-package = {version = "1.0.0", sha256 = "${childWheel.sha256}", root = true, closure_sha256 = "${digest}"}
shared-dep = {version = "1.0.0", sha256 = "${sharedOne.sha256}"}
\`\`\`
`
    );
    const root = readImportNotebook(`---
typerion: 1
title: Root
---

\`\`\`py {#native}
from root_package import value
__all__ = ["value"]
\`\`\`

\`\`\`ts {#use}
import {value} from '${ENTRY}';
export {value};
\`\`\`

\`\`\`toml {.lock}
[pypi]
root-package = "1.0.0"
\`\`\`
`);
    const wheels = [childWheel, sharedOne];
    const fetchFile: typeof fetch = async input => {
      const url = input instanceof Request ? input.url : String(input);
      const artifact = wheels.find(wheel => wheel.url === url);
      if (artifact !== undefined) {
        return new Response(artifact.bytes);
      }
      const release = wheels.find(
        wheel => url === `https://pypi.org/pypi/${wheel.name}/${wheel.version}/json`
      );
      if (release !== undefined) {
        return Response.json({
          info: {version: release.version},
          urls: [
            {
              filename: `${release.name.replaceAll('-', '_')}-${release.version}-py3-none-any.whl`,
              url: release.url,
              packagetype: 'bdist_wheel',
              digests: {sha256: release.sha256}
            }
          ]
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };
    const resolution: PythonPackageResolution = {wheels: [rootWheel, sharedTwo], pyodide: []};
    const resolve = vi.fn(async () => resolution);
    const checker = await loadTsrsChecker(
      await readFile(new URL('./vendor/tsrs/tsrs.wasm', import.meta.url))
    );
    const tools = createCompileTools(
      checker,
      fetchFile,
      async () => loadPythonChecker(await readFile(new URL('./vendor/ty/ty.wasm', import.meta.url))),
      async () => ({resolve})
    );
    const result = await buildNotebook(tools, root, async () => ({
      kind: 'notebook',
      snapshot: imported.snapshot
    }));

    expect(resolve).toHaveBeenCalledWith(['root-package==1.0.0'], []);
    expect(result.packageFailures).toEqual([]);
    expect(result.built).toBeUndefined();
    expect(result.problems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'notebook',
          severity: 'error',
          code: 'notebook-package-conflict',
          message: expect.stringMatching(/shared-dep/)
        })
      ])
    );
    const conflict = result.problems.find(problem => problem.code === 'notebook-package-conflict');
    expect(conflict?.message).toContain('Root');
    expect(conflict?.message).toContain(ENTRY);
    expect(conflict?.message).toContain('1.0.0');
    expect(conflict?.message).toContain('2.0.0');
  });

  it('compares normalized admitted versions and reports each version conflict once', async () => {
    const one = await preparedPythonWheel('1.0.0');
    const two = await preparedPythonWheel('2.0.0');
    const first = await node(ENTRY, two.source);
    const same = await node('typerion:lab/other', two.source);
    const problems = computePythonNotebookPackageConflicts(one.notebook, one.packages, [
      {node: first, packages: two.packages},
      {node: same, packages: two.packages}
    ]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({
      kind: 'notebook',
      severity: 'error',
      code: 'notebook-package-conflict'
    });
    expect(problems[0]?.message).toContain('shared-dep');
    expect(problems[0]?.message).toContain('Root');
    expect(problems[0]?.message).toContain(ENTRY);
    expect(problems[0]?.message).toContain('1.0.0');
    expect(problems[0]?.message).toContain('2.0.0');
    expect(
      computePythonNotebookPackageConflicts(two.notebook, two.packages, [
        {node: first, packages: two.packages},
        {node: same, packages: two.packages}
      ])
    ).toEqual([]);
  });

  it('distinguishes different snapshots of one publication for R conflicts', async () => {
    const first = await node(ENTRY, source('r', '[cran]\nglue = "1"'));
    const second = await node(ENTRY, source('r', '[resolved.cran]\nglue = "2"'));
    const problems = computeNotebookPackageConflicts(readImportNotebook(source('ts', '')), [first, second]);
    expect(problems).toHaveLength(1);
    expect(problems[0]?.message).toContain('cran package glue');
    expect(problems[0]?.message).toContain(`${ENTRY} (${first.snapshot.sha256}) requires 1`);
    expect(problems[0]?.message).toContain(`${ENTRY} (${second.snapshot.sha256}) requires 2`);
  });

  // Its pair at run time is runtimeDependencies.test.ts's refusal of the same lock in the editor.
  it("reports an imported CRAN version the run would refuse, naming the notebook, with its author's remedy", async () => {
    const imported = await node(ENTRY, source('r', '[cran]\nglue = "not a version"'));
    expect(computeImportedCranLockProblems([imported])).toEqual([
      {
        kind: 'notebook',
        severity: 'error',
        code: 'notebook-import-lock',
        message: `\`${ENTRY}\`: The lock's CRAN version for \`glue\`, \`not a version\`, isn't a version, so its R cells can't run here. Its author needs to fix its lock. Import it again once they have.`
      }
    ]);
  });

  it('reports an imported CRAN name the run would refuse', async () => {
    const imported = await node(ENTRY, source('r', '[resolved.cran]\n"9glue" = "1.8.0"'));
    expect(computeImportedCranLockProblems([imported])[0]?.message).toBe(
      `\`${ENTRY}\`: The lock's CRAN package \`9glue\` isn't a package name, so its R cells can't run here. Its author needs to fix its lock. Import it again once they have.`
    );
  });

  it('passes a valid imported CRAN lock, and one whose notebook has no R cell', async () => {
    const valid = await node(ENTRY, source('r', '[cran]\nglue = "1.8.0"\n[resolved.cran]\ncli = "3.6-6"'));
    const noR = await node('typerion:lab/other', source('ts', '[cran]\nglue = "not a version"'));
    expect(computeImportedCranLockProblems([valid, noR])).toEqual([]);
  });

  it('ignores npm and locks for native languages without selected cells', async () => {
    const root = readImportNotebook(
      source('py', '[npm]\nchart = "1"\n[pypi]\npkg = "1"\n[cran]\nglue = "1"')
    );
    const imported = await node(
      ENTRY,
      source('r', '[npm]\nchart = "2"\n[pypi]\npkg = "2"\n[cran]\nglue = "2"')
    );
    expect(computeNotebookPackageConflicts(root, [imported])).toEqual([]);
  });

  it('ignores a saved Python closure when the root has no active Python packages', async () => {
    const captured = await preparedPythonWheel('1.0.0');
    const imported = await node(ENTRY, captured.source);
    const root = readImportNotebook(source('py', '[resolved.pypi]\nshared-dep = "2.0.0"', 'Root'));
    const packages = await createPythonPackageTools(async () => {
      throw new Error('An unused lock must not fetch packages.');
    }).prepare(root);
    expect(packages.environment).toBeUndefined();
    expect(
      computePythonNotebookPackageConflicts(root, packages, [{node: imported, packages: captured.packages}])
    ).toEqual([]);
  });
  it('compares the CRAN root version that actual run planning installs', async () => {
    const imported = await node(ENTRY, source('r', '[cran]\nglue = "2.0.0"'));
    const root = readImportNotebook(`---
typerion: 1
title: Root
---

\`\`\`r {#native}
#' @export
value <- 1
\`\`\`

\`\`\`ts {#use}
import {value} from '${ENTRY}';
export {value};
\`\`\`

\`\`\`toml {.lock}
[cran]
glue = "1.0.0"
[resolved.cran]
glue = "2.0.0"
\`\`\`
`);
    const tools = await loadCompileTools({
      fetch: async () => {
        throw new Error('Unexpected fetch');
      }
    });
    const result = await buildNotebook(tools, root, async () => ({
      kind: 'notebook',
      snapshot: imported.snapshot
    }));
    expect(result.problems).toEqual(
      expect.arrayContaining([expect.objectContaining({code: 'notebook-package-conflict'})])
    );
    expect(result.built).toBeUndefined();
  });
});

async function preparedPythonWheel(version: string) {
  const wheel = wheelFixture('shared-dep', version);
  const pin = {version, sha256: wheel.sha256, isRoot: true as const};
  const digest = await computePythonClosureDigest([['shared-dep', pin]]);
  const text = `---
typerion: 1
title: Root
---

\`\`\`py {#result}
from shared_dep import value
__all__ = ["value"]
\`\`\`

\`\`\`toml {.lock}
[pypi]
"Shared_Dep" = {version = "${version}", sha256 = "${wheel.sha256}"}
[resolved.pypi]
"Shared_Dep" = {version = "${version}", sha256 = "${wheel.sha256}", root = true, closure_sha256 = "${digest}"}
\`\`\`
`;
  const notebook = readImportNotebook(text);
  const fetchFile: typeof fetch = async input => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === wheel.url) {
      return new Response(wheel.bytes);
    }
    if (url === `https://pypi.org/pypi/shared-dep/${version}/json`) {
      return Response.json({
        info: {version},
        urls: [
          {
            filename: `shared_dep-${version}-py3-none-any.whl`,
            url: wheel.url,
            packagetype: 'bdist_wheel',
            digests: {sha256: wheel.sha256}
          }
        ]
      });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
  const packages = await createPythonPackageTools(fetchFile).prepare(notebook, 'locked');
  expect(packages.packageFailures).toEqual([]);
  expect(packages.environment?.wheels).toEqual([
    expect.objectContaining({name: 'shared-dep', version, sha256: wheel.sha256})
  ]);
  return {source: text, notebook, packages};
}

function source(language: 'py' | 'r' | 'ts', lock: string, title = ''): string {
  const bodies = {
    py: "__all__ = ['value']\nvalue = 1",
    r: "#' @export\nvalue <- 1",
    ts: 'export const value = 1;'
  };
  const lockBlock = lock === '' ? '' : `\n\`\`\`toml {.lock}\n${lock}\n\`\`\`\n`;
  return `---\ntyperion: 1\ntitle: ${JSON.stringify(title)}\n---\n\n\`\`\`${language} {#result}\n${bodies[language]}\n\`\`\`\n${lockBlock}`;
}

async function node(specifier: string, text: string): Promise<AcquiredNotebook> {
  const snapshot = await publishImportNotebook(text);
  const notebook = readImportNotebook(text);
  return {
    key: JSON.stringify([specifier, snapshot.sha256]),
    specifier,
    snapshot,
    notebook,
    entryCell: 'result',
    sourceImports: await readFixtureNotebookImports(notebook),
    imports: new Map()
  };
}

function wheelFixture(name: string, version: string, dependency?: string) {
  const module = name.replaceAll('-', '_');
  const metadata = [
    'Metadata-Version: 2.1',
    `Name: ${name}`,
    `Version: ${version}`,
    ...(dependency === undefined ? [] : [`Requires-Dist: ${dependency}`]),
    ''
  ].join('\n');
  const files = [
    [`${module}.py`, 'value = 1\n'],
    [`${module}-${version}.dist-info/METADATA`, metadata],
    [`${module}-${version}.dist-info/WHEEL`, 'Wheel-Version: 1.0\nRoot-Is-Purelib: true\nTag: py3-none-any\n']
  ] as const;
  const archive = files.reduce<{
    readonly local: readonly Buffer[];
    readonly central: readonly Buffer[];
    readonly offset: number;
  }>(
    (state, [path, source]) => {
      const filename = Buffer.from(path);
      const data = Buffer.from(source);
      const checksum = crc32(data);
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt32LE(checksum, 14);
      local.writeUInt32LE(data.length, 18);
      local.writeUInt32LE(data.length, 22);
      local.writeUInt16LE(filename.length, 26);
      const central = Buffer.alloc(46);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt16LE(20, 4);
      central.writeUInt16LE(20, 6);
      central.writeUInt32LE(checksum, 16);
      central.writeUInt32LE(data.length, 20);
      central.writeUInt32LE(data.length, 24);
      central.writeUInt16LE(filename.length, 28);
      central.writeUInt32LE(state.offset, 42);
      return {
        local: [...state.local, local, filename, data],
        central: [...state.central, central, filename],
        offset: state.offset + local.length + filename.length + data.length
      };
    },
    {local: [], central: [], offset: 0}
  );
  const directory = Buffer.concat(archive.central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(archive.offset, 16);
  const bytes = new Uint8Array(Buffer.concat([...archive.local, directory, end]));
  return {
    name,
    version,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    url: `https://files.pythonhosted.org/${module}-${version}-py3-none-any.whl`,
    bytes
  };
}
