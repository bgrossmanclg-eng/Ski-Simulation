import type { Run, Sample } from '../physics/simulate.ts';
import type { Vec3 } from '../physics/vec3.ts';

/** What the screen shows at one instant, between two recorded samples if need be. */
export interface Frame {
  time: number;
  /** Arc length traveled, meters. */
  distance: number;
  position: Vec3;
  tangent: Vec3;
  normal: Vec3;
  snow: Vec3;
  speed: number;
  loadFactor: number;
  /** Angle of the line below horizontal, degrees. Negative means uphill. */
  slope: number;
  airborne: boolean;
}

/** The index of the last sample at or before a time. */
function indexAt(samples: Sample[], time: number): number {
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid].time <= time) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function frameAt(run: Run, time: number): Frame {
  const { samples } = run;
  const i = indexAt(samples, time);
  const a = samples[i];
  const b = samples[Math.min(i + 1, samples.length - 1)];
  const w = b === a ? 0 : Math.min(Math.max((time - a.time) / (b.time - a.time), 0), 1);
  const mix = (p: number, q: number) => p + w * (q - p);
  const mix3 = (p: Vec3, q: Vec3): Vec3 => [mix(p[0], q[0]), mix(p[1], q[1]), mix(p[2], q[2])];
  const tangent = mix3(a.point.tangent, b.point.tangent);
  return {
    time: mix(a.time, b.time),
    distance: mix(a.point.s, b.point.s),
    position: mix3(a.point.position, b.point.position),
    tangent,
    normal: mix3(a.point.normal, b.point.normal),
    snow: mix3(a.snow, b.snow),
    speed: mix(a.speed, b.speed),
    loadFactor: mix(a.loadFactor, b.loadFactor),
    slope: (-Math.asin(Math.min(Math.max(tangent[2], -1), 1)) * 180) / Math.PI,
    airborne: a.airborne,
  };
}
