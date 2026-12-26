import { sumOfBumps } from './formulas.ts';

/** A made-up 2.4 km square mountain: one summit, two ridges, a gully and some rollers. */
export const demoMountain = sumOfBumps(
  2900,
  [
    // Summit and the broad mass beneath it.
    { x: -150, y: 520, amplitude: 250, sigmaU: 400, sigmaV: 360 },
    { x: -80, y: 420, amplitude: 430, sigmaU: 900, sigmaV: 760 },
    // East and west ridges running down from the summit.
    { x: 330, y: 150, amplitude: 90, sigmaU: 380, sigmaV: 130, angleDeg: -50 },
    { x: -600, y: 180, amplitude: 100, sigmaU: 400, sigmaV: 140, angleDeg: -120 },
    // A second, lower peak behind.
    { x: 680, y: 820, amplitude: 170, sigmaU: 260, sigmaV: 220, angleDeg: 30 },
    // The gully between the ridges.
    { x: -110, y: -60, amplitude: -45, sigmaU: 330, sigmaV: 100, angleDeg: -85 },
    // A bench partway down, then two big rollers that make a skier climb a little.
    { x: -60, y: -290, amplitude: 34, sigmaU: 230, sigmaV: 62, angleDeg: 5 },
    { x: 30, y: -560, amplitude: 24, sigmaU: 210, sigmaV: 56, angleDeg: -8 },
    { x: -280, y: -480, amplitude: 14, sigmaU: 110, sigmaV: 70, angleDeg: 20 },
  ],
  { xmin: -1200, xmax: 1200, ymin: -1200, ymax: 1200 },
);

/** Clicks for the example line: down the main face in linked turns, over the rollers. */
export const demoLine: [number, number][] = [
  [-150, 430],
  [-60, 310],
  [-170, 170],
  [-60, 20],
  [-160, -130],
  [-40, -290],
  [-100, -450],
  [20, -620],
  [0, -800],
];
