import {expect, test} from 'vite-plus/test';

import {normalizePythonPackageName} from '#/packageNames.ts';

test('case and repeated separators cannot create independent pins for one distribution', () => {
  const spellings = ['Django_REST.Framework', 'django-rest-framework', 'DJANGO___REST...FRAMEWORK'];
  expect(new Set(spellings.map(normalizePythonPackageName))).toEqual(new Set(['django-rest-framework']));
});
