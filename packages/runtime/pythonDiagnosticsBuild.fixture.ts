import {readFileSync} from 'node:fs';

import type {Plugin} from 'vite-plus';

/*
 * Constants.
 */

const CHANNEL = 'typerion-python-test-stage';
const MARK = 'globalThis.__typerionPythonTestStage';

/*
 * Helpers.
 */

/** Test builds alone expose worker boundaries, leaving release scripts and messages unchanged. */
export function pythonDiagnosticsBuild(): Plugin {
  return {
    name: 'python-test-boundaries',
    enforce: 'pre',
    load(id) {
      if (id.endsWith('/sandbox/python/matplotlibChart.py?raw')) {
        const source = readFileSync(id.slice(0, -'?raw'.length), 'utf8');
        const instrumented = replaceBoundaries(source, [
          [
            '    callback = canvas.mpl_connect',
            `    js.${MARK.slice('globalThis.'.length)}('figure serialization started')\n    callback = canvas.mpl_connect`
          ],
          [
            "    return display, geometry['rows']",
            `    js.${MARK.slice('globalThis.'.length)}('figure serialized')\n    return display, geometry['rows']`
          ]
        ]);
        return `export default ${JSON.stringify(instrumented)}`;
      }
      if (!id.endsWith('/sandbox/python/runCell.py?raw')) {
        return;
      }
      const source = readFileSync(id.slice(0, -'?raw'.length), 'utf8');
      const instrumented = replaceBoundaries(source, [
        [
          '        prepare_ipython_display()',
          `        prepare_ipython_display()\n        js.${MARK.slice('globalThis.'.length)}('imports done', cell_name)`
        ],
        [
          '        value = await eval_code_async(',
          `        js.${MARK.slice('globalThis.'.length)}('author code started', cell_name)\n        value = await eval_code_async(`
        ],
        [
          '        has_figure_value = finish_matplotlib(owner, value)',
          `        js.${MARK.slice('globalThis.'.length)}('author code finished', cell_name)\n        has_figure_value = finish_matplotlib(owner, value)\n        js.${MARK.slice('globalThis.'.length)}('figure collection finished', cell_name)`
        ]
      ]);
      return `export default ${JSON.stringify(instrumented)}`;
    },
    transform(source, id) {
      if (id.endsWith('/sandbox/python/pythonLane.ts')) {
        return replaceBoundaries(source, [
          [
            "startWorker: () => new Worker(new URL('./pythonWorker.ts', import.meta.url), {type: 'module'}),",
            `startWorker: () => {
            const worker = new Worker(new URL('./pythonWorker.ts', import.meta.url), {type: 'module'});
            const workerId = crypto.randomUUID();
            const forward = data => window.parent.postMessage({...data, channel: '${CHANNEL}', workerId}, '*');
            forward({stage: 'worker created', at: performance.timeOrigin + performance.now()});
            worker.addEventListener('message', event => {
              if (event.data?.channel === '${CHANNEL}') {
                event.stopImmediatePropagation();
                forward(event.data);
              }
            });
            return worker;
          },`
          ]
        ]);
      }
      if (id.endsWith('/sandbox/python/pythonWorker.ts')) {
        return (
          `${MARK} = (stage, cell) => self.postMessage({channel: '${CHANNEL}', stage, cell: cell ?? running.cellName, at: performance.timeOrigin + performance.now()});\n` +
          replaceBoundaries(source, [
            [
              '    await installPythonPackages(python, request.source, request.pythonPackages);',
              `    await installPythonPackages(python, request.source, request.pythonPackages);\n    ${MARK}('packages installed', request.cellName);`
            ],
            ['      python.setStdout(', `      ${MARK}('Pyodide started');\n      python.setStdout(`]
          ])
        );
      }
      if (id.endsWith('/packages/python/src/pyodide.ts')) {
        return replaceBoundaries(source, [
          [
            '  const loaderUrl = createBlobUrl(loader,',
            `  ${MARK}('cached assets checked');\n  const loaderUrl = createBlobUrl(loader,`
          ]
        ]);
      }
      return instrumentHostMessages(source, id);
    }
  };
}

function instrumentHostMessages(source: string, id: string): string | undefined {
  if (!id.endsWith('/sandbox/runtime.ts')) {
    return;
  }
  const mark = `
    if (event.type === 'cell-finished' || event.type === 'cell-failed') {
      window.parent.postMessage({channel: '${CHANNEL}', stage: 'message posted to host', cell: event.name, at: performance.timeOrigin + performance.now()}, '*');
    }`;
  const boundaries = [
    '  window.parent.postMessage({channel: RUNTIME_CHANNEL, event, generation}, parentOrigin);',
    '  window.parent.postMessage({channel: RUNTIME_CHANNEL, event}, parentOrigin);'
  ];
  return replaceBoundaries(
    source,
    boundaries.map(boundary => [`${boundary}\n}\n`, `${boundary}${mark}\n}\n`])
  );
}

function replaceBoundaries(source: string, replacements: readonly (readonly [string, string])[]): string {
  return replacements.reduce((code, [boundary, instrumented]) => {
    if (code.split(boundary).length !== 2) {
      throw new Error(`Python test boundary moved: ${boundary}`);
    }
    return code.replace(boundary, instrumented);
  }, source);
}
