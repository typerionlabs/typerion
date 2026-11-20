import mermaid from 'mermaid';
import {afterEach, expect, it, vi} from 'vitest';

import {DIAGRAM_DEADLINE_MS} from '#/diagramLimits.ts';
import {checkMermaid, drawMermaid} from '#/mermaidDrawing.ts';

/*
 * Constants.
 */

const FLOWCHART = 'flowchart LR\n  a --> b';

/*
 * Tests.
 */

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('reads a diagram type that failed to load as Mermaid unavailable, never as the author’s error', async () => {
  const failed = new TypeError('Failed to fetch dynamically imported module: /assets/flowDiagram.js');
  vi.spyOn(mermaid, 'render').mockRejectedValue(failed);

  await expect(checkMermaid(FLOWCHART)).rejects.toThrow('Mermaid couldn’t load what this diagram needs.');
  expect(await drawMermaid(FLOWCHART, 'light')).toEqual({
    problem: 'Mermaid couldn’t load what this diagram needs. Reload the page to try again.'
  });
});

it('gives up on a drawing that never settles at its deadline, and frees the queue for the next', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  vi.spyOn(mermaid, 'render').mockReturnValueOnce(new Promise(() => undefined));

  const stuck = checkMermaid(FLOWCHART);
  const assertion = expect(stuck).rejects.toThrow(/drawing deadline/);
  await vi.advanceTimersByTimeAsync(DIAGRAM_DEADLINE_MS);
  await assertion;
  vi.useRealTimers();

  expect(await checkMermaid(FLOWCHART)).toBeUndefined();
});

it('keeps security-critical options fixed across authored init directives and nested diagram configuration', async () => {
  const source = `%%{init: {"securityLevel":"loose","htmlLabels":true,"startOnLoad":true,"maxEdges":100000,"themeCSS":"body{position:fixed}","fontFamily":"unsafe-font","flowchart":{"htmlLabels":true}}}%%
flowchart LR
A["Start"] --> B["Finish"]`;
  const drawing = await drawMermaid(source, 'light');
  if (!('svg' in drawing)) {
    throw new Error(drawing.problem);
  }
  const config = mermaid.mermaidAPI.getConfig();
  expect(config.securityLevel).toBe('strict');
  expect(config.htmlLabels).toBe(false);
  expect(config.flowchart?.htmlLabels).toBe(false);
  expect(config.startOnLoad).toBe(false);
  expect(config.maxEdges).toBe(500);
  expect(config.fontFamily).not.toBe('unsafe-font');
  expect(drawing.svg).not.toContain('body{position:fixed}');
  expect(drawing.svg).not.toMatch(/<foreignObject|<script|onerror=/i);
}, 30_000);

it('retains a real Mermaid sequence equation as MathML in the sanitized drawing', async () => {
  const drawing = await drawMermaid('sequenceDiagram\nmilo->>reader: $$x^2$$', 'light');
  if (!('svg' in drawing)) {
    throw new Error(drawing.problem);
  }
  const rendered = new DOMParser().parseFromString(drawing.svg, 'image/svg+xml');
  const mathNamespace = 'http://www.w3.org/1998/Math/MathML';
  expect(rendered.querySelector('parsererror')).toBeNull();
  expect(rendered.getElementsByTagNameNS(mathNamespace, 'math').length).toBeGreaterThan(0);
  expect(rendered.getElementsByTagNameNS(mathNamespace, 'msup').length).toBeGreaterThan(0);
  expect(rendered.getElementsByTagNameNS(mathNamespace, 'mi').item(0)?.textContent).toBe('x');
  expect(rendered.getElementsByTagNameNS(mathNamespace, 'mn').item(0)?.textContent).toBe('2');
}, 30_000);
