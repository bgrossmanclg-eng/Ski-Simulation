/** The parts of the interface that are plain calculation. */
import { describe, expect, it } from 'vitest';
import { STYLES, DEFAULT_SETTINGS } from '../src/physics/settings.ts';
import { simulate } from '../src/physics/simulate.ts';
import type { Vec3 } from '../src/physics/vec3.ts';
import { MOUNTAINS } from '../src/terrain/catalog.ts';
import { raycast } from '../src/terrain/raycast.ts';
import { frameAt } from '../src/ui/playback.ts';
import { formatLength, formatSpeed, ticks, UNITS } from '../src/ui/units.ts';

const run = (id: string, style: keyof typeof STYLES) =>
  simulate(MOUNTAINS[id].terrain, MOUNTAINS[id].example, { ...DEFAULT_SETTINGS, ...STYLES[style] });

describe('example lines', () => {
  it.each(Object.keys(MOUNTAINS))('%s works in one click in every style', (id) => {
    for (const style of Object.keys(STYLES) as (keyof typeof STYLES)[]) {
      const result = run(id, style);
      expect(result.samples.at(-1)!.point.s).toBeGreaterThan(100);
      expect(result.energyDrift).toBeLessThan(0.001);
    }
  });

  it('the rolling hill launches a straight-liner but not a controlled skier', () => {
    expect(run('rollers', 'Controlled').air).toHaveLength(0);
    expect(run('rollers', 'Straight-line').air.length).toBeGreaterThan(0);
  });

  it('the bowl stops the skier on the far side', () => {
    expect(run('bowl', 'Straight-line').ending).toBe('stopped');
  });
});

describe('raycast', () => {
  const { terrain } = MOUNTAINS.demo;
  const aim = (from: Vec3, [x, y]: [number, number]): Vec3 => {
    const d = [x - from[0], y - from[1], terrain.height(x, y) - from[2]];
    const length = Math.hypot(...d);
    return [d[0] / length, d[1] / length, d[2] / length];
  };

  it('finds the exact spot aimed at', () => {
    const from: Vec3 = [800, -3500, 5200];
    for (const spot of [[0, 0], [-150, 430], [300, -700], [-900, -900]] as [number, number][]) {
      const hit = raycast(terrain, from, aim(from, spot))!;
      expect(Math.hypot(hit[0] - spot[0], hit[1] - spot[1])).toBeLessThan(0.01);
    }
  });

  it('works looking straight down', () => {
    const hit = raycast(terrain, [40, -60, 6000], [0, 0, -1])!;
    expect(hit).toEqual([40, -60]);
  });

  it('returns the near side when the target is hidden behind the summit', () => {
    const from: Vec3 = [-100, -3000, 3300];
    const hit = raycast(terrain, from, aim(from, [-100, 1100]))!;
    expect(hit[1]).toBeLessThan(500);
  });

  it('misses the sky and the empty space beside the mountain', () => {
    expect(raycast(terrain, [0, -3000, 4000], [0, 0.8, 0.6])).toBeNull();
    expect(raycast(terrain, [0, -3000, 4000], [0, -0.8, -0.6])).toBeNull();
    expect(raycast(terrain, [5000, 0, 4000], [0, 0, -1])).toBeNull();
  });
});

describe('frameAt', () => {
  const result = run('demo', 'Straight-line');

  it('matches the samples exactly and interpolates between them', () => {
    const [a, b] = result.samples.slice(200, 202);
    expect(frameAt(result, a.time).speed).toBe(a.speed);
    expect(frameAt(result, (a.time + b.time) / 2).speed).toBeCloseTo((a.speed + b.speed) / 2, 12);
  });

  it('holds the first and last frames outside the run', () => {
    expect(frameAt(result, -1).time).toBe(0);
    const last = result.samples.at(-1)!;
    expect(frameAt(result, last.time + 100).speed).toBe(last.speed);
  });
});

describe('units', () => {
  it('converts only for display', () => {
    expect(formatSpeed(10, UNITS.us)).toBe('22.4 mph');
    expect(formatSpeed(10, UNITS.si)).toBe('10.0 m/s');
    expect(formatLength(1000, UNITS.us)).toBe('3,281 ft');
  });

  it('makes round axis values that cover the data', () => {
    expect(ticks(40.3, 3)).toEqual([0, 20, 40, 60]);
    expect(ticks(0.7, 3)).toEqual([0, 0.5, 1]);
    for (const max of [0.01, 1, 3.3, 9.99, 78, 1234]) expect(ticks(max, 4).at(-1)).toBeGreaterThanOrEqual(max);
  });
});
