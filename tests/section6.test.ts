/** The physics tests from Section 6 of docs/SPEC.md. Never loosen one to make it pass. */
import { afterAll, describe, expect, it } from 'vitest';
import { forcesAt } from '../src/physics/forces.ts';
import { buildPath } from '../src/physics/path.ts';
import { DEFAULT_SETTINGS, STYLES, type Settings } from '../src/physics/settings.ts';
import { simulate, simulatePath, type Run } from '../src/physics/simulate.ts';
import { demoLine, demoMountain } from '../src/terrain/demo.ts';
import { bowl, inclinedPlane, rollingHill } from '../src/terrain/formulas.ts';
import type { Terrain } from '../src/terrain/types.ts';

const base: Settings = { ...DEFAULT_SETTINGS, mass: 80, gravity: 9.81, braking: null, startSpeed: 0 };
const frictionless: Settings = { ...base, friction: 0, dragArea: 0 };

const table: Record<string, { expected: string; measured: string; error: string }> = {};

/** Check a value against the spec's number, within 0.5% unless told otherwise. */
function check(name: string, measured: number, expected: number, digits: number, tolerance = 0.005) {
  const error = Math.abs(measured / expected - 1);
  table[name] = {
    expected: expected.toFixed(digits),
    measured: measured.toFixed(digits),
    error: `${(100 * error).toFixed(3)}%`,
  };
  expect(error).toBeLessThan(tolerance);
}

/** Check that a fractional error stays under a limit. */
function checkSmall(name: string, measured: number, limit: number) {
  table[name] = { expected: `< ${100 * limit}%`, measured: `${(100 * measured).toExponential(1)}%`, error: '' };
  expect(measured).toBeLessThan(limit);
}

const finalSpeed = (run: Run) => {
  expect(run.ending).toBe('finished');
  return run.samples.at(-1)!.speed;
};

/** The arc length where the path passes nearest to x = 0. */
function atOrigin(terrain: Terrain, halfWidth: number) {
  const path = buildPath([[-halfWidth, 0], [halfWidth, 0]], terrain);
  return path.at(path.length / 2);
}

describe('Section 6', () => {
  afterAll(() => console.table(table));

  // Three different shapes, each losing exactly 100 m from start to finish.
  const run30 = 100 / Math.tan(Math.PI / 6);
  const rim = Math.sqrt(2 * 200 * 100);
  it.each<[string, Terrain, [number, number][]]>([
    ['straight', inclinedPlane(30), [[0, 0], [run30, 0]]],
    ['S-turns', inclinedPlane(30), [[0, 0], [50, 40], [90, -30], [130, 25], [run30, 0]]],
    ['curved bowl', bowl(200), [[-rim, 0], [-120, 30], [-60, -25], [0, 0]]],
  ])('Energy only: %s', (shape, terrain, clicks) => {
    const run = simulate(terrain, clicks, frictionless);
    const heights = run.path.points.map((p) => p.position[2]);
    expect(heights[0] - heights.at(-1)!).toBeCloseTo(100, 6);
    check(`Energy only, ${shape} (m/s)`, finalSpeed(run), 44.29, 2);
  });

  /** A straight run down a 30° plane, measured along the slope. */
  const plane30 = (length: number, settings: Settings) =>
    simulate(inclinedPlane(30, 3000, 1e5), [[0, 0], [length * Math.cos(Math.PI / 6), 0]], settings);

  it('Friction', () => {
    const run = plane30(200, { ...base, dragArea: 0 });
    check('Friction: acceleration (m/s²)', run.samples[0].acceleration, 4.48, 3);
    check('Friction: speed (m/s)', finalSpeed(run), 42.33, 2);
  });

  it('Drag', () => {
    check('Drag (m/s)', finalSpeed(plane30(200, { ...base, airDensity: 0.86 })), 31.73, 2);
  });

  it('Terminal speed', () => {
    check('Terminal speed (m/s)', finalSpeed(plane30(3000, { ...base, airDensity: 0.86 })), 37.27, 2);
  });

  it('Bowl bottom', () => {
    const terrain = bowl(50);
    check('Bowl bottom: load factor', forcesAt(atOrigin(terrain, 30), 15, base).loadFactor, 1.459, 3);

    // The same thing from a full run: release from the height that gives 15 m/s at the bottom.
    const startX = 15 * Math.sqrt(50 / 9.81);
    const run = simulate(terrain, [[-startX, 0], [10, 0]], frictionless);
    const bottom = run.samples.reduce((a, b) =>
      Math.abs(a.point.position[0]) < Math.abs(b.point.position[0]) ? a : b);
    expect(bottom.speed).toBeCloseTo(15, 2);
    check('Bowl bottom: in a full run', bottom.loadFactor, 1.459, 3);
  });

  it('Crest', () => {
    const terrain = rollingHill(40);
    const crest = atOrigin(terrain, 30);
    // Solve N(v) = 0 by bisection.
    let lo = 1;
    let hi = 100;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (forcesAt(crest, mid, base).normalForce > 0) lo = mid;
      else hi = mid;
    }
    check('Crest: speed where N = 0 (m/s)', lo, 19.81, 2);

    // In a full run, going over the top just under or just over that speed.
    const over = (crestSpeed: number) => {
      const drop = terrain.height(0, 0) - terrain.height(-30, 0);
      return simulate(terrain, [[-30, 0], [30, 0]], {
        ...frictionless,
        startSpeed: Math.sqrt(crestSpeed ** 2 + 2 * 9.81 * drop),
      });
    };
    expect(over(19.71).air).toHaveLength(0);
    const { air } = over(19.91);
    expect(air).toHaveLength(1);
    expect(air[0].start.point.position[0]).toBeLessThan(0);
    expect(air[0].start.point.position[0]).toBeGreaterThan(-5);
    expect(air[0].end.point.position[0]).toBeGreaterThan(0);
  });

  it('Flat turn', () => {
    // A 3/4 circle of radius 25 m on level ground, clicked every 5 degrees.
    const clicks = Array.from({ length: 55 }, (_, i): [number, number] => {
      const angle = (i * 5 * Math.PI) / 180;
      return [25 * Math.cos(angle), 25 * Math.sin(angle)];
    });
    const path = buildPath(clicks, inclinedPlane(0));
    const forces = forcesAt(path.at(path.length / 2), 15, base);
    check('Flat turn: load factor', forces.loadFactor, 1.357, 3);
    // Friction uses |R|, so it grows with the turn: 0.05 (80)(9.81)(1.357) N, not 0.05 (80)(9.81).
    check('Flat turn: friction (N)', forces.friction, 53.26, 2);
  });

  it.each(Object.keys(STYLES) as (keyof typeof STYLES)[])('Energy balance: %s', (style) => {
    const run = simulate(demoMountain, demoLine, { ...DEFAULT_SETTINGS, ...STYLES[style] });
    const last = run.samples.at(-1)!.energy;
    expect(run.ending).toBe('finished');
    expect(last.frictionHeat).toBeGreaterThan(0);
    expect(last.dragHeat).toBeGreaterThan(0);
    if (style === 'Controlled') expect(last.brakeHeat).toBeGreaterThan(0);
    checkSmall(`Energy balance: drift, ${style}`, run.energyDrift, 0.001);
  });

  it.each(Object.keys(STYLES) as (keyof typeof STYLES)[])('Step size: %s', (style) => {
    const settings = { ...DEFAULT_SETTINGS, ...STYLES[style] };
    const path = buildPath(demoLine, demoMountain);
    const full = finalSpeed(simulatePath(path, settings));
    const half = finalSpeed(simulatePath(path, { ...settings, timeStep: settings.timeStep / 2 }));
    checkSmall(`Step size: change, ${style}`, Math.abs(half / full - 1), 0.001);
  });

  // The spec's Phase 2 test: needs the bake pipeline, which does not exist yet.
  it.todo('Real scale (Phase 2)');
});
