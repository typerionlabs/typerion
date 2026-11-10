type ReaderNativeLeafConstructor = {
  readonly [Symbol.hasInstance]: (value: unknown) => boolean;
};

/**
 * Native clone owns intrinsic payloads and refusals, not expandos. `FileList` remains a file container.
 * Catalog:
 * https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Structured_clone_algorithm#supported_types
 */
const READER_NATIVE_LEAF_CONSTRUCTORS = [
  ...[
    'Blob',
    'Date',
    'RegExp',
    'Error',
    'Number',
    'Boolean',
    'String',
    'BigInt',
    'Symbol',
    'WeakMap',
    'WeakSet',
    'WeakRef',
    'FinalizationRegistry',
    'Promise',
    'Node',
    'Window',
    'MessagePort',
    'ReadableStream',
    'WritableStream',
    'TransformStream',
    'OffscreenCanvas',
    'ArrayBuffer',
    'SharedArrayBuffer',
    'AudioData',
    'CropTarget',
    'CryptoKey',
    'DOMException',
    'DOMMatrix',
    'DOMMatrixReadOnly',
    'DOMPoint',
    'DOMPointReadOnly',
    'DOMQuad',
    'DOMRect',
    'DOMRectReadOnly',
    'EncodedAudioChunk',
    'EncodedVideoChunk',
    'FencedFrameConfig',
    'FileSystemDirectoryHandle',
    'FileSystemFileHandle',
    'FileSystemHandle',
    'GPUCompilationInfo',
    'GPUCompilationMessage',
    'GPUPipelineError',
    'ImageBitmap',
    'ImageData',
    'RTCCertificate',
    'RTCEncodedAudioFrame',
    'RTCEncodedVideoFrame',
    'VideoFrame',
    'WebTransportError'
  ].map((name): unknown => Reflect.get(globalThis, name)),
  ...(typeof WebAssembly === 'undefined'
    ? []
    : [WebAssembly.Module, WebAssembly.Instance, WebAssembly.Memory, WebAssembly.Table])
].filter((constructor): constructor is ReaderNativeLeafConstructor => typeof constructor === 'function');
export function checkIsReaderFileLeaf(value: object): boolean {
  if (Array.isArray(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype === Object.prototype || prototype === null || value instanceof Map || value instanceof Set) {
    return false;
  }
  if (ArrayBuffer.isView(value)) {
    return true;
  }
  for (const constructor of READER_NATIVE_LEAF_CONSTRUCTORS) {
    if (value instanceof constructor) {
      return true;
    }
  }
  return false;
}
