import type { Bounds, Terrain } from './types.ts';

/** The four Phase 1 mountains. Every derivative here is exact, not numerical. */

const square = (half: number): Bounds => ({ xmin: -half, xmax: half, ymin: -half, ymax: half });

/** A plane that drops toward +x at the given angle. Angle 0 gives flat ground. */
export function inclinedPlane(angleDeg: number, baseElevation = 3000, half = 1000): Terrain {
  const slope = Math.tan((angleDeg * Math.PI) / 180);
  return {
    height: (x) => baseElevation - slope * x,
    gradient: () => [-slope, 0],
    hessian: () => [0, 0, 0],
    bounds: square(half),
  };
}

/** The paraboloid z = z0 + r²/(2R). Its radius of curvature at the bottom is exactly R. */
export function bowl(radius: number, bottomElevation = 3000, half = radius): Terrain {
  return {
    height: (x, y) => bottomElevation + (x * x + y * y) / (2 * radius),
    gradient: (x, y) => [x / radius, y / radius],
    hessian: () => [1 / radius, 0, 1 / radius],
    bounds: square(half),
  };
}

/**
 * Cosine rollers running north-south, with a crest at x = 0.
 * z = z0 + A cos(kx), and A = 1/(R k²) makes the crest's radius of curvature exactly R.
 */
export function rollingHill(
  crestRadius: number,
  wavelength = 4 * crestRadius,
  meanElevation = 3000,
  half = wavelength,
): Terrain {
  const k = (2 * Math.PI) / wavelength;
  const A = 1 / (crestRadius * k * k);
  return {
    height: (x) => meanElevation + A * Math.cos(k * x),
    gradient: (x) => [-A * k * Math.sin(k * x), 0],
    hessian: (x) => [-A * k * k * Math.cos(k * x), 0, 0],
    bounds: square(half),
  };
}

/** The same terrain tipped so that it also drops toward +x at the given angle. */
export function tilted(terrain: Terrain, angleDeg: number): Terrain {
  const slope = Math.tan((angleDeg * Math.PI) / 180);
  return {
    ...terrain,
    height: (x, y) => terrain.height(x, y) - slope * x,
    gradient: (x, y) => {
      const [zx, zy] = terrain.gradient(x, y);
      return [zx - slope, zy];
    },
  };
}

/** An elliptical Gaussian bump (or hollow, if amplitude < 0). */
export interface Bump {
  x: number;
  y: number;
  /** Height of the bump, meters. */
  amplitude: number;
  /** Half-width along the bump's own long and short axes, meters. */
  sigmaU: number;
  sigmaV: number;
  /** Direction of the u axis, degrees counterclockwise from east. */
  angleDeg?: number;
}

/** z = base + sum of A exp(-Q/2), where Q = a dx² + 2b dx dy + c dy². */
export function sumOfBumps(base: number, bumps: Bump[], bounds: Bounds): Terrain {
  const terms = bumps.map((bump) => {
    const angle = ((bump.angleDeg ?? 0) * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const pu = 1 / bump.sigmaU ** 2;
    const pv = 1 / bump.sigmaV ** 2;
    return {
      x0: bump.x,
      y0: bump.y,
      A: bump.amplitude,
      a: cos * cos * pu + sin * sin * pv,
      b: cos * sin * (pu - pv),
      c: sin * sin * pu + cos * cos * pv,
    };
  });
  return {
    height(x, y) {
      let z = base;
      for (const t of terms) {
        const dx = x - t.x0;
        const dy = y - t.y0;
        z += t.A * Math.exp(-(t.a * dx * dx + 2 * t.b * dx * dy + t.c * dy * dy) / 2);
      }
      return z;
    },
    gradient(x, y) {
      let zx = 0;
      let zy = 0;
      for (const t of terms) {
        const dx = x - t.x0;
        const dy = y - t.y0;
        const e = t.A * Math.exp(-(t.a * dx * dx + 2 * t.b * dx * dy + t.c * dy * dy) / 2);
        zx -= e * (t.a * dx + t.b * dy);
        zy -= e * (t.b * dx + t.c * dy);
      }
      return [zx, zy];
    },
    hessian(x, y) {
      let zxx = 0;
      let zxy = 0;
      let zyy = 0;
      for (const t of terms) {
        const dx = x - t.x0;
        const dy = y - t.y0;
        const e = t.A * Math.exp(-(t.a * dx * dx + 2 * t.b * dx * dy + t.c * dy * dy) / 2);
        const qx = t.a * dx + t.b * dy;
        const qy = t.b * dx + t.c * dy;
        zxx += e * (qx * qx - t.a);
        zxy += e * (qx * qy - t.b);
        zyy += e * (qy * qy - t.c);
      }
      return [zxx, zxy, zyy];
    },
    bounds,
  };
}
