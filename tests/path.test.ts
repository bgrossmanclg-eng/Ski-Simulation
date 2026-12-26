import { describe, expect, it } from 'vitest';
import { buildPath, PathError } from '../src/physics/path.ts';
import { addScaled, dot, norm, scale } from '../src/physics/vec3.ts';
import { demoLine, demoMountain } from '../src/terrain/demo.ts';
import { bowl, inclinedPlane } from '../src/terrain/formulas.ts';

describe('buildPath', () => {
  const path = buildPath(demoLine, demoMountain);

  it('passes through every click and stays on the terrain', () => {
    for (const [x, y] of demoLine) {
      const nearest = Math.min(...path.points.map((p) => Math.hypot(p.position[0] - x, p.position[1] - y)));
      expect(nearest).toBeLessThan(0.51);
    }
    for (const { position: [x, y, z] } of path.points) expect(z).toBe(demoMountain.height(x, y));
  });

  it('is spaced evenly, about 1 m apart, in 3D arc length', () => {
    for (let i = 1; i < path.points.length; i++) {
      const a = path.points[i - 1].position;
      const chord = norm(addScaled(path.points[i].position, a, -1));
      expect(chord).toBeGreaterThan(0.98);
      expect(chord).toBeLessThan(1.02);
    }
  });

  it('has T = dr/ds and K = dT/ds, with K perpendicular to T', () => {
    const d = 1e-3;
    for (let s = 1.3; s < path.length - 1; s += 7.7) {
      const [before, here, after] = [path.at(s - d), path.at(s), path.at(s + d)];
      const T = scale(addScaled(after.position, before.position, -1), 1 / (2 * d));
      const K = scale(addScaled(after.tangent, before.tangent, -1), 1 / (2 * d));
      expect(norm(addScaled(T, here.tangent, -1))).toBeLessThan(1e-4);
      expect(norm(addScaled(K, here.curvature, -1))).toBeLessThan(1e-4);
      expect(norm(here.tangent)).toBeCloseTo(1, 12);
      expect(norm(here.normal)).toBeCloseTo(1, 12);
      expect(dot(here.tangent, here.curvature)).toBeCloseTo(0, 12);
      expect(dot(here.tangent, here.normal)).toBeCloseTo(0, 12);
    }
  });

  it('gets lengths right: straight down a 30° plane, and across a parabola', () => {
    const straight = buildPath([[0, 0], [100, 0]], inclinedPlane(30));
    expect(straight.length).toBeCloseTo(100 / Math.cos(Math.PI / 6), 9);
    expect(straight.at(straight.length).horizontal).toBeCloseTo(100, 9);
    // Arc length of z = x²/(2R) from 0 to x is (x/2)√(1+x²/R²) + (R/2) asinh(x/R).
    const parabola = buildPath([[0, 0], [40, 0]], bowl(50));
    expect(parabola.length).toBeCloseTo(20 * Math.hypot(1, 0.8) + 25 * Math.asinh(0.8), 8);
  });

  it('finds the lowest point even when it is mid-line', () => {
    expect(buildPath([[-30, 0], [20, 0]], bowl(50)).lowest).toBeCloseTo(3000, 2);
  });

  it('accepts an ordinary hairpin', () => {
    expect(buildPath([[0, 0], [60, 0], [0, 15]], inclinedPlane(20)).length).toBeGreaterThan(120);
  });

  it('keeps arc length accurate through the tightest turns', () => {
    // A 1 m zigzag whose tips are near the sharpest accepted.
    const tight = buildPath([[0, 0], [1.5, 0], [1, 1.4], [2.5, 1.2], [2, 2.6]], demoMountain);
    let measured = 0;
    let last = tight.at(0).position;
    for (let i = 1; i <= 20000; i++) {
      const next = tight.at((tight.length * i) / 20000).position;
      measured += norm(addScaled(next, last, -1));
      last = next;
    }
    expect(measured / tight.length).toBeCloseTo(1, 5);
  });

  it('ignores a double-click', () => {
    const plane = inclinedPlane(20);
    const once = buildPath([[0, 0], [50, 20], [100, 0]], plane);
    const twice = buildPath([[0, 0], [50, 20], [50.1, 20], [100, 0]], plane);
    expect(twice.length).toBe(once.length);
  });

  it.each<[string, [number, number][]]>([
    ['too few points', [[0, 0]]],
    ['the same point twice', [[0, 0], [0, 0]]],
    ['a line that reverses in place', [[0, 0], [100, 0], [0, 0]]],
    ['a short reversal', [[0, 0], [2, 0], [0, 0]]],
    ['a short reversal along y', [[0, 0], [0, 1], [0, 0]]],
    ['a hairpin with a 2 cm tip', [[0, 0], [20, 0], [0, 2]]],
    ['a line that leaves to the east', [[0, 0], [5000, 0]]],
    ['a line that leaves to the west', [[0, 0], [-5000, 0]]],
    ['a line that leaves to the north', [[0, 0], [0, 5000]]],
    ['a line that leaves to the south', [[0, 0], [0, -5000]]],
  ])('explains %s', (_name, clicks) => {
    expect(() => buildPath(clicks, inclinedPlane(20))).toThrow(PathError);
  });
});
