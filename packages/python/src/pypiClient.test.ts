import {describe, expect, it, vi} from 'vite-plus/test';

import {PythonPackageError} from '#/packageErrors.ts';
import {createPypiClient, createPythonProjectFinder} from '#/pypiClient.ts';

const NAME = 'example-project';
const VERSION = '1.2.3';
const HASH = 'a'.repeat(64);
const OTHER_HASH = 'b'.repeat(64);
const PIN = {version: VERSION, sha256: HASH};
const RELEASE_URL = `https://pypi.org/pypi/${NAME}/${VERSION}/json`;
const WHEEL_URL = `https://files.pythonhosted.org/example_project-${VERSION}-py3-none-any.whl`;

function artifact(filename: string, sha256 = HASH, packagetype = 'bdist_wheel') {
  return {filename, url: WHEEL_URL, packagetype, digests: {sha256}};
}

function release(urls: readonly unknown[], version = VERSION) {
  return {info: {version}, urls};
}

function clientFor(metadata: unknown) {
  return createPypiClient((async () => Response.json(metadata)) as typeof fetch);
}

describe('locked PyPI releases', () => {
  it('uses the exact release and the matching hash, not the first wheel or a newer version', async () => {
    const client = createPypiClient((async (request: Request) => {
      if (request.url !== RELEASE_URL) {
        return Response.json(release([artifact('example_project-9.0.0-py3-none-any.whl')], '9.0.0'));
      }
      return Response.json(
        release([
          {...artifact('example_project-1.2.3-py2-none-any.whl', OTHER_HASH), url: `${WHEEL_URL}.wrong`},
          artifact('example_project-1.2.3-py3-none-any.whl')
        ])
      );
    }) as typeof fetch);

    await expect(client.locate(NAME, PIN)).resolves.toEqual({name: NAME, ...PIN, url: WHEEL_URL});
  });

  it('does not replace a stale lock digest with a release digest', async () => {
    const client = clientFor(release([artifact('example_project-1.2.3-py3-none-any.whl', OTHER_HASH)]));

    await expect(client.locate(NAME, PIN)).rejects.toMatchObject({code: 'integrity'});
  });

  it.each([
    artifact('example_project-1.2.3.tar.gz', HASH, 'sdist'),
    artifact('example_project-1.2.3-cp314-cp314-manylinux_x86_64.whl')
  ])('refuses the locked unsupported artifact $filename', async file => {
    const client = clientFor(release([file]));

    await expect(client.locate(NAME, PIN)).rejects.toMatchObject({code: 'unsupported-wheel'});
  });

  it('does not substitute a different pure wheel for a locked platform wheel', async () => {
    const client = clientFor(
      release([
        artifact('example_project-1.2.3-py3-none-any.whl', OTHER_HASH),
        artifact('example_project-1.2.3-cp314-cp314-manylinux_x86_64.whl')
      ])
    );

    await expect(client.locate(NAME, PIN)).rejects.toMatchObject({code: 'unsupported-wheel'});
  });

  it('reports a removed exact release even if the project has another version', async () => {
    const client = createPypiClient((async (request: Request) =>
      request.url === RELEASE_URL
        ? new Response(null, {status: 404})
        : Response.json(
            release([artifact('example_project-9.0.0-py3-none-any.whl')], '9.0.0')
          )) as typeof fetch);

    await expect(client.locate(NAME, PIN)).rejects.toMatchObject({
      code: 'missing-release',
      message: expect.stringContaining(`${NAME}@${VERSION}`)
    });
  });

  it('refuses a release response for another version', async () => {
    const client = clientFor(release([artifact('example_project-1.2.3-py3-none-any.whl')], '9.0.0'));

    await expect(client.locate(NAME, PIN)).rejects.toMatchObject({code: 'invalid-metadata'});
  });

  it('reports a release without downloadable artifacts', async () => {
    await expect(clientFor(release([])).locate(NAME, PIN)).rejects.toMatchObject({code: 'unsupported-wheel'});
  });
});

describe('PyPI metadata boundary', () => {
  it.each([
    null,
    {info: {version: VERSION}, urls: {}},
    release([{...artifact('example.whl'), digests: {sha256: 'not-a-digest'}}]),
    release([{...artifact('example.whl'), url: 'javascript:alert(1)'}]),
    release([{...artifact('example.whl'), url: 'not a URL'}]),
    release([{...artifact('example.whl'), url: 'https://user:secret@example.com/wheel.whl'}]),
    release([{filename: 'example.whl', url: WHEEL_URL, digests: {sha256: HASH}}])
  ])('rejects malformed consumed metadata %#', async metadata => {
    await expect(clientFor(metadata).locate(NAME, PIN)).rejects.toMatchObject({
      code: 'invalid-metadata',
      message: expect.stringContaining(`${NAME}@${VERSION}`)
    });
  });

  it('wraps unreadable JSON as metadata failure', async () => {
    const client = createPypiClient((async () => new Response('{')) as typeof fetch);

    await expect(client.locate(NAME, PIN)).rejects.toMatchObject({code: 'invalid-metadata'});
  });

  it('preserves the network cause and package identity', async () => {
    const cause = new TypeError('offline');
    const client = createPypiClient((async () => {
      throw cause;
    }) as typeof fetch);

    await expect(client.locate(NAME, PIN)).rejects.toMatchObject({
      code: 'network',
      cause,
      message: expect.stringContaining(`${NAME}@${VERSION}`)
    });
  });

  it('distinguishes server failures from missing releases', async () => {
    const client = createPypiClient((async () => new Response(null, {status: 503})) as typeof fetch);

    await expect(client.locate(NAME, PIN)).rejects.toMatchObject({code: 'network'});
  });
});

describe('finding the project an import names', () => {
  it("pins the newest release's pure-Python wheel, asking PyPI once a session", async () => {
    const fetchFile = vi.fn(async () =>
      Response.json(
        release([
          artifact('example_project-1.2.3.tar.gz', OTHER_HASH, 'sdist'),
          artifact('example_project-1.2.3-py3-none-any.whl')
        ])
      )
    );
    const find = createPythonProjectFinder(fetchFile as unknown as typeof fetch);

    await expect(find(NAME)).resolves.toEqual({name: NAME, ...PIN, url: WHEEL_URL});
    await find(NAME);

    expect(fetchFile).toHaveBeenCalledOnce();
  });

  it.each([
    [
      'no such project',
      () => new Response('', {status: 404}),
      'missing-project',
      `\`${NAME}\` is not a Pyodide package or a PyPI project.`
    ],
    [
      'a newest release with no pure-Python wheel',
      () => Response.json(release([artifact('example_project-1.2.3-cp312-cp312-manylinux_x86_64.whl')])),
      'unsupported-wheel',
      `\`${NAME}\` ${VERSION} has no pure-Python wheel on PyPI, so it cannot run in the browser.`
    ],
    [
      'PyPI answering with an error',
      () => new Response('', {status: 503}),
      'network',
      `PyPI could not be reached for \`${NAME}\`.`
    ]
  ])('refuses %s in the words the prototype used', async (_case, answer, code, message) => {
    const find = createPythonProjectFinder((async () => answer()) as unknown as typeof fetch);

    await expect(find(NAME)).rejects.toEqual(expect.objectContaining({code, message}));
  });

  it('asks again after PyPI could not be reached, and keeps a refusal that PyPI gave', async () => {
    const answers = [
      () => Promise.reject(new TypeError('Failed to fetch')),
      () => Promise.resolve(Response.json(release([artifact('example_project-1.2.3-py3-none-any.whl')]))),
      () => Promise.resolve(new Response('', {status: 404}))
    ];
    const fetchFile = vi.fn(async () => (answers.shift() ?? answers[0])?.());
    const find = createPythonProjectFinder(fetchFile as unknown as typeof fetch);

    await expect(find(NAME)).rejects.toBeInstanceOf(PythonPackageError);
    await expect(find(NAME)).resolves.toMatchObject({version: VERSION});
    await expect(find('missing_project')).rejects.toMatchObject({code: 'missing-project'});
    await expect(find('missing_project')).rejects.toMatchObject({code: 'missing-project'});

    expect(fetchFile).toHaveBeenCalledTimes(3);
  });
});
