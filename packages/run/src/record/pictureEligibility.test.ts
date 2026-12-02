import {expect, test} from 'vite-plus/test';

import {computePictureEligibility} from '#/record/pictureEligibility.ts';

/*
 * Tests.
 */

for (const [language, source] of [
  [
    'py',
    'import matplotlib.pyplot as plt\nfigure, axes = plt.subplots(figsize=(5, 3))\naxes.set(title="Sales")\naxes.plot([1, 2], [3, 4])\nplt.show()'
  ],
  ['r', 'plot(c(1, 2), c(3, 4), main="A figure")'],
  ['r', 'library(ggplot2)\nd = data.frame(x=c(1,2), y=c(3,4))\nggplot(d, aes(x,y)) + geom_point()'],
  [
    'py',
    'import pandas as pd\nfrom io import StringIO\nsales = pd.read_csv(StringIO("x,y\\n1,2"))\ndef render():\n    return sales\nrender()'
  ],
  ['ts', 'import {slider} from "typerion:input"; export const value = slider({min:1,max:5,value:2});'],
  [
    'ts',
    'import {svg} from "typerion:view"; const id = "daily"; svg(`<svg id="${id}" width="10" height="10"/>`);'
  ]
]) {
  test(`recorded literal inputs admit ${language} figures`, () => {
    expect(
      computePictureEligibility({cells: [{language: language!, source: source!}], hasImports: false})
    ).toEqual({isEligible: true});
  });
}

for (const [language, source, reason] of [
  ['py', 'from pyodide.http import pyfetch\nawait pyfetch("https://example.test/data")', 'live-data'],
  ['py', 'import pandas as pd\nvalues = pd.read_csv("data.csv")', 'live-data'],
  ['ts', 'const values = await fetch("https://example.test/data").then(r => r.json())', 'live-data'],
  ['r', 'values = read.csv(url("https://example.test/data"))', 'live-data'],
  ['py', 'import numpy as np\nvalues = np.random.normal(size=10)', 'unverified-execution'],
  ['py', 'values = list(set(["east", "west"]))', 'unverified-execution'],
  ['py', 'values = list({"east", "west"})', 'unverified-execution'],
  ['py', 'values = {value for value in ["east", "west"]}', 'unverified-execution'],
  ['py', 'import numpy as np\nvalues = np.ｒａｎｄｏｍ.ｒａｎｄ(3)', 'unverified-execution'],
  ['py', 'values = sorted(["east", "west"], key=hash)', 'unverified-execution'],
  ['py', 'values = list(map(id, ["east", "west"]))', 'unverified-execution'],
  ['py', 'from datetime import date as today\nvalues = today.today()', 'unverified-execution'],
  ['r', 'values = rchisq(10, 3)', 'unverified-execution'],
  ['r', 'values = Sys.time()', 'unverified-execution'],
  ['ts', 'export const value = navigator.hardwareConcurrency', 'unverified-execution'],
  ['py', 'from unknown import plot\nplot()', 'unverified-execution'],
  ['py', 'def plot():\n    return computeCurrentReadings()\nplot()', 'unverified-execution'],
  ['ts', 'const values = computeCurrentReadings()', 'unverified-execution']
]) {
  test(`${language} effect keeps pending: ${source}`, () => {
    expect(
      computePictureEligibility({cells: [{language: language!, source: source!}], hasImports: false})
    ).toEqual({isEligible: false, reason});
  });
}

test('an effect in an upstream cell refuses every picture, including a literal chart downstream', () => {
  expect(
    computePictureEligibility({
      cells: [
        {language: 'py', source: 'import random\nvalue=random.random()'},
        {language: 'r', source: 'plot(1,2)'}
      ],
      hasImports: false
    })
  ).toEqual({isEligible: false, reason: 'unverified-execution'});
  expect(
    computePictureEligibility({cells: [{language: 'r', source: 'plot(1,2)'}], hasImports: true}).isEligible
  ).toBe(false);
  expect(computePictureEligibility(undefined).isEligible).toBe(false);
});
