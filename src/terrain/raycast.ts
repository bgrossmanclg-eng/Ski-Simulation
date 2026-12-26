import type { Vec3 } from '../physics/vec3.ts';
import type { Terrain } from './types.ts';

/**
 * Where a ray first meets the snow, as [x, y], or null if it misses. Uses the terrain's own
 * height function rather than the drawn triangles, so a click lands exactly where it should.
 */
export function raycast(terrain: Terrain, origin: Vec3, direction: Vec3): [number, number] | null {
  // Clip the ray to the terrain's footprint.
  const { xmin, xmax, ymin, ymax } = terrain.bounds;
  let near = 0;
  let far = Infinity;
  for (const [o, d, min, max] of [
    [origin[0], direction[0], xmin, xmax],
    [origin[1], direction[1], ymin, ymax],
  ]) {
    if (d === 0) {
      if (o < min || o > max) return null;
      continue;
    }
    near = Math.max(near, Math.min((min - o) / d, (max - o) / d));
    far = Math.min(far, Math.max((min - o) / d, (max - o) / d));
  }
  if (near > far) return null;
  // Looking straight down never leaves the footprint, so stop well below any ground.
  far = Math.min(far, near + 1e5);

  const above = (t: number) =>
    origin[2] + t * direction[2] -
    terrain.height(origin[0] + t * direction[0], origin[1] + t * direction[1]);
  if (above(near) <= 0) return null; // meets the cut side of the block, not the snow

  const horizontal = Math.hypot(direction[0], direction[1]);
  const size = Math.max(xmax - xmin, ymax - ymin);
  let t = near;
  while (t < far) {
    // Step at most 1/500 of the block sideways, but drop quickly while high above the ground.
    const clearance = above(t);
    const step = Math.max(size / 500, clearance / 4) / Math.max(horizontal, -direction[2], 1e-9);
    const next = Math.min(t + step, far);
    if (above(next) <= 0) {
      let lo = t;
      let hi = next;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (above(mid) > 0) lo = mid;
        else hi = mid;
      }
      return [origin[0] + lo * direction[0], origin[1] + lo * direction[1]];
    }
    t = next;
  }
  return null;
}
