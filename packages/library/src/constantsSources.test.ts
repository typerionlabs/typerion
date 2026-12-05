import {readFileSync} from 'node:fs';

import {describe, expect, it} from 'vite-plus/test';

import {readConstantsSet} from '#/catalog.ts';
import definitions from '#/data/constants/sources/definitions.json';
import oeis from '#/data/constants/sources/oeis-2026-12-05.json';

/*
 * Constants.
 */

const CODATA = readFileSync(new URL('./data/constants/sources/codata-2022.txt', import.meta.url), 'utf8');
const PHYSICS_ENTRIES = {
  GRAVITATIONAL_CONSTANT: 'Newtonian constant of gravitation',
  ELEMENTARY_CHARGE: 'elementary charge',
  AVOGADRO_CONSTANT: 'Avogadro constant',
  MOLAR_GAS_CONSTANT: 'molar gas constant',
  REDUCED_PLANCK_CONSTANT: 'reduced Planck constant',
  FARADAY_CONSTANT: 'Faraday constant',
  ELECTRON_MASS: 'electron mass',
  PROTON_MASS: 'proton mass',
  NEUTRON_MASS: 'neutron mass',
  ATOMIC_MASS_CONSTANT: 'atomic mass constant',
  FINE_STRUCTURE_CONSTANT: 'fine-structure constant',
  VACUUM_ELECTRIC_PERMITTIVITY: 'vacuum electric permittivity',
  VACUUM_MAGNETIC_PERMEABILITY: 'vacuum mag. permeability',
  RYDBERG_CONSTANT: 'Rydberg constant',
  BOHR_RADIUS: 'Bohr radius',
  STANDARD_ATMOSPHERE: 'standard atmosphere'
};
const MATH_ENTRIES = {
  SILVER_RATIO: 'A014176',
  GLAISHER_KINKELIN_CONSTANT: 'A074962',
  KHINCHIN_CONSTANT: 'A002210',
  PLASTIC_CONSTANT: 'A060006'
};

/*
 * Tests.
 */

describe('official constants sources', () => {
  it('matches every physical value and standard uncertainty to the dated CODATA table', () => {
    const physics = readConstantsSet('constants', 'physics')!;
    const edition = `CODATA ${CODATA.match(/^Edition: (\d{4}) CODATA adjustment/m)![1]}`;
    const retrieved = CODATA.match(/^Retrieved: ([\d-]+)$/m)![1];
    for (const [name, entry] of Object.entries(PHYSICS_ENTRIES)) {
      expect(physics.constants.find(constant => constant.name === name)?.provenance.entry).toBe(entry);
    }
    for (const constant of physics.constants) {
      expect(constant.provenance).toMatchObject({edition, retrieved});
      const row = CODATA.split('\n').find(line => line.slice(0, 60).trim() === constant.provenance.entry);
      expect(row, constant.name).toBeDefined();
      const decimal = row!.slice(60, 85).trim();
      const uncertainty = row!.slice(85, 110).trim();
      expect(constant.provenance.decimal).toBe(decimal);
      const derived = definitions.definitions.find(definition => definition.name === constant.name);
      if (derived !== undefined) {
        expect(constant.status).toEqual({kind: 'derived', expression: derived.expression});
      }
      expect(constant.value, constant.name).toBe(
        Number(derived?.decimal ?? decimal.replaceAll(' ', '').replace('...', ''))
      );
      if (uncertainty === '(exact)') {
        expect(constant.status.kind).not.toBe('measured');
      } else {
        expect(constant.status).toEqual({
          kind: 'measured',
          uncertainty: Number(uncertainty.replaceAll(' ', ''))
        });
      }
    }
  });

  it('rounds the OEIS digit excerpts to binary64 without inventing digits', () => {
    const math = readConstantsSet('constants', 'math')!;
    for (const [name, entry] of Object.entries(MATH_ENTRIES)) {
      const constant = math.constants.find(candidate => candidate.name === name)!;
      const source = oeis.find(candidate => candidate.entry === entry)!;
      const digits = source.excerpt.replaceAll(', ', '');
      const decimal = `${digits[0]}.${digits.slice(1)}`;
      expect(constant.value, name).toBe(Number(decimal));
      expect(constant.status.kind).toBe('mathematical');
      expect(constant.provenance).toMatchObject({
        entry,
        decimal,
        edition: source.edition,
        retrieved: source.retrieved
      });
    }
  });

  it('uses full defining expressions rather than treating a printed ellipsis as a literal', () => {
    for (const definition of definitions.definitions) {
      const set = definition.name === 'TAU' ? 'math' : 'physics';
      const constant = readConstantsSet('constants', set)!.constants.find(
        entry => entry.name === definition.name
      )!;
      expect(constant.value, definition.name).toBe(Number(definition.decimal));
    }
    const physics = readConstantsSet('constants', 'physics')!.constants;
    const value = (name: string) => physics.find(constant => constant.name === name)!.value;
    expect(
      value('MOLAR_GAS_CONSTANT') / (value('AVOGADRO_CONSTANT') * value('BOLTZMANN_CONSTANT'))
    ).toBeCloseTo(1, 15);
    expect(value('FARADAY_CONSTANT') / (value('AVOGADRO_CONSTANT') * value('ELEMENTARY_CHARGE'))).toBeCloseTo(
      1,
      15
    );
    expect((value('REDUCED_PLANCK_CONSTANT') * (2 * Math.PI)) / value('PLANCK_CONSTANT')).toBeCloseTo(1, 15);
    const math = readConstantsSet('constants', 'math')!.constants;
    const tau = math.find(constant => constant.name === 'TAU')!.value;
    expect(tau).toBe(2 * Math.PI);
  });
});
