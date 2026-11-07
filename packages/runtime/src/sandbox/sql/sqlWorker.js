/*
 * Script.
 */

const {workerUrl, wasmUrl, jsonUrl, extensionUrl} = globalThis.__typerionSqlAssets;
delete globalThis.__typerionSqlAssets;

const nativeFetch = globalThis.fetch;
globalThis.fetch = (input, options) =>
  nativeFetch(readAssetUrl(input instanceof Request ? input.url : input), options);

const NativeRequest = XMLHttpRequest;
globalThis.XMLHttpRequest = class extends NativeRequest {
  open(method, url, ...options) {
    return super.open(method, readAssetUrl(url), ...options);
  }
};

importScripts(workerUrl);

/*
 * Helpers.
 */

// DuckDB's loader may read only bytes verified by the parent, never author-selected URLs.
function readAssetUrl(url) {
  const text = String(url);
  if (text === extensionUrl) {
    return jsonUrl;
  }
  if (text === wasmUrl || text === jsonUrl) {
    return text;
  }
  throw new Error(`SQL can't access an external file or unpinned extension: ${text}`);
}
