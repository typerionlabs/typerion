import {describe, expect, it} from 'vite-plus/test';

import {listPythonImports} from '#/imports.ts';

describe('Python import discovery', () => {
  it('reads comma and dotted roots without admitting aliases or imported symbols', () => {
    const source = [
      'import requests.sessions as http, numpy.linalg, requests',
      'from PIL.Image import Image as Picture, open',
      'from scipy import (stats, optimize as solver)',
      'from decimal import *'
    ].join('\n');

    expect(listPythonImports(source)).toEqual([
      {module: 'requests', from: 7, to: 15},
      {module: 'numpy', from: source.indexOf('numpy'), to: source.indexOf('numpy') + 5},
      {module: 'requests', from: source.lastIndexOf('requests'), to: source.lastIndexOf('requests') + 8},
      {module: 'PIL', from: source.indexOf('PIL'), to: source.indexOf('PIL') + 3},
      {module: 'scipy', from: source.indexOf('scipy'), to: source.indexOf('scipy') + 5},
      {module: 'decimal', from: source.indexOf('decimal'), to: source.indexOf('decimal') + 7}
    ]);
  });

  it('retains source order across nested suites, semicolons and explicit continuations', () => {
    const source = [
      'def render():',
      '    import pandas as pd; import matplotlib.pyplot',
      '    if ready:',
      '        import \\',
      '            rich.console, \\',
      '            tqdm',
      '    from \\',
      '        dateutil.parser \\',
      '        import parse'
    ].join('\n');

    expect(listPythonImports(source)).toEqual([
      {module: 'pandas', from: source.indexOf('pandas'), to: source.indexOf('pandas') + 6},
      {module: 'matplotlib', from: source.indexOf('matplotlib'), to: source.indexOf('matplotlib') + 10},
      {module: 'rich', from: source.indexOf('rich'), to: source.indexOf('rich') + 4},
      {module: 'tqdm', from: source.indexOf('tqdm'), to: source.indexOf('tqdm') + 4},
      {module: 'dateutil', from: source.indexOf('dateutil'), to: source.indexOf('dateutil') + 8}
    ]);
  });

  it('excludes relative imports at every supported relative prefix length', () => {
    const source = [
      'from . import local',
      'from ..internal.api import value',
      'from ...namespace import thing',
      'from ....deep import node',
      'from absolute.mod import symbol',
      'import direct'
    ].join('\n');

    expect(listPythonImports(source)).toEqual([
      {module: 'absolute', from: source.indexOf('absolute'), to: source.indexOf('absolute') + 8},
      {module: 'direct', from: source.indexOf('direct'), to: source.indexOf('direct') + 6}
    ]);
  });

  it('keeps comments and string regions opaque without hiding independent imports', () => {
    const source = [
      '# import commented',
      'text = """',
      'import triple_fake',
      'from triple_from import value',
      '"""',
      'single = "import quoted"; import actual_quote',
      'raw = r"from raw_fake import value"',
      'formatted = f"""',
      'import formatted_fake',
      "{'from replacement_fake import value'}",
      '"""; from genuine.api import Symbol',
      'import final_real # from comment_fake import value'
    ].join('\n');

    expect(listPythonImports(source)).toEqual([
      {module: 'actual_quote', from: source.indexOf('actual_quote'), to: source.indexOf('actual_quote') + 12},
      {module: 'genuine', from: source.indexOf('genuine'), to: source.indexOf('genuine') + 7},
      {module: 'final_real', from: source.indexOf('final_real'), to: source.indexOf('final_real') + 10}
    ]);
  });

  it('returns raw UTF-16 spans after astral text and for Unicode root identifiers', () => {
    const source = 'label = "🪐é"; import café.tools as coffee\nfrom 日本語.api import 関数\n';

    expect(listPythonImports(source)).toEqual([
      {module: 'café', from: 22, to: 26},
      {module: '日本語', from: source.indexOf('日本語'), to: source.indexOf('日本語') + 3}
    ]);
  });

  it('normalizes NFKC import roots while retaining authored UTF-16 spans', () => {
    const source = [
      'text = "import ｓｔｒｉｎｇ"',
      'import 𝐣𝐬𝐨𝐧.decoder as decoder',
      'from ｊｓｏｎ.tool import main',
      'import ordinary',
      'from plain import value'
    ].join('\n');

    expect(listPythonImports(source)).toEqual([
      {module: 'json', from: source.indexOf('𝐣𝐬𝐨𝐧'), to: source.indexOf('𝐣𝐬𝐨𝐧') + 8},
      {module: 'json', from: source.indexOf('ｊｓｏｎ'), to: source.indexOf('ｊｓｏｎ') + 4},
      {module: 'ordinary', from: source.indexOf('ordinary'), to: source.indexOf('ordinary') + 8},
      {module: 'plain', from: source.indexOf('plain'), to: source.indexOf('plain') + 5}
    ]);
  });

  it('reads a parenthesized from-import without treating its multiline members as roots', () => {
    const source = [
      'from package.submodule import (',
      '    first, # import commented',
      '    second as renamed,',
      ')',
      'import following'
    ].join('\n');

    expect(listPythonImports(source)).toEqual([
      {module: 'package', from: 5, to: 12},
      {module: 'following', from: source.indexOf('following'), to: source.indexOf('following') + 9}
    ]);
  });

  it.each(['import', 'from', 'from .', 'from package import', 'import package as', 'import (first, second)'])(
    'does not invent roots for incomplete or malformed imports: %s',
    source => {
      expect(listPythonImports(source)).toEqual([]);
    }
  );

  it('retains complete imports when an independent statement has a syntax error', () => {
    const source = 'value = )\nimport real_package\n';

    expect(listPythonImports(source)).toEqual([
      {module: 'real_package', from: source.indexOf('real_package'), to: source.indexOf('real_package') + 12}
    ]);
  });
});
