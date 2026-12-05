import * as v from 'valibot';
import {describe, expect, it} from 'vite-plus/test';

import {CONSTANTS_SETS, readConstantsSet, searchConstants} from '#/catalog.ts';
import {ConstantsSetSchema} from '#/schemas/constants.ts';

const PUBLISHED_UNITS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  math: {
    RADIANS_PER_DEGREE: 'rad/deg',
    DEGREES_PER_RADIAN: 'deg/rad',
    GOLDEN_RATIO: '1',
    GOLDEN_ANGLE: 'rad',
    EULER_MASCHERONI_CONSTANT: '1',
    CATALAN_CONSTANT: '1',
    APERY_CONSTANT: '1',
    FEIGENBAUM_DELTA: '1',
    FEIGENBAUM_ALPHA: '1',
    TAU: 'rad',
    SILVER_RATIO: '1',
    GLAISHER_KINKELIN_CONSTANT: '1',
    KHINCHIN_CONSTANT: '1',
    PLASTIC_CONSTANT: '1'
  },
  physics: {
    SPEED_OF_LIGHT: 'm/s',
    PLANCK_CONSTANT: 'J.s',
    BOLTZMANN_CONSTANT: 'J/K',
    STEFAN_BOLTZMANN_CONSTANT: 'W/(m2.K4)',
    WIEN_WAVELENGTH_CONSTANT: 'm.K',
    SECOND_RADIATION_CONSTANT: 'm.K',
    GRAVITATIONAL_CONSTANT: 'm3/(kg.s2)',
    STANDARD_GRAVITY: 'm/s2',
    ELEMENTARY_CHARGE: 'C',
    AVOGADRO_CONSTANT: 'mol-1',
    MOLAR_GAS_CONSTANT: 'J/(mol.K)',
    REDUCED_PLANCK_CONSTANT: 'J.s',
    FARADAY_CONSTANT: 'C/mol',
    ELECTRON_MASS: 'kg',
    PROTON_MASS: 'kg',
    NEUTRON_MASS: 'kg',
    ATOMIC_MASS_CONSTANT: 'kg',
    FINE_STRUCTURE_CONSTANT: '1',
    VACUUM_ELECTRIC_PERMITTIVITY: 'F/m',
    VACUUM_MAGNETIC_PERMEABILITY: 'N/A2',
    RYDBERG_CONSTANT: 'm-1',
    BOHR_RADIUS: 'm',
    STANDARD_ATMOSPHERE: 'Pa'
  },
  astronomy: {
    ASTRONOMICAL_UNIT: 'm',
    PARSEC: 'm',
    LIGHT_YEAR: 'm',
    JULIAN_YEAR: 's',
    NOMINAL_SOLAR_LUMINOSITY: 'W',
    NOMINAL_SOLAR_RADIUS: 'm',
    NOMINAL_SOLAR_EFFECTIVE_TEMPERATURE: 'K',
    NOMINAL_SOLAR_MASS_PARAMETER: 'm3/s2',
    NOMINAL_EARTH_MASS_PARAMETER: 'm3/s2',
    BOLOMETRIC_ZERO_POINT_LUMINOSITY: 'W'
  }
};

describe('constants catalog', () => {
  it('preserves published names and units while allowing official value updates', () => {
    for (const [subject, units] of Object.entries(PUBLISHED_UNITS)) {
      const set = readConstantsSet('constants', subject);
      expect(set).toBeDefined();
      const actual = new Map(set?.constants.map(constant => [constant.name, constant.unit]));
      for (const [name, unit] of Object.entries(units)) {
        expect(actual.get(name)).toBe(unit);
      }
    }
  });

  it('looks up exact addresses and protects shared data from mutation', () => {
    const set = readConstantsSet('constants', 'math');
    const originalValue = set!.constants[0].value;
    expect(set).toMatchObject({workspace: 'constants', name: 'math'});
    expect(readConstantsSet('constants', 'Math')).toBeUndefined();
    expect(readConstantsSet('constants', 'other')).toBeUndefined();
    expect(Reflect.set(CONSTANTS_SETS, '0', undefined)).toBe(false);
    expect(Reflect.set(set!.constants[0], 'value', 0)).toBe(false);
    expect(Reflect.set(set!.constants[0].status, 'kind', 'measured')).toBe(false);
    expect(Reflect.set(set!.constants[0].provenance, 'edition', 'changed')).toBe(false);
    expect(Reflect.set(set!.sources[0].authors, '0', 'changed')).toBe(false);
    expect(readConstantsSet('constants', 'math')?.constants[0].value).toBe(originalValue);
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
    expect(searchConstants('nominal solar values').map(match => match.set.name)).toEqual(['astronomy']);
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

  it('requires measured uncertainty and derived definitions, and rejects uncertainty on exact values', () => {
    const set = CONSTANTS_SETS[0];
    const constant = set.constants[0];
    const invalidStatuses = [
      {kind: 'measured'},
      {kind: 'measured', uncertainty: -1},
      {kind: 'measured', uncertainty: Infinity},
      {kind: 'measured', uncertainty: NaN},
      {kind: 'derived'},
      {kind: 'derived', expression: ''},
      ...['mathematical', 'defined', 'nominal', 'derived'].map(kind => ({
        kind,
        ...(kind === 'derived' ? {expression: 'h / (2 * pi)'} : {}),
        uncertainty: 0
      }))
    ];
    for (const status of invalidStatuses) {
      expect(v.safeParse(ConstantsSetSchema, {...set, constants: [{...constant, status}]}).success).toBe(
        false
      );
    }
    for (const status of [
      {kind: 'measured', uncertainty: 0.01},
      {kind: 'derived', expression: 'h / (2 * pi)'}
    ]) {
      expect(v.safeParse(ConstantsSetSchema, {...set, constants: [{...constant, status}]}).success).toBe(
        true
      );
    }
  });
});
