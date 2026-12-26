import { airDensityAt } from './atmosphere.ts';
import type { PathPoint } from './path.ts';
import type { Settings } from './settings.ts';
import { addScaled, dot, norm, type Vec3 } from './vec3.ts';

export interface Forces {
  /** Force from the snow perpendicular to travel, R = m (v² K - g_perp), newtons. */
  snow: Vec3;
  /** N = R · n. Zero or less means the skier would leave the snow. */
  normalForce: number;
  /** |R| / (m g): the g-force shown on screen. */
  loadFactor: number;
  /** Magnitudes of the three resisting forces, newtons. All act against travel. */
  friction: number;
  drag: number;
  brake: number;
  /** dv/dt, m/s². */
  acceleration: number;
}

/** How quickly the controlled skier settles onto the target speed, 1/s. */
const BRAKE_RATE = 4;

export function forcesAt(p: PathPoint, v: number, settings: Settings): Forces {
  const { mass, gravity, dragArea } = settings;
  const g: Vec3 = [0, 0, -gravity];
  const gAlong = dot(g, p.tangent);
  const gPerp = addScaled(g, p.tangent, -gAlong);

  const snowPerMass = addScaled([-gPerp[0], -gPerp[1], -gPerp[2]], p.curvature, v * v);
  const snow: Vec3 = [mass * snowPerMass[0], mass * snowPerMass[1], mass * snowPerMass[2]];
  const load = norm(snow);

  const density = settings.airDensity === 'altitude' ? airDensityAt(p.position[2]) : settings.airDensity;
  const friction = settings.friction * load;
  // v|v| rather than v² only matters inside a step that crosses v = 0.
  const drag = 0.5 * density * dragArea * v * Math.abs(v);

  const free = gAlong - (friction + drag) / mass; // acceleration without braking
  let brake = 0;
  if (settings.braking) {
    // Ask for dv/dt = -rate (v - target). A skier can only brake, and only so hard.
    const wanted = free + BRAKE_RATE * (v - settings.braking.targetSpeed);
    brake = mass * Math.min(Math.max(wanted, 0), settings.braking.maxDeceleration);
  }

  return {
    snow,
    normalForce: dot(snow, p.normal),
    loadFactor: load / (mass * gravity),
    friction,
    drag,
    brake,
    acceleration: free - brake / mass,
  };
}
