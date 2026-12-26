import type { Terrain } from '../terrain/types.ts';
import { naturalCubicSpline } from './spline.ts';
import { addScaled, dot, norm, scale, type Vec3 } from './vec3.ts';

/** Everything the physics needs to know about one spot on the line. */
export interface PathPoint {
  /** Arc length from the start, measured in 3D, meters. */
  s: number;
  /** Horizontal distance from the start (what a map would measure), meters. */
  horizontal: number;
  position: Vec3;
  /** Unit tangent T. */
  tangent: Vec3;
  /** Curvature vector K = dT/ds, 1/meters. */
  curvature: Vec3;
  /** The terrain's upward unit normal n. */
  normal: Vec3;
}

export interface SkiPath {
  /** Total 3D length, meters. */
  length: number;
  /** Lowest elevation on the line, meters. Potential energy is measured from here. */
  lowest: number;
  /** Evenly spaced points, about 1 m apart, for drawing and graphs. */
  points: PathPoint[];
  /** The exact point at any arc length (clamped to the ends). */
  at(s: number): PathPoint;
}

/** A line that cannot be built. The message is written for the person drawing. */
export class PathError extends Error {}

/** Clicks closer together than this, in meters, are treated as one (a double-click, say). */
export const MIN_CLICK_SPACING = 0.5;
/** Spacing of the resampled points, meters. */
const SPACING = 1;
/** Spacing of the finer table that arc length is computed from. Coarser than this blurs tight turns. */
const ARC_STEP = 0.25;
/**
 * Tightest turn accepted, as a radius on the map, meters. Anything sharper is really a reversal:
 * no skier could follow it, and a 0.01 s step would jump right over it.
 */
const MIN_TURN_RADIUS = 0.2;

// Three-point Gauss-Legendre quadrature on [-1, 1].
const GAUSS = [
  [-Math.sqrt(0.6), 5 / 9],
  [0, 8 / 9],
  [Math.sqrt(0.6), 5 / 9],
];

export function buildPath(clicks: readonly (readonly [number, number])[], terrain: Terrain): SkiPath {
  const xs: number[] = [];
  const ys: number[] = [];
  const knots: number[] = []; // spline parameter u: straight-line distance between clicks
  for (const [x, y] of clicks) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new PathError('A point is not a number.');
    const last = xs.length - 1;
    if (last < 0) {
      knots.push(0);
    } else {
      const gap = Math.hypot(x - xs[last], y - ys[last]);
      if (gap < MIN_CLICK_SPACING) continue;
      knots.push(knots[last] + gap);
    }
    xs.push(x);
    ys.push(y);
  }
  if (xs.length < 2) throw new PathError('Click at least two points to make a line.');

  const splineX = naturalCubicSpline(knots, xs);
  const splineY = naturalCubicSpline(knots, ys);

  /** Position, first and second derivatives with respect to u, lifted onto the terrain. */
  const evaluate = (u: number) => {
    const [x, x1, x2] = splineX.at(u);
    const [y, y1, y2] = splineY.at(u);
    const [zx, zy] = terrain.gradient(x, y);
    const [zxx, zxy, zyy] = terrain.hessian(x, y);
    const position: Vec3 = [x, y, terrain.height(x, y)];
    // Chain rule on z(u) = h(x(u), y(u)).
    const r1: Vec3 = [x1, y1, zx * x1 + zy * y1];
    const r2: Vec3 = [x2, y2, zxx * x1 * x1 + 2 * zxy * x1 * y1 + zyy * y1 * y1 + zx * x2 + zy * y2];
    return { position, r1, r2, zx, zy };
  };

  // Tabulate arc length s(u) on a fine grid that includes every knot.
  const { xmin, xmax, ymin, ymax } = terrain.bounds;
  let lowest = Infinity;
  let previous: ReturnType<typeof evaluate> | null = null;
  /** Evaluate the next spot along the line, rejecting lines that cannot be skied. */
  const visit = (u: number) => {
    const here = evaluate(u);
    const [x, y, z] = here.position;
    if (x < xmin || x > xmax || y < ymin || y > ymax) {
      throw new PathError('The line leaves the edge of the mountain.');
    }
    const [x1, y1] = here.r1;
    let tooSharp = Math.hypot(x1, y1) < 1e-9;
    if (previous) {
      // Turn radius = distance moved / change of heading.
      const [px1, py1] = previous.r1;
      const heading = Math.abs(Math.atan2(px1 * y1 - py1 * x1, px1 * x1 + py1 * y1));
      const moved = Math.hypot(x - previous.position[0], y - previous.position[1]);
      tooSharp ||= heading * MIN_TURN_RADIUS > moved;
    }
    if (tooSharp) throw new PathError('The line doubles back on itself too sharply. Try a wider turn.');
    lowest = Math.min(lowest, z);
    previous = here;
    return here.r1;
  };

  visit(0);
  const uFine = [0];
  const sFine = [0];
  const hFine = [0];
  for (let k = 0; k + 1 < knots.length; k++) {
    const gap = knots[k + 1] - knots[k];
    const pieces = Math.ceil(gap / ARC_STEP);
    const du = gap / pieces;
    for (let i = 0; i < pieces; i++) {
      let ds = 0;
      let dh = 0;
      for (const [node, weight] of GAUSS) {
        const r1 = visit(knots[k] + (i + (1 + node) / 2) * du);
        ds += (weight * norm(r1) * du) / 2;
        dh += (weight * Math.hypot(r1[0], r1[1]) * du) / 2;
      }
      visit(knots[k] + (i + 1) * du);
      uFine.push(knots[k] + (i + 1) * du);
      sFine.push(sFine[sFine.length - 1] + ds);
      hFine.push(hFine[hFine.length - 1] + dh);
    }
  }
  const length = sFine[sFine.length - 1];

  /**
   * Invert the table with a cubic Hermite in s on each fine interval. The end slopes du/ds = 1/|r'|
   * are exact, so u(s) is smooth and the point it lands on is always exactly on the terrain.
   */
  const uSlope = uFine.map((u) => 1 / norm(evaluate(u).r1));
  const hSlope = uFine.map((u, i) => {
    const { r1 } = evaluate(u);
    return Math.hypot(r1[0], r1[1]) * uSlope[i];
  });

  const at = (sRaw: number): PathPoint => {
    const s = Math.min(Math.max(sRaw, 0), length);
    let lo = 0;
    let hi = sFine.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (sFine[mid] <= s) lo = mid;
      else hi = mid;
    }
    const width = sFine[hi] - sFine[lo];
    const w = (s - sFine[lo]) / width;
    const hermite = (f: number[], slope: number[]) =>
      f[lo] * (1 + 2 * w) * (1 - w) ** 2 +
      f[hi] * w * w * (3 - 2 * w) +
      width * (slope[lo] * w * (1 - w) ** 2 - slope[hi] * w * w * (1 - w));

    const { position, r1, r2, zx, zy } = evaluate(hermite(uFine, uSlope));
    const speed = norm(r1);
    const tangent = scale(r1, 1 / speed);
    // K = (r'' - (r''·T) T) / |r'|²
    const curvature = scale(addScaled(r2, tangent, -dot(r2, tangent)), 1 / (speed * speed));
    const nz = 1 / Math.hypot(zx, zy, 1);
    return {
      s,
      horizontal: hermite(hFine, hSlope),
      position,
      tangent,
      curvature,
      normal: [-zx * nz, -zy * nz, nz],
    };
  };

  const count = Math.max(1, Math.round(length / SPACING));
  const points = Array.from({ length: count + 1 }, (_, i) => at((length * i) / count));
  return { length, lowest, points, at };
}
