import type {Notebook} from '@typerionlabs/format';
import {isTextCell} from '@typerionlabs/format/languages';
import {collectNotebookTextTargets} from '@typerionlabs/format/notebook-targets';
import {computeNotebookText} from '@typerionlabs/format/notebook-text';
import {parseBibtex} from '@typerionlabs/format/references';
import {prepareTextTemplate} from '@typerionlabs/format/text-preparation';

import type {Problem} from '#/checkNotebook.ts';

/** Agent-only findings stay outside the build consumed by the editor and publication gates. */
export async function checkFragmentLinks(notebook: Notebook): Promise<readonly Problem[]> {
  const cells = await Promise.all(
    notebook.cells
      .filter(cell => isTextCell(cell))
      .map(async cell => ({
        id: cell.name,
        anchorPrefix: cell.name,
        ...(await prepareTextTemplate(cell.source))
      }))
  );
  const text = computeNotebookText({
    cells,
    references: {source: notebook.references, parsed: parseBibtex(notebook.references)}
  });
  const targets = collectNotebookTextTargets(notebook, new Map(cells.map(cell => [cell.id, cell])), text);
  if (targets.hasUncertainHeadings) {
    return [];
  }
  const scopedIds = [...targets.scopedIds];
  return targets.links.flatMap(({cell, destination}): readonly Problem[] => {
    const fragment = readLocalFragment(destination);
    if (
      fragment === undefined ||
      targets.ids.has(fragment) ||
      scopedIds.some(id => fragment.endsWith(`-${id}`))
    ) {
      return [];
    }
    const normalized = normalizeCloseFragment(fragment);
    const withoutSuffix = normalizeCloseFragment(stripRepeatSuffix(fragment));
    const matches = [...targets.ids].filter(id => {
      const target = normalizeCloseFragment(id);
      return (
        target === normalized ||
        target === withoutSuffix ||
        normalizeCloseFragment(stripRepeatSuffix(id)) === normalized
      );
    });
    const hint = matches.length === 1 ? ` (try "#${matches[0]}")` : '';
    return [
      {
        cell,
        line: null,
        column: null,
        severity: 'warning',
        language: 'md',
        code: 'text-fragment-link',
        message: `Cell "${cell}" links to "${destination}", but no heading or anchor with that name exists in this notebook${hint}.`
      }
    ];
  });
}

/*
 * Helpers.
 */

function readLocalFragment(destination: string): string | undefined {
  if (!destination.startsWith('#') || destination.includes(':~:')) {
    return undefined;
  }
  try {
    const fragment = decodeURIComponent(destination.slice(1));
    return fragment === '' || fragment.toLowerCase() === 'top' || fragment.includes(':~:')
      ? undefined
      : fragment;
  } catch {
    return undefined;
  }
}

function normalizeCloseFragment(fragment: string): string {
  return fragment.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
}

function stripRepeatSuffix(fragment: string): string {
  return fragment.replace(/-\d+$/u, '');
}
