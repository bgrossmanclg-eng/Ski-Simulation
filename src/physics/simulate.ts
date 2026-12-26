import type { Terrain } from '../terrain/types.ts';
import { forcesAt } from './forces.ts';
import { buildPath, type PathPoint, type SkiPath } from './path.ts';
import { checkSettings, type Settings } from './settings.ts';
import type { Vec3 } from './vec3.ts';

/** All in joules. Their sum is the constant total. */
export interface Energy {
  kinetic: number;
  /** Measured from the lowest point on the line. */
  potential: number;
  frictionHeat: number;
  dragHeat: number;
  brakeHeat: number;
}

export interface Sample {
  time: number;
  point: PathPoint;
  /** m/s */
  speed: number;
  /** dv/dt along the path, m/s². */
  acceleration: number;
  /** Newtons. Zero or less means the skier would be in the air. */
  normalForce: number;
  loadFactor: number;
  /** Force from the snow, newtons. A balanced skier leans along it. */
  snow: Vec3;
  airborne: boolean;
  energy: Energy;
}

export type Ending =
  /** Reached the end of the line. */
  | 'finished'
  /** Ran out of speed where the slope cannot overcome friction. */
  | 'stopped'
  /** Still moving after MAX_TIME. */
  | 'timeout';

export interface Run {
  path: SkiPath;
  settings: Settings;
  samples: Sample[];
  ending: Ending;
  /** Places the skier would leave the snow. Phase 1 marks them and stays on the line. */
  air: { start: Sample; end: Sample }[];
  /** Largest change in total energy, as a fraction of the starting total. A check on the math. */
  energyDrift: number;
}

export const totalEnergy = (e: Energy): number =>
  e.kinetic + e.potential + e.frictionHeat + e.dragHeat + e.brakeHeat;

const MAX_TIME = 3600;
/** Roughly how often to record a sample, seconds. The step itself is finer. */
const SAMPLE_INTERVAL = 0.02;

/** [s, v, heat from friction, heat from drag, heat from braking] */
type State = readonly [number, number, number, number, number];

export function simulate(
  terrain: Terrain,
  clicks: readonly (readonly [number, number])[],
  settings: Settings,
): Run {
  return simulatePath(buildPath(clicks, terrain), settings);
}

export function simulatePath(path: SkiPath, settings: Settings): Run {
  checkSettings(settings);
  const { mass, gravity, timeStep } = settings;

  const derivative = ([s, v]: State): State => {
    const f = forcesAt(path.at(s), v, settings);
    // Each resisting force turns energy into heat at the rate (force)(speed).
    return [v, f.acceleration, f.friction * v, f.drag * v, f.brake * v];
  };
  const advance = (y: State, k: State, h: number): State =>
    [y[0] + h * k[0], y[1] + h * k[1], y[2] + h * k[2], y[3] + h * k[3], y[4] + h * k[4]];
  const rk4 = (y: State, h: number): State => {
    const k1 = derivative(y);
    const k2 = derivative(advance(y, k1, h / 2));
    const k3 = derivative(advance(y, k2, h / 2));
    const k4 = derivative(advance(y, k3, h));
    return advance(advance(advance(advance(y, k1, h / 6), k2, h / 3), k3, h / 3), k4, h / 6);
  };
  /** Shorten a step of length h so that it ends where `past` first becomes true. */
  const shorten = (y: State, h: number, past: (next: State) => boolean): number => {
    let lo = 0;
    let hi = h;
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2;
      if (past(rk4(y, mid))) hi = mid;
      else lo = mid;
    }
    return hi;
  };

  const sampleAt = (time: number, [s, v, frictionHeat, dragHeat, brakeHeat]: State): Sample => {
    const point = path.at(s);
    const f = forcesAt(point, v, settings);
    return {
      time,
      point,
      speed: v,
      acceleration: f.acceleration,
      normalForce: f.normalForce,
      loadFactor: f.loadFactor,
      snow: f.snow,
      airborne: f.normalForce <= 0,
      energy: {
        kinetic: 0.5 * mass * v * v,
        potential: mass * gravity * (point.position[2] - path.lowest),
        frictionHeat,
        dragHeat,
        brakeHeat,
      },
    };
  };

  let state: State = [0, settings.startSpeed, 0, 0, 0];
  let time = 0;
  let sample = sampleAt(0, state);
  const samples = [sample];
  const air: Run['air'] = [];
  const startEnergy = totalEnergy(sample.energy);
  let worstEnergy = 0;
  const stepsPerSample = Math.max(1, Math.round(SAMPLE_INTERVAL / timeStep));

  let ending: Ending | null = null;
  // At rest with nothing pulling the skier forward: friction holds, it never pushes backward.
  if (state[1] === 0 && sample.acceleration <= 0) ending = 'stopped';
  if (sample.airborne) air.push({ start: sample, end: sample });

  for (let step = 1; ending === null; step++) {
    let h = timeStep;
    let next = rk4(state, h);
    if (next[1] <= 0) {
      h = shorten(state, h, (y) => y[1] <= 0);
      const stopped = rk4(state, h);
      next = [stopped[0], 0, stopped[2], stopped[3], stopped[4]];
      ending = 'stopped';
    }
    if (next[0] >= path.length) {
      h = shorten(state, h, (y) => y[0] >= path.length);
      next = rk4(state, h);
      ending = 'finished';
    }
    state = next;
    time += h;
    if (ending === null && time >= MAX_TIME) ending = 'timeout';

    const wasAirborne = sample.airborne;
    sample = sampleAt(time, state);
    worstEnergy = Math.max(worstEnergy, Math.abs(totalEnergy(sample.energy) - startEnergy));

    const airChanged = sample.airborne !== wasAirborne;
    if (sample.airborne && !wasAirborne) air.push({ start: sample, end: sample });
    else if (sample.airborne) air[air.length - 1].end = sample;
    if (ending !== null || airChanged || step % stepsPerSample === 0) samples.push(sample);
  }

  return {
    path,
    settings,
    samples,
    ending,
    air,
    energyDrift: startEnergy > 0 ? worstEnergy / startEnergy : 0,
  };
}
