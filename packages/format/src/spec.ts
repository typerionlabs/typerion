/// <reference types="./markdownImports.d.ts" />

import SPEC from '#/SPEC.md?raw';

/**
 * The notebook format's specification, `SPEC.md`, as Markdown, for a bundled consumer. The bundler
 * inlines the file, so the text ships inside whatever imports it and needs no file at run time. Plain
 * Node can't load the `?raw` import, so a published CLI never reaches this module.
 */
export const FORMAT_SPEC: string = SPEC;
