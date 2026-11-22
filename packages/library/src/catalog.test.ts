import * as v from 'valibot';
import {describe, expect, it} from 'vite-plus/test';

import {CONSTANTS_SETS, readConstantsSet, searchConstants} from '#/catalog.ts';
import {ConstantsSetSchema} from '#/schemas/constants.ts';

const PUBLISHED_VALUES: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  math: {
    RADIANS_PER_DEGREE: 0.017453292519943295,
    DEGREES_PER_RADIAN: 57.29577951308232,
    GOLDEN_RATIO: 1.618033988749895,
    GOLDEN_ANGLE: 2.399963229728653,
    EULER_MASCHERONI_CONSTANT: 0.5772156649015329,
    CATALAN_CONSTANT: 0.915965594177219,
    APERY_CONSTANT: 1.2020569031595942,
    FEIGENBAUM_DELTA: 4.66920160910299,
    FEIGENBAUM_ALPHA: 2.502907875095892
  },
  physics: {
    SPEED_OF_LIGHT: 299792458,
    PLANCK_CONSTANT: 6.62607015e-34,
    BOLTZMANN_CONSTANT: 1.380649e-23,
    STEFAN_BOLTZMANN_CONSTANT: 5.670374419e-8,
    WIEN_WAVELENGTH_CONSTANT: 0.002897771955,
    SECOND_RADIATION_CONSTANT: 0.01438776877,
    GRAVITATIONAL_CONSTANT: 6.6743e-11
  },
  astronomy: {
    ASTRONOMICAL_UNIT: 149597870700,
    PARSEC: 30856775814913670,
    LIGHT_YEAR: 9460730472580800,
    JULIAN_YEAR: 31557600,
    NOMINAL_SOLAR_LUMINOSITY: 3.828e26,
    NOMINAL_SOLAR_RADIUS: 695700000,
    NOMINAL_SOLAR_EFFECTIVE_TEMPERATURE: 5772,
    NOMINAL_SOLAR_MASS_PARAMETER: 1.3271244e20,
    NOMINAL_EARTH_MASS_PARAMETER: 398600400000000,
    BOLOMETRIC_ZERO_POINT_LUMINOSITY: 3.0128e28
  }
};

describe('constants catalog', () => {
  it('preserves published names and values while allowing additions', () => {
    for (const [workspace, values] of Object.entries(PUBLISHED_VALUES)) {
      const set = readConstantsSet(workspace, 'constants');
      expect(set).toBeDefined();
      const actual = new Map(set?.constants.map(constant => [constant.name, constant.value]));
      for (const [name, value] of Object.entries(values)) {
        expect(actual.get(name)).toBe(value);
      }
    }
    expect(readConstantsSet('physics', 'constants')?.constants).toContainEqual(
      expect.objectContaining({name: 'STANDARD_GRAVITY', value: 9.80665, unit: 'm/s2', cites: 'codata2022'})
    );
  });

  it('looks up exact addresses and protects shared data from mutation', () => {
    const set = readConstantsSet('math', 'constants');
    expect(set).toMatchObject({workspace: 'math', name: 'constants'});
    expect(readConstantsSet('Math', 'constants')).toBeUndefined();
    expect(readConstantsSet('math', 'other')).toBeUndefined();
    expect(Reflect.set(CONSTANTS_SETS, '0', undefined)).toBe(false);
    expect(Reflect.set(set!.constants[0], 'value', 0)).toBe(false);
    expect(Reflect.set(set!.sources[0].authors, '0', 'changed')).toBe(false);
    expect(readConstantsSet('math', 'constants')?.constants[0].value).toBe(0.017453292519943295);
  });

  it('searches set text, names, units and descriptions without case sensitivity', () => {
    expect(searchConstants(' SPEED OF LIGHT ')[0].constants.map(constant => constant.name)).toContain(
      'SPEED_OF_LIGHT'
    );
    expect(searchConstants('W/(m²·K⁴)')[0].constants.map(constant => constant.name)).toContain(
      'STEFAN_BOLTZMANN_CONSTANT'
    );
    expect(searchConstants('m/s2')[0].constants.map(constant => constant.name)).toContain('STANDARD_GRAVITY');
    expect(searchConstants('sunflower head')[0].constants.map(constant => constant.name)).toContain(
      'GOLDEN_ANGLE'
    );
    expect(searchConstants('nominal solar values').map(match => match.set.workspace)).toEqual(['astronomy']);
    expect(searchConstants('not a constant or set')).toEqual([]);
  });

  it('rejects malformed data, duplicates and unresolved citations', () => {
    const set = CONSTANTS_SETS[0];
    const constant = set.constants[0];
    const source = set.sources[0];
    expect(v.safeParse(ConstantsSetSchema, {...set, unexpected: true}).success).toBe(false);
    expect(
      v.safeParse(ConstantsSetSchema, {...set, constants: [{...constant, value: Infinity}]}).success
    ).toBe(false);
    expect(v.safeParse(ConstantsSetSchema, {...set, constants: [constant, constant]}).success).toBe(false);
    expect(v.safeParse(ConstantsSetSchema, {...set, sources: [source, source]}).success).toBe(false);
    expect(
      v.safeParse(ConstantsSetSchema, {...set, constants: [{...constant, cites: 'missing'}]}).success
    ).toBe(false);
  });
});
