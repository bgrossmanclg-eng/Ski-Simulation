export interface Braking {
  /** Speed the skier tries not to exceed, m/s. */
  targetSpeed: number;
  /** Hardest braking available, m/s². */
  maxDeceleration: number;
}

export interface Settings {
  /** Skier and gear, kg. */
  mass: number;
  /** m/s² */
  gravity: number;
  /** Snow friction coefficient μ. */
  friction: number;
  /** Drag area CdA, m². */
  dragArea: number;
  /** kg/m³, or computed from the skier's current altitude. */
  airDensity: number | 'altitude';
  /** null means never brake. */
  braking: Braking | null;
  /** m/s. The interface uses 0.5; tests that begin "from rest" use 0. */
  startSpeed: number;
  /** Integration step, seconds. At most 0.01. */
  timeStep: number;
}

/** These are illustrative estimates for a simple model. */
export const SNOW = {
  'Fast groomer': 0.03,
  'Packed powder': 0.05,
  'Soft snow': 0.08,
  'Wet and heavy': 0.12,
} as const;

export const DEFAULT_BRAKING: Braking = { targetSpeed: 12, maxDeceleration: 3 };

export const DEFAULT_SETTINGS: Settings = {
  mass: 80,
  gravity: 9.81,
  friction: SNOW['Packed powder'],
  dragArea: 0.6,
  airDensity: 'altitude',
  braking: DEFAULT_BRAKING,
  startSpeed: 0.5,
  timeStep: 0.005,
};

/** What each ski style changes. */
export const STYLES = {
  Controlled: { braking: DEFAULT_BRAKING, dragArea: 0.6 },
  'Straight-line': { braking: null, dragArea: 0.6 },
  Racer: { braking: null, dragArea: 0.3, friction: 0.03 },
} satisfies Record<string, Partial<Settings>>;

export function checkSettings(s: Settings): void {
  const require = (ok: boolean, message: string) => {
    if (!ok) throw new RangeError(message);
  };
  const nonNegative = (x: number) => Number.isFinite(x) && x >= 0;
  require(Number.isFinite(s.mass) && s.mass > 0, 'Mass must be greater than 0.');
  require(Number.isFinite(s.gravity) && s.gravity > 0, 'Gravity must be greater than 0.');
  require(nonNegative(s.friction), 'Friction cannot be negative.');
  require(nonNegative(s.dragArea), 'Drag area cannot be negative.');
  require(s.airDensity === 'altitude' || nonNegative(s.airDensity), 'Air density cannot be negative.');
  require(nonNegative(s.startSpeed), 'Starting speed cannot be negative.');
  require(s.timeStep > 0 && s.timeStep <= 0.01, 'The time step must be between 0 and 0.01 s.');
  if (s.braking) {
    require(s.braking.targetSpeed >= 1 && Number.isFinite(s.braking.targetSpeed),
      'The controlled speed must be at least 1 m/s.');
    require(nonNegative(s.braking.maxDeceleration), 'Braking cannot be negative.');
  }
}
