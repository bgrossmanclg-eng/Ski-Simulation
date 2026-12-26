import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { airDensityAt } from '../src/physics/atmosphere.ts';
import { PathError } from '../src/physics/path.ts';
import { DEFAULT_SETTINGS, STYLES, type Settings } from '../src/physics/settings.ts';
import { simulate, totalEnergy } from '../src/physics/simulate.ts';
import { demoLine, demoMountain } from '../src/terrain/demo.ts';
import { bowl, inclinedPlane, rollingHill } from '../src/terrain/formulas.ts';

const straight: Settings = { ...DEFAULT_SETTINGS, braking: null };

describe('stopping', () => {
  it('does not move from rest when friction can hold the skier', () => {
    // μ = 0.05 holds on any slope under atan(0.05) = 2.86°.
    const held = simulate(inclinedPlane(2.8), [[0, 0], [100, 0]], { ...straight, startSpeed: 0 });
    expect(held.ending).toBe('stopped');
    expect(held.samples).toHaveLength(1);
    const moves = simulate(inclinedPlane(2.95), [[0, 0], [100, 0]], { ...straight, startSpeed: 0 });
    expect(moves.ending).toBe('finished');
  });

  it('coasts to rest on the flat after v²/(2μg)', () => {
    const run = simulate(inclinedPlane(0), [[0, 0], [500, 0]], { ...straight, startSpeed: 10, dragArea: 0 });
    const last = run.samples.at(-1)!;
    expect(run.ending).toBe('stopped');
    expect(last.speed).toBe(0);
    expect(last.point.s).toBeCloseTo(100 / (2 * 0.05 * 9.81), 6);
    expect(last.time).toBeCloseTo(10 / (0.05 * 9.81), 6);
    expect(last.energy.frictionHeat).toBeCloseTo(0.5 * 80 * 100, 6);
  });

  it('stops partway up the far side of a bowl and never goes backward', () => {
    const run = simulate(bowl(100), [[-60, 0], [90, 0]], straight);
    expect(run.ending).toBe('stopped');
    const x = run.samples.at(-1)!.point.position[0];
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(60);
    for (let i = 1; i < run.samples.length; i++) {
      expect(run.samples[i].speed).toBeGreaterThanOrEqual(0);
      expect(run.samples[i].point.s).toBeGreaterThanOrEqual(run.samples[i - 1].point.s);
    }
    expect(run.energyDrift).toBeLessThan(1e-6);
  });
});

describe('braking', () => {
  it('holds the chosen speed on a steady slope', () => {
    const run = simulate(inclinedPlane(20), [[0, 0], [500, 0]], DEFAULT_SETTINGS);
    expect(run.samples.at(-1)!.speed).toBeCloseTo(12, 3);
    for (const s of run.samples) expect(s.speed).toBeLessThan(12.001);
  });

  it('never exceeds the maximum, so a steep slope wins', () => {
    const run = simulate(inclinedPlane(35), [[0, 0], [300, 0]], DEFAULT_SETTINGS);
    expect(run.samples.at(-1)!.speed).toBeGreaterThan(12);
  });

  it('never speeds the skier up', () => {
    const slow = simulate(demoMountain, demoLine, DEFAULT_SETTINGS);
    const fast = simulate(demoMountain, demoLine, straight);
    expect(fast.samples.at(-1)!.time).toBeLessThan(slow.samples.at(-1)!.time);
    // Below the target on nearly flat ground, the brake is never touched.
    const gentle = simulate(inclinedPlane(4), [[0, 0], [100, 0]], DEFAULT_SETTINGS);
    expect(gentle.samples.at(-1)!.energy.brakeHeat).toBe(0);
  });
});

describe('a run', () => {
  it('has load factor cos θ on a steady straight slope and 1 on the flat', () => {
    const slope = simulate(inclinedPlane(30), [[0, 0], [100, 0]], straight);
    for (const s of slope.samples) expect(s.loadFactor).toBeCloseTo(Math.cos(Math.PI / 6), 9);
    const flat = simulate(inclinedPlane(0), [[0, 0], [20, 0]], { ...straight, startSpeed: 10 });
    for (const s of flat.samples) expect(s.loadFactor).toBeCloseTo(1, 9);
  });

  it('marks air over a crest taken too fast, and keeps the skier on the line', () => {
    const run = simulate(rollingHill(40), [[-30, 0], [80, 0]], { ...straight, startSpeed: 30 });
    expect(run.air).toHaveLength(1);
    expect(run.ending).toBe('finished');
  });

  it('keeps every energy sample equal to the total', () => {
    const { samples } = simulate(demoMountain, demoLine, DEFAULT_SETTINGS);
    const total = totalEnergy(samples[0].energy);
    for (const s of samples) expect(Math.abs(totalEnergy(s.energy) / total - 1)).toBeLessThan(0.001);
  });

  it('is identical every time', () => {
    const [a, b] = [1, 2].map(() => simulate(demoMountain, demoLine, DEFAULT_SETTINGS));
    expect(a.samples).toEqual(b.samples);
  });

  it('rejects impossible settings', () => {
    for (const bad of [{ mass: 0 }, { friction: -1 }, { dragArea: NaN }, { timeStep: 0.02 }]) {
      expect(() => simulate(demoMountain, demoLine, { ...straight, ...bad })).toThrow(RangeError);
    }
  });

  it('stays balanced on random zigzag lines in every style', () => {
    let seed = 1;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    let worst = 0;
    let completed = 0;
    for (let i = 0; i < 45; i++) {
      const clicks: [number, number][] = [];
      let y = 500;
      while (y > -900) {
        clicks.push([-100 + 300 * (random() - 0.5), y]);
        y -= 15 + 150 * random();
      }
      const settings = { ...DEFAULT_SETTINGS, ...Object.values(STYLES)[i % 3] };
      try {
        worst = Math.max(worst, simulate(demoMountain, clicks, settings).energyDrift);
        completed++;
      } catch (error) {
        // A random line may double back too sharply. That must be reported, not mis-simulated.
        if (!(error instanceof PathError)) throw error;
      }
    }
    expect(completed).toBeGreaterThan(30);
    expect(worst).toBeLessThan(0.001);
  });
});

it('air density matches the standard atmosphere', () => {
  expect(airDensityAt(0)).toBeCloseTo(1.225, 3);
  expect(airDensityAt(3500)).toBeCloseTo(0.863, 3);
});

it('physics and terrain import nothing outside themselves', () => {
  for (const dir of ['src/physics', 'src/terrain']) {
    for (const file of readdirSync(dir)) {
      const imports = readFileSync(`${dir}/${file}`, 'utf8').matchAll(/from '([^']+)'/g);
      for (const [, target] of imports) expect(target).toMatch(/^(\.|\.\.\/(terrain|physics))\/[\w]+\.ts$/);
    }
  }
});
