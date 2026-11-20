import {checkMath} from '@typerionlabs/format/formulas';
import {describe, expect, it} from 'vitest';

import {LATEX_COMMANDS} from '#/latexCommands.ts';

/*
 * Tests.
 */

describe('LATEX_COMMANDS', () => {
  it.each(LATEX_COMMANDS)('draws $name', command => {
    // A template's fields take their placeholder text, as an author first sees them.
    const tex = command.template?.replaceAll(/#\{([^}]*)\}/g, '$1') ?? `x \\${command.name} y`;
    expect(checkMath(tex, 'display')).toBeUndefined();
  });

  it('offers each name once', () => {
    const names = LATEX_COMMANDS.map(command => command.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
