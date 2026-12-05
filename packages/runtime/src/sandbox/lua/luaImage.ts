import {computeSvgDisplay} from '#/sandbox/figures.ts';
import type {FigureValue} from '#/schemas/displays.ts';

const IMAGE_DATA = /^data:(image\/(?:png|jpeg|gif|webp|svg\+xml))((?:;[^,]*)?),([\s\S]*)$/i;
const SVG_SOURCE = /^\s*</;
const SIGNATURE_LENGTH = 12;
const BASE64_CHUNK_BYTES = 32_768;
const RASTER_TYPES = [
  {type: 'image/png', signature: /^\x89PNG/},
  {type: 'image/jpeg', signature: /^\xff\xd8\xff/},
  {type: 'image/gif', signature: /^GIF8[79]a/},
  {type: 'image/webp', signature: /^RIFF[\s\S]{4}WEBP/}
];
const IMAGE_SOURCE_ERROR = 'image takes PNG, JPEG, GIF or WebP bytes, an image data URL, or SVG markup.';

/** Decodes native image bytes into the existing responsive, recordable SVG surface. */
export async function computeLuaImage(source: unknown): Promise<Extract<FigureValue, {kind: 'svg'}>> {
  const data = readImageSource(source);
  if (typeof data === 'string') {
    return computeSvgDisplay(data);
  }
  const signature = String.fromCharCode(...data.subarray(0, SIGNATURE_LENGTH));
  const type = RASTER_TYPES.find(type => type.signature.test(signature))?.type;
  if (type === undefined) {
    throw new TypeError(IMAGE_SOURCE_ERROR);
  }
  const image = await createImageBitmap(new Blob([data as Uint8Array<ArrayBuffer>], {type}));
  try {
    const uri = `data:${type};base64,${encodeBase64(data)}`;
    return {
      kind: 'svg',
      markup: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${image.width} ${image.height}"><image width="${image.width}" height="${image.height}" href="${uri}"/></svg>`
    };
  } finally {
    image.close();
  }
}

function readImageSource(source: unknown): string | Uint8Array {
  if (source instanceof Uint8Array) {
    return readImageBytes(source);
  }
  if (typeof source !== 'string') {
    throw new TypeError(IMAGE_SOURCE_ERROR);
  }
  if (SVG_SOURCE.test(source)) {
    return source;
  }
  return readImageDataUrl(source);
}

function readImageBytes(source: Uint8Array): string | Uint8Array {
  const text = new TextDecoder().decode(source.subarray(0, SIGNATURE_LENGTH));
  return SVG_SOURCE.test(text) || text.trim() === '' ? new TextDecoder().decode(source) : source;
}

function readImageDataUrl(source: string): string | Uint8Array {
  const data = IMAGE_DATA.exec(source);
  if (data === null) {
    throw new TypeError(IMAGE_SOURCE_ERROR);
  }
  const isBase64 = data[2].toLowerCase().endsWith(';base64');
  if (data[1].toLowerCase() === 'image/svg+xml') {
    return isBase64 ? new TextDecoder().decode(decodeBase64(data[3])) : decodeURIComponent(data[3]);
  }
  if (!isBase64) {
    throw new TypeError(IMAGE_SOURCE_ERROR);
  }
  return decodeBase64(data[3]);
}

function decodeBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), character => character.charCodeAt(0));
}

function encodeBase64(bytes: Uint8Array): string {
  const chunks = Array.from({length: Math.ceil(bytes.length / BASE64_CHUNK_BYTES)}, (_, index) => {
    const offset = index * BASE64_CHUNK_BYTES;
    return String.fromCharCode(...bytes.subarray(offset, offset + BASE64_CHUNK_BYTES));
  });
  return btoa(chunks.join(''));
}
