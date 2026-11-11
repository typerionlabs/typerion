import {strToU8, zipSync} from 'fflate';
import {describe, expect, it} from 'vite-plus/test';

import {PythonPackageError} from '#/packageErrors.ts';
import type {PythonWheel} from '#/types/packages.ts';
import {checkWheelProvidesModule, createPythonWheelClient} from '#/wheels.ts';

const PACKAGE = {
  name: 'different-project-name',
  version: '1.2.3',
  url: 'https://files.pythonhosted.org/different_project_name-1.2.3-py3-none-any.whl'
};

const MAX_SOURCE_FILE_BYTES = 8_000_000;
const MAX_WHEEL_SOURCE_BYTES = 32_000_000;
const MAX_WHEEL_FILES = 5000;
const SOURCE_BUDGET_TEST_TIMEOUT_MS = 30_000;
const ZIP_IS_LITTLE_ENDIAN = true;
const ZIP_END_BYTES = 22;
const ZIP_DIRECTORY_ENTRY_BYTES = 46;
const ZIP64_END_BYTES = 56;
const ZIP64_LOCATOR_BYTES = 20;
const ZIP64_VERSION = 45;
const ZIP_END_SIGNATURE = 0x06054b50;
const ZIP64_END_SIGNATURE = 0x06064b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP_WORD_SENTINEL = 0xffff;
const ZIP_DWORD_SENTINEL = 0xffffffff;

function archive(files: Readonly<Record<string, string>>): Uint8Array<ArrayBuffer> {
  return zipSync(Object.fromEntries(Object.entries(files).map(([path, source]) => [path, strToU8(source)])));
}

async function wheelFor(bytes: Uint8Array<ArrayBuffer>): Promise<PythonWheel> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return {...PACKAGE, sha256: Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')};
}

function offlineClient() {
  return createPythonWheelClient((async () => {
    throw new Error('This test supplies the resolver-owned wheel bytes.');
  }) as typeof fetch);
}

describe('verified wheel sources', () => {
  it('reads real sources and runtime import roots rather than the project name or type-only files', async () => {
    const source = '\ufeff# café\r\nVALUE = "π"\r\n';
    const bytes = archive({
      'actual/__init__.py': source,
      'actual/__init__.pyi': 'VALUE: str\n',
      'actual/py.typed': '',
      'actual/resource.bin': 'not Python',
      'namespace/child/module.py': 'answer = 42\n',
      'single.py': 'pass\n',
      'only_stubs.pyi': 'value: int\n',
      'stub_package/__init__.pyi': 'value: int\n',
      'different_project_name-1.2.3.dist-info/top_level.txt': 'fictional\n',
      'different_project_name-1.2.3.dist-info/metadata.py': 'pass\n'
    });
    const contents = await offlineClient().read(await wheelFor(bytes), bytes);

    expect(contents.sources.get('actual/__init__.py')).toBe(source);
    expect(contents.sources.get('actual/__init__.pyi')).toBe('VALUE: str\n');
    expect(contents.sources.get('actual/py.typed')).toBe('');
    expect(contents.sources.has('actual/resource.bin')).toBe(false);
    expect(contents.modules).toEqual(new Set(['actual', 'namespace', 'single']));
    expect(() => checkWheelProvidesModule(contents, 'actual')).not.toThrow();
    expect(() => checkWheelProvidesModule(contents, 'namespace')).not.toThrow();
    expect(() => checkWheelProvidesModule(contents, PACKAGE.name)).toThrow(
      expect.objectContaining({code: 'module-mismatch'})
    );
    expect(() => checkWheelProvidesModule(contents, 'only_stubs')).toThrow(
      expect.objectContaining({code: 'module-mismatch'})
    );
  });

  it('spreads wheel library schemes into installed module paths but never installs scripts as modules', async () => {
    const bytes = archive({
      'example-1.2.3.data/purelib/relocated/__init__.py': 'value = 1\n',
      'example-1.2.3.data/purelib/relocated/py.typed': '',
      'example-1.2.3.data/platlib/other.py': 'value = 2\n',
      'example-1.2.3.data/scripts/command.py': 'print("hello")\n',
      'example-1.2.3.data/data/not_a_module.py': 'pass\n'
    });
    const contents = await offlineClient().read(await wheelFor(bytes), bytes);

    expect([...contents.sources]).toEqual([
      ['relocated/__init__.py', 'value = 1\n'],
      ['relocated/py.typed', ''],
      ['other.py', 'value = 2\n']
    ]);
    expect(contents.modules).toEqual(new Set(['relocated', 'other']));
  });

  it('refuses two wheel entries that would overwrite one installed source', async () => {
    const bytes = archive({
      'actual/__init__.py': 'value = "first"\n',
      'example-1.2.3.data/purelib/actual/__init__.py': 'value = "second"\n'
    });

    await expect(offlineClient().read(await wheelFor(bytes), bytes)).rejects.toMatchObject({
      code: 'invalid-wheel'
    });
  });

  it('keeps prototype-like import names as ordinary map and set entries', async () => {
    const bytes = archive({
      '__proto__/__init__.py': 'value = 1\n',
      'constructor.py': 'value = 2\n',
      'toString.py': 'value = 3\n'
    });
    const contents = await offlineClient().read(await wheelFor(bytes), bytes);

    expect(contents.sources.get('__proto__/__init__.py')).toBe('value = 1\n');
    expect(contents.modules).toEqual(new Set(['__proto__', 'constructor', 'toString']));
    expect(() => checkWheelProvidesModule(contents, '__proto__')).not.toThrow();
  });
});

describe('wheel requirements', () => {
  it("names every distribution its metadata requires, normalized, whatever the requirement's markers", async () => {
    const bytes = archive({
      'actual.py': 'pass\n',
      'actual-1.0.0.dist-info/METADATA': [
        'Metadata-Version: 2.1',
        'Name: actual',
        'Version: 1.0.0',
        'Requires-Dist: Idna (>=2.5)',
        'Requires-Dist: PySocks!=1.5.7; extra == "socks"',
        'Requires-Dist: typing_extensions; python_version < "3.8"',
        ''
      ].join('\n')
    });

    const contents = await offlineClient().read(await wheelFor(bytes), bytes);

    expect(contents.requires).toEqual(new Set(['idna', 'pysocks', 'typing-extensions']));
  });

  it('refuses metadata past the size of any real one before inflating it', async () => {
    const bytes = archive({
      'actual.py': 'pass\n',
      'actual-1.0.0.dist-info/METADATA': `Name: actual\n${'#'.repeat(MAX_SOURCE_FILE_BYTES + 1)}`
    });

    await expect(offlineClient().read(await wheelFor(bytes), bytes)).rejects.toMatchObject({
      code: 'source-limit'
    });
  });
});

describe('wheel integrity boundary', () => {
  it('checks downloaded bytes against the lock before reading the archive', async () => {
    const admitted = archive({'actual.py': 'value = 1\n'});
    const substituted = archive({'actual.py': 'value = 2\n'});
    const client = createPythonWheelClient((async () => new Response(substituted)) as typeof fetch);

    await expect(client.read(await wheelFor(admitted))).rejects.toMatchObject({
      code: 'integrity',
      message: expect.stringContaining(`${PACKAGE.name}@${PACKAGE.version}`)
    });
  });

  it('checks native resolver-supplied bytes too, before trying to parse even an invalid zip', async () => {
    const admitted = archive({'actual.py': 'pass\n'});
    const invalidZip = strToU8('not a zip');

    await expect(offlineClient().read(await wheelFor(admitted), invalidZip)).rejects.toMatchObject({
      code: 'integrity'
    });
  });

  it('reads downloaded wheel sources after their digest passes', async () => {
    const bytes = archive({'actual.py': 'value = 42\n'});
    const client = createPythonWheelClient((async () => new Response(bytes)) as typeof fetch);
    const contents = await client.read(await wheelFor(bytes));

    expect(contents.sources.get('actual.py')).toBe('value = 42\n');
    expect(contents.modules.has('actual')).toBe(true);
  });

  it('reports malformed archives as wheel failures when the locked digest is correct', async () => {
    const bytes = strToU8('not a zip');

    await expect(offlineClient().read(await wheelFor(bytes), bytes)).rejects.toMatchObject({
      code: 'invalid-wheel'
    });
  });

  it.each([
    '../outside.py',
    '/absolute.py',
    'nested/../../outside.py',
    'nested\\outside.py',
    'C:/outside.py',
    'nested//outside.py',
    'nested/./outside.py',
    'bad\0name.py',
    '../ignored.bin'
  ])('refuses unsafe archive paths even for files that would not be extracted: %s', async path => {
    const bytes = archive({[path]: 'pass\n'});

    await expect(offlineClient().read(await wheelFor(bytes), bytes)).rejects.toMatchObject({
      code: 'invalid-wheel'
    });
  });
});

describe('wheel ZIP admission security', () => {
  it('refuses stored source whose actual size exceeds its declared expanded size', async () => {
    const bytes = zipSync({'module.py': strToU8('#'.repeat(MAX_SOURCE_FILE_BYTES + 1))}, {level: 0});
    const view = zipView(bytes);
    const directory = readZipDirectoryOffset(bytes);
    view.setUint32(22, 1, ZIP_IS_LITTLE_ENDIAN);
    view.setUint32(directory + 24, 1, ZIP_IS_LITTLE_ENDIAN);

    await expect(offlineClient().read(await wheelFor(bytes), bytes)).rejects.toMatchObject({
      code: 'invalid-wheel'
    });
  });

  it.each(['empty', 'prefix'] as const)(
    'refuses DEFLATE data that is longer than its advertised %s source',
    async variant => {
      const prefix = 'answer = 1\n';
      const source = `${prefix}other = "must survive"\n${'#'.repeat(128)}`;
      const bytes = archive({'module.py': source});
      const accepted = await offlineClient().read(await wheelFor(bytes), bytes);
      expect(accepted.sources.get('module.py')).toBe(source);
      const declaredSize = variant === 'empty' ? 0 : strToU8(prefix).byteLength;
      const view = zipView(bytes);
      const directory = readZipDirectoryOffset(bytes);
      expect(view.getUint16(8, ZIP_IS_LITTLE_ENDIAN)).toBe(8);
      view.setUint32(22, declaredSize, ZIP_IS_LITTLE_ENDIAN);
      view.setUint32(directory + 24, declaredSize, ZIP_IS_LITTLE_ENDIAN);

      await expect(offlineClient().read(await wheelFor(bytes), bytes)).rejects.toMatchObject({
        code: 'invalid-wheel'
      });
    }
  );

  it.each(['zero', 'one', 'short directory'] as const)(
    'refuses a %s end record that hides a later unsafe entry',
    async variant => {
      const bytes = archive({'module.py': 'answer = 1\n', '../hidden.bin': 'x'});
      const view = zipView(bytes);
      const end = bytes.length - ZIP_END_BYTES;
      view.setUint16(end + 8, variant === 'zero' ? 0 : 1, ZIP_IS_LITTLE_ENDIAN);
      view.setUint16(end + 10, variant === 'zero' ? 0 : 1, ZIP_IS_LITTLE_ENDIAN);
      if (variant === 'short directory') {
        const directory = readZipDirectoryOffset(bytes);
        const firstEntryBytes =
          ZIP_DIRECTORY_ENTRY_BYTES +
          view.getUint16(directory + 28, ZIP_IS_LITTLE_ENDIAN) +
          view.getUint16(directory + 30, ZIP_IS_LITTLE_ENDIAN) +
          view.getUint16(directory + 32, ZIP_IS_LITTLE_ENDIAN);
        view.setUint32(end + 12, firstEntryBytes, ZIP_IS_LITTLE_ENDIAN);
      }

      await expect(offlineClient().read(await wheelFor(bytes), bytes)).rejects.toMatchObject({
        code: 'invalid-wheel'
      });
    }
  );

  it('counts physical directory entries even when the advertised count hides an oversized archive', async () => {
    const bytes = archive(
      Object.fromEntries(
        Array.from({length: MAX_WHEEL_FILES + 1}, (_, index) => [`resource_${index}.bin`, 'x'])
      )
    );
    const end = bytes.length - ZIP_END_BYTES;
    const view = zipView(bytes);
    view.setUint16(end + 8, 1, ZIP_IS_LITTLE_ENDIAN);
    view.setUint16(end + 10, 1, ZIP_IS_LITTLE_ENDIAN);

    await expect(offlineClient().read(await wheelFor(bytes), bytes)).rejects.toMatchObject({
      code: 'source-limit'
    });
  });

  it.each(['ordinary', 'zip64'] as const)(
    'preserves a valid %s directory and refuses a forged count without dropping source',
    async kind => {
      const original = archive({'first.py': 'answer = 1\n', 'second.py': 'answer = 2\n'});
      const bytes = kind === 'zip64' ? asZip64(original) : original;
      const accepted = await offlineClient().read(await wheelFor(bytes), bytes);
      expect([...accepted.sources]).toEqual([
        ['first.py', 'answer = 1\n'],
        ['second.py', 'answer = 2\n']
      ]);
      const view = zipView(bytes);
      if (kind === 'zip64') {
        const end64 = original.length - ZIP_END_BYTES;
        view.setBigUint64(end64 + 24, 1n, ZIP_IS_LITTLE_ENDIAN);
        view.setBigUint64(end64 + 32, 1n, ZIP_IS_LITTLE_ENDIAN);
      } else {
        const end = bytes.length - ZIP_END_BYTES;
        view.setUint16(end + 8, 1, ZIP_IS_LITTLE_ENDIAN);
        view.setUint16(end + 10, 1, ZIP_IS_LITTLE_ENDIAN);
      }

      await expect(offlineClient().read(await wheelFor(bytes), bytes)).rejects.toMatchObject({
        code: 'invalid-wheel'
      });
    }
  );
});

describe('expanded Python source admission', () => {
  it(
    'accepts the exact file bound and refuses a compressed source one byte beyond it',
    async () => {
      const exact = archive({'module.py': '#'.repeat(MAX_SOURCE_FILE_BYTES)});
      const accepted = await offlineClient().read(await wheelFor(exact), exact);
      expect(accepted.sources.get('module.py')?.length).toBe(MAX_SOURCE_FILE_BYTES);
      const exceeded = archive({'module.py': '#'.repeat(MAX_SOURCE_FILE_BYTES + 1)});
      const wheel = await wheelFor(exceeded);
      expect(await readRefusal(() => offlineClient().read(wheel, exceeded))).toBe('source-limit');
    },
    SOURCE_BUDGET_TEST_TIMEOUT_MS
  );

  it(
    'refuses combined wheel source beyond the package bound without truncating earlier files',
    async () => {
      const source = '#'.repeat(MAX_SOURCE_FILE_BYTES);
      const files = Object.fromEntries(Array.from({length: 4}, (_, index) => [`module_${index}.py`, source]));
      const exact = archive(files);
      const accepted = await offlineClient().read(await wheelFor(exact), exact);
      expect([...accepted.sources.values()].reduce((total, value) => total + value.length, 0)).toBe(
        MAX_WHEEL_SOURCE_BYTES
      );
      const exceeded = archive({...files, 'last.py': '#'});
      const wheel = await wheelFor(exceeded);
      expect(await readRefusal(() => offlineClient().read(wheel, exceeded))).toBe('source-limit');
    },
    SOURCE_BUDGET_TEST_TIMEOUT_MS
  );

  it.each([MAX_WHEEL_FILES, MAX_WHEEL_FILES + 1])(
    'applies the %i-entry archive boundary before extraction',
    async count => {
      const bytes = archive(
        Object.fromEntries(Array.from({length: count}, (_, index) => [`resource_${index}.bin`, 'x']))
      );
      const wheel = await wheelFor(bytes);
      expect(await readRefusal(() => offlineClient().read(wheel, bytes))).toBe(
        count === MAX_WHEEL_FILES ? undefined : 'source-limit'
      );
    }
  );

  it(
    'shares the acquisition bound across independent wheels instead of restarting it for every read',
    async () => {
      const client = offlineClient();
      const source = '#'.repeat(MAX_SOURCE_FILE_BYTES);
      for (const packageName of ['first', 'second']) {
        const bytes = archive(
          Object.fromEntries(
            Array.from({length: 4}, (_, index) => [`${packageName}/module_${index}.py`, source])
          )
        );
        const wheel = {...(await wheelFor(bytes)), name: packageName};
        const accepted = await client.read(wheel, bytes);
        expect([...accepted.sources.values()].reduce((total, value) => total + value.length, 0)).toBe(
          MAX_WHEEL_SOURCE_BYTES
        );
      }
      const exceeded = archive({'third/module.py': '#'});
      const wheel = {...(await wheelFor(exceeded)), name: 'third'};
      expect(await readRefusal(() => client.read(wheel, exceeded))).toBe('source-limit');
    },
    SOURCE_BUDGET_TEST_TIMEOUT_MS
  );
});

function zipView(bytes: Uint8Array<ArrayBuffer>): DataView<ArrayBuffer> {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function readZipDirectoryOffset(bytes: Uint8Array<ArrayBuffer>): number {
  return zipView(bytes).getUint32(bytes.length - ZIP_END_BYTES + 16, ZIP_IS_LITTLE_ENDIAN);
}

function asZip64(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const end = bytes.length - ZIP_END_BYTES;
  const original = zipView(bytes);
  const count = original.getUint16(end + 10, ZIP_IS_LITTLE_ENDIAN);
  const directoryBytes = original.getUint32(end + 12, ZIP_IS_LITTLE_ENDIAN);
  const directory = original.getUint32(end + 16, ZIP_IS_LITTLE_ENDIAN);
  const result = new Uint8Array(bytes.length + ZIP64_END_BYTES + ZIP64_LOCATOR_BYTES);
  result.set(bytes.subarray(0, end));
  const view = zipView(result);
  view.setUint32(end, ZIP64_END_SIGNATURE, ZIP_IS_LITTLE_ENDIAN);
  view.setBigUint64(end + 4, BigInt(ZIP64_END_BYTES - 12), ZIP_IS_LITTLE_ENDIAN);
  view.setUint16(end + 12, ZIP64_VERSION, ZIP_IS_LITTLE_ENDIAN);
  view.setUint16(end + 14, ZIP64_VERSION, ZIP_IS_LITTLE_ENDIAN);
  view.setBigUint64(end + 24, BigInt(count), ZIP_IS_LITTLE_ENDIAN);
  view.setBigUint64(end + 32, BigInt(count), ZIP_IS_LITTLE_ENDIAN);
  view.setBigUint64(end + 40, BigInt(directoryBytes), ZIP_IS_LITTLE_ENDIAN);
  view.setBigUint64(end + 48, BigInt(directory), ZIP_IS_LITTLE_ENDIAN);
  const locator = end + ZIP64_END_BYTES;
  view.setUint32(locator, ZIP64_LOCATOR_SIGNATURE, ZIP_IS_LITTLE_ENDIAN);
  view.setBigUint64(locator + 8, BigInt(end), ZIP_IS_LITTLE_ENDIAN);
  view.setUint32(locator + 16, 1, ZIP_IS_LITTLE_ENDIAN);
  const finalEnd = locator + ZIP64_LOCATOR_BYTES;
  result.set(bytes.subarray(end), finalEnd);
  view.setUint32(finalEnd, ZIP_END_SIGNATURE, ZIP_IS_LITTLE_ENDIAN);
  view.setUint16(finalEnd + 8, ZIP_WORD_SENTINEL, ZIP_IS_LITTLE_ENDIAN);
  view.setUint16(finalEnd + 10, ZIP_WORD_SENTINEL, ZIP_IS_LITTLE_ENDIAN);
  view.setUint32(finalEnd + 12, ZIP_DWORD_SENTINEL, ZIP_IS_LITTLE_ENDIAN);
  view.setUint32(finalEnd + 16, ZIP_DWORD_SENTINEL, ZIP_IS_LITTLE_ENDIAN);
  return result;
}

async function readRefusal(read: () => Promise<unknown>): Promise<PythonPackageError['code'] | undefined> {
  try {
    await read();
    return undefined;
  } catch (cause) {
    if (!(cause instanceof PythonPackageError)) {
      throw cause;
    }
    return cause.code;
  }
}
