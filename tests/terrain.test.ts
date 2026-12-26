import { describe, expect, it } from 'vitest';
import { demoMountain } from '../src/terrain/demo.ts';
import { bowl, inclinedPlane, rollingHill, tilted } from '../src/terrain/formulas.ts';

describe.each([
  ['inclined plane', inclinedPlane(30)],
  ['bowl', bowl(50)],
  ['rolling hill', rollingHill(40)],
  ['tilted hill', tilted(rollingHill(40), 12)],
  ['demo mountain', demoMountain],
])('%s', (_name, terrain) => {
  it('has a gradient and hessian that match finite differences of the height', () => {
    const { xmin, xmax, ymin, ymax } = terrain.bounds;
    const d = 0.01;
    for (let i = 1; i < 12; i++) {
      for (let j = 1; j < 12; j++) {
        const x = xmin + ((xmax - xmin) * i) / 12.3;
        const y = ymin + ((ymax - ymin) * j) / 12.7;
        const [zx, zy] = terrain.gradient(x, y);
        expect(zx).toBeCloseTo((terrain.height(x + d, y) - terrain.height(x - d, y)) / (2 * d), 5);
        expect(zy).toBeCloseTo((terrain.height(x, y + d) - terrain.height(x, y - d)) / (2 * d), 5);
        const east = terrain.gradient(x + d, y);
        const west = terrain.gradient(x - d, y);
        const north = terrain.gradient(x, y + d);
        const south = terrain.gradient(x, y - d);
        const [zxx, zxy, zyy] = terrain.hessian(x, y);
        expect(zxx).toBeCloseTo((east[0] - west[0]) / (2 * d), 5);
        expect(zxy).toBeCloseTo((east[1] - west[1]) / (2 * d), 5);
        expect(zxy).toBeCloseTo((north[0] - south[0]) / (2 * d), 5);
        expect(zyy).toBeCloseTo((north[1] - south[1]) / (2 * d), 5);
      }
    }
  });
});

it('the demo mountain is ski-hill steep, not a cliff', () => {
  let steepest = 0;
  for (let x = -1200; x <= 1200; x += 10) {
    for (let y = -1200; y <= 1200; y += 10) steepest = Math.max(steepest, Math.hypot(...demoMountain.gradient(x, y)));
  }
  const degrees = (Math.atan(steepest) * 180) / Math.PI;
  expect(degrees).toBeGreaterThan(30);
  expect(degrees).toBeLessThan(50);
});
