import {createHash} from 'node:crypto';

import * as v from 'valibot';
import {describe, expect, it} from 'vite-plus/test';

import {computePublishedNotebookHash} from '#/publicationHash.ts';
import {PublishedNotebookSnapshotSchema} from '#/schemas/notebook.ts';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const manifest = [
  {path: 'data/a.csv', sha256: HASH_A, bytes: 0},
  {path: 'data/b.csv', sha256: HASH_B, bytes: 42}
] as const;

// The hash accepts a canonical manifest: paths are unique and sorted by UTF-16 code units.
// The snapshot schema checks that precondition before a host's snapshot is used.
const snapshot = {source: 'notebook\r\n', sha256: HASH_A, manifest};

describe('computePublishedNotebookHash', () => {
  it('hashes the exact JSON-encoded source, newline, and canonical manifest text', async () => {
    const source = 'line\r\n"quoted"\\path\0🧭';
    const framed =
      '"line\\r\\n\\"quoted\\"\\\\path\\u0000🧭"\n' +
      '[{"path":"data/a.csv","sha256":"' +
      HASH_A +
      '","bytes":0},' +
      '{"path":"data/b.csv","sha256":"' +
      HASH_B +
      '","bytes":42}]';
    expect(await computePublishedNotebookHash(source, manifest)).toBe(
      createHash('sha256').update(framed, 'utf8').digest('hex')
    );
    expect(await computePublishedNotebookHash('', [])).toBe(
      createHash('sha256').update('""\n[]', 'utf8').digest('hex')
    );
  });

  it('writes manifest keys in fixed order regardless of input property order', async () => {
    const reordered = [
      {bytes: 0, sha256: HASH_A, path: 'data/a.csv'},
      {sha256: HASH_B, bytes: 42, path: 'data/b.csv'}
    ];
    expect(await computePublishedNotebookHash(snapshot.source, reordered)).toBe(
      await computePublishedNotebookHash(snapshot.source, manifest)
    );
  });

  it('includes attachment paths, hashes, and byte counts', async () => {
    const original = await computePublishedNotebookHash(snapshot.source, manifest);
    for (const entry of [
      {...manifest[0], path: 'data/aa.csv'},
      {...manifest[0], sha256: HASH_B},
      {...manifest[0], bytes: 1}
    ]) {
      expect(await computePublishedNotebookHash(snapshot.source, [entry, manifest[1]])).not.toBe(original);
    }
    expect(await computePublishedNotebookHash(snapshot.source, [manifest[0]])).not.toBe(original);
  });

  it('does not normalize source or attachment paths', async () => {
    const sources = ['a\nb', 'a\r\nb', 'a\rb', 'a\0b', 'a\\0b', 'é', 'e\u0301', '\ud800', '\ufffd'];
    const sourceHashes = await Promise.all(sources.map(source => computePublishedNotebookHash(source, [])));
    expect(new Set(sourceHashes).size).toBe(sources.length);

    const paths = ['é', 'e\u0301', 'name', 'name '];
    const pathHashes = await Promise.all(
      paths.map(path => computePublishedNotebookHash('', [{path, sha256: HASH_A, bytes: 0}]))
    );
    expect(new Set(pathHashes).size).toBe(paths.length);
  });
});

describe('PublishedNotebookSnapshotSchema', () => {
  it('accepts raw source and a canonical manifest in code-unit order', () => {
    expect(v.safeParse(PublishedNotebookSnapshotSchema, snapshot).success).toBe(true);
    expect(
      v.safeParse(PublishedNotebookSnapshotSchema, {
        source: '',
        sha256: HASH_B,
        manifest: [
          {path: 'data/Z.csv', sha256: HASH_A, bytes: 0},
          {path: 'data/a.csv', sha256: HASH_B, bytes: Number.MAX_SAFE_INTEGER},
          {path: 'data/a/b.csv', sha256: HASH_A, bytes: 1}
        ]
      }).success
    ).toBe(true);
  });

  it.each([
    ['data/../secret.csv', [{path: 'data/../secret.csv', sha256: HASH_A, bytes: 0}]],
    [
      'differ only in case',
      [
        {path: 'data/A.csv', sha256: HASH_A, bytes: 0},
        {path: 'data/a.csv', sha256: HASH_B, bytes: 0}
      ]
    ],
    [
      'spell one folder two ways',
      [
        {path: 'data/A/x.csv', sha256: HASH_A, bytes: 0},
        {path: 'data/a/y.csv', sha256: HASH_B, bytes: 0}
      ]
    ],
    [
      'needs a folder by that name',
      [
        {path: 'data/a', sha256: HASH_A, bytes: 0},
        {path: 'data/a/b.csv', sha256: HASH_B, bytes: 0}
      ]
    ]
  ])('refuses a manifest path the lock would refuse, saying %s', (named, entries) => {
    const parsed = v.safeParse(PublishedNotebookSnapshotSchema, {...snapshot, manifest: entries});
    expect(parsed.issues?.[0].message).toContain(named);
  });

  it('rejects unsorted and duplicate paths', () => {
    for (const entries of [
      [manifest[1], manifest[0]],
      [manifest[0], manifest[0]]
    ]) {
      expect(v.safeParse(PublishedNotebookSnapshotSchema, {...snapshot, manifest: entries}).success).toBe(
        false
      );
    }
  });

  it.each(['', 'a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'g'.repeat(64)])(
    'rejects malformed SHA-256 %s in the snapshot and manifest',
    sha256 => {
      expect(v.safeParse(PublishedNotebookSnapshotSchema, {...snapshot, sha256}).success).toBe(false);
      expect(
        v.safeParse(PublishedNotebookSnapshotSchema, {
          ...snapshot,
          manifest: [{...manifest[0], sha256}]
        }).success
      ).toBe(false);
    }
  );

  it.each([-1, 0.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity])('rejects invalid byte count %s', bytes => {
    expect(
      v.safeParse(PublishedNotebookSnapshotSchema, {
        ...snapshot,
        manifest: [{...manifest[0], bytes}]
      }).success
    ).toBe(false);
  });

  it('rejects unknown fields at both levels', () => {
    expect(v.safeParse(PublishedNotebookSnapshotSchema, {...snapshot, extra: true}).success).toBe(false);
    expect(
      v.safeParse(PublishedNotebookSnapshotSchema, {
        ...snapshot,
        manifest: [{...manifest[0], extra: true}]
      }).success
    ).toBe(false);
  });
});
