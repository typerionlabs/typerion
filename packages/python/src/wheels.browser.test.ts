import {strToU8, zipSync} from 'fflate';
import {expect, test} from 'vite-plus/test';

import {computeSha256} from '#/hash.ts';
import type {PythonWheel} from '#/types/packages.ts';
import {createPythonWheelClient} from '#/wheels.ts';

const ZIP_IS_LITTLE_ENDIAN = true;
const ZIP_END_BYTES = 22;
const ZIP_DIRECTORY_OFFSET_FIELD = 16;
const ZIP_LOCAL_ORIGINAL_SIZE_FIELD = 22;
const ZIP_COMPRESSION_FIELD = 8;
const DEFLATE_COMPRESSION = 8;
const ZIP_CENTRAL_ORIGINAL_SIZE_FIELD = 24;

for (const variant of ['empty', 'prefix'] as const) {
  test(`native ZIP: refuses a forged ${variant} DEFLATE size without truncating Python`, async () => {
    const prefix = 'answer = 1\n';
    const source = `${prefix}other = "must survive"\n`;
    const bytes = zipSync({'module.py': strToU8(source)});
    const client = createPythonWheelClient();
    const wheel: PythonWheel = {
      name: 'native-source',
      version: '1.0.0',
      url: 'https://files.pythonhosted.org/native_source-1.0.0-py3-none-any.whl',
      sha256: await computeSha256(bytes, 'hex')
    };
    expect((await client.read(wheel, bytes)).sources.get('module.py')).toBe(source);
    const declaredSize = variant === 'empty' ? 0 : strToU8(prefix).byteLength;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint16(ZIP_COMPRESSION_FIELD, ZIP_IS_LITTLE_ENDIAN)).toBe(DEFLATE_COMPRESSION);
    const directory = view.getUint32(
      bytes.length - ZIP_END_BYTES + ZIP_DIRECTORY_OFFSET_FIELD,
      ZIP_IS_LITTLE_ENDIAN
    );
    view.setUint32(ZIP_LOCAL_ORIGINAL_SIZE_FIELD, declaredSize, ZIP_IS_LITTLE_ENDIAN);
    view.setUint32(directory + ZIP_CENTRAL_ORIGINAL_SIZE_FIELD, declaredSize, ZIP_IS_LITTLE_ENDIAN);

    await expect(
      client.read({...wheel, sha256: await computeSha256(bytes, 'hex')}, bytes)
    ).rejects.toMatchObject({code: 'invalid-wheel'});
  });
}
