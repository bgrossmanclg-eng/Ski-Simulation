import { demoLine, demoMountain } from './demo.ts';
import { bowl, inclinedPlane, rollingHill, tilted } from './formulas.ts';
import type { Terrain } from './types.ts';

export interface Mountain {
  name: string;
  terrain: Terrain;
  /** A line that works in one click. */
  example: [number, number][];
  /** Compass direction [east, north] from the middle toward the opening camera. */
  viewFrom: [number, number];
}

export const MOUNTAINS: Record<string, Mountain> = {
  demo: { name: 'Demo mountain', terrain: demoMountain, example: demoLine, viewFrom: [0.35, -1] },
  plane: {
    name: '25° plane',
    terrain: inclinedPlane(25, 3000, 250),
    example: [[-230, 0], [230, 0]],
    viewFrom: [0.8, -1],
  },
  bowl: {
    name: 'Bowl',
    terrain: bowl(150, 3000, 100),
    example: [[-92, -8], [0, 0], [92, 8]],
    viewFrom: [0.3, -1],
  },
  rollers: {
    name: 'Rolling hill',
    terrain: tilted(rollingHill(40, 110, 3000, 220), 18),
    example: [[-205, -20], [0, 5], [205, -10]],
    viewFrom: [0.7, -1],
  },
};
