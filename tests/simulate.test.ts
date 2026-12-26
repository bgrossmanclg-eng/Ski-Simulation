import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { airDensityAt } from '../src/physics/atmosphere.ts';
import { forcesAt } from '../src/physics/forces.ts';
import { buildPath, PathError } from '../src/physics/path.ts';
import { DEFAULT_SETTINGS, SNOW, STYLES, type Settings } from '../src/physics/settings.ts';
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

describe('a frictionless skier', () => {
  const free: Settings = { ...straight, startSpeed: 0, friction: 0, dragArea: 0 };

  it('released in a bowl comes to rest at the same height, never moving backward', () => {
    for (const x of [20, 25, 30, 35, 40, 45]) {
      const { samples, path } = simulate(bowl(50), [[-x, 0], [x, 0]], free);
      const last = samples.at(-1)!;
      expect(last.speed).toBeGreaterThanOrEqual(0);
      expect(last.speed).toBeLessThan(0.01);
      expect(last.point.s).toBeCloseTo(path.length, 4);
      for (let i = 1; i < samples.length; i++) {
        expect(samples[i].point.s).toBeGreaterThanOrEqual(samples[i - 1].point.s);
      }
    }
  });

  it('lands exactly on the end of the line', () => {
    const clicks: [number, number][] = [[0, 0], [200 * Math.cos(Math.PI / 6), 0]];
    const last = simulate(inclinedPlane(30), clicks, free).samples.at(-1)!;
    expect(last.speed).toBeCloseTo(Math.sqrt(2 * 9.81 * 100), 6);
    expect(last.time).toBeCloseTo(Math.sqrt((2 * 200) / (9.81 / 2)), 6);
  });
});

describe('the energy check', () => {
  it('reaches RK4 accuracy', () => {
    // A second-order method drifts about 1e-7 here; RK4 drifts about 2e-10.
    const run = simulate(bowl(50), [[-30, 0], [30, 0]], { ...straight, startSpeed: 5, friction: 0, dragArea: 0 });
    expect(run.energyDrift).toBeLessThan(1e-9);
  });

  it.each([0.98, 1.02])('catches a slope that disagrees with the height (x %d)', (k) => {
    const plane = inclinedPlane(30);
    const wrong = { ...plane, gradient: (): [number, number] => [k * plane.gradient(0, 0)[0], 0] };
    expect(simulate(wrong, [[0, 0], [200, 0]], straight).energyDrift).toBeCloseTo(0.02, 3);
  });

  it('measures potential energy from the lowest point on the line', () => {
    const { samples } = simulate(bowl(50), [[-30, 0], [20, 0]], straight);
    expect(samples[0].energy.potential / (80 * 9.81 * 9)).toBeCloseTo(1, 3);
  });
});

describe('braking', () => {
  const controlled = (targetSpeed: number, maxDeceleration: number): Settings =>
    ({ ...DEFAULT_SETTINGS, braking: { targetSpeed, maxDeceleration } });

  it('can hold the default speed on a 40° slope', () => {
    const run = simulate(inclinedPlane(40), [[0, 0], [500, 0]], DEFAULT_SETTINGS);
    expect(run.samples.at(-1)!.speed).toBeCloseTo(DEFAULT_SETTINGS.braking!.targetSpeed, 3);
  });

  it('holds the chosen speed on a steady slope', () => {
    const run = simulate(inclinedPlane(20), [[0, 0], [500, 0]], controlled(12, 3));
    expect(run.samples.at(-1)!.speed).toBeCloseTo(12, 3);
    for (const s of run.samples) expect(s.speed).toBeLessThan(12.001);
  });

  it('never exceeds the maximum, so a steep slope wins', () => {
    const run = simulate(inclinedPlane(35), [[0, 0], [300, 0]], controlled(12, 3));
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
    for (const s of slope.samples) {
      expect(s.loadFactor).toBeCloseTo(Math.cos(Math.PI / 6), 9);
      expect(s.normalForce).toBeCloseTo(80 * 9.81 * Math.cos(Math.PI / 6), 6);
    }
    const flat = simulate(inclinedPlane(0), [[0, 0], [20, 0]], { ...straight, startSpeed: 10 });
    for (const s of flat.samples) expect(s.loadFactor).toBeCloseTo(1, 9);
  });

  it('marks air over a crest taken too fast, and keeps the skier on the line', () => {
    const run = simulate(rollingHill(40), [[-30, 0], [80, 0]], { ...straight, startSpeed: 30 });
    expect(run.air).toHaveLength(1);
    expect(run.ending).toBe('finished');
    const already = simulate(rollingHill(40), [[0, 0], [60, 0]], { ...straight, startSpeed: 30 });
    expect(already.air[0].start.time).toBe(0);
  });

  it('keeps every energy sample equal to the total', () => {
    const { samples } = simulate(demoMountain, demoLine, DEFAULT_SETTINGS);
    const total = totalEnergy(samples[0].energy);
    for (const s of samples) expect(Math.abs(totalEnergy(s.energy) / total - 1)).toBeLessThan(0.001);
  });

  // Turns near the tightest accepted. Tabulating arc length every 0.5 m makes these drift 0.2-0.3%.
  it.each<{ clicks: [number, number][] }>([
    { clicks: [[0, 0], [0.7, 1.3], [1.9, 0.4], [3.2, 1.9], [4.3, 0.8]] },
    { clicks: [[0, 0], [0.9, -1.3], [2.5, -0.6], [3.1, -2], [4.3, -1.2]] },
    { clicks: [[0, 0], [-1.1, -0.8], [-1.7, 0.2], [-3.3, -0.6], [-4.5, 1.1]] },
  ])('stays balanced through very tight turns: $clicks', ({ clicks }) => {
    const run = simulate(demoMountain, clicks, { ...DEFAULT_SETTINGS, startSpeed: 5 });
    expect(run.energyDrift).toBeLessThan(0.001);
  });

  it('is identical every time', () => {
    const [a, b] = [1, 2].map(() => simulate(demoMountain, demoLine, DEFAULT_SETTINGS));
    expect(a.samples).toEqual(b.samples);
  });

  it('rejects impossible settings', () => {
    for (const bad of [{ mass: 0 }, { friction: -1 }, { dragArea: NaN }, { timeStep: 0.02 }, { gravity: 0 },
      { startSpeed: -1 }, { braking: { targetSpeed: 0, maxDeceleration: 3 } },
      { braking: { targetSpeed: 12, maxDeceleration: -1 } }]) {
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

it('settings match the tables in Section 5 of the spec', () => {
  expect(DEFAULT_SETTINGS).toMatchObject({
    mass: 80, gravity: 9.81, friction: 0.05, dragArea: 0.6, airDensity: 'altitude', startSpeed: 0.5,
    braking: { maxDeceleration: 5 },
  });
  expect(SNOW).toEqual({ 'Fast groomer': 0.03, 'Packed powder': 0.05, 'Soft snow': 0.08, 'Wet and heavy': 0.12 });
  expect(STYLES.Racer).toMatchObject({ braking: null, dragArea: 0.3, friction: 0.03 });
  expect(STYLES['Straight-line']).toMatchObject({ braking: null, dragArea: 0.6 });
});

it("drag uses the air density at the skier's altitude", () => {
  const path = buildPath([[0, 0], [100, 0]], inclinedPlane(0, 3500));
  // ½ (0.8632)(0.6)(20²) = 103.6 N
  expect(forcesAt(path.at(20), 20, straight).drag).toBeCloseTo(103.6, 1);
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
