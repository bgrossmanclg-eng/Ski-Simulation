import { Vector3 } from 'three';
import type { Vec3 } from '../physics/vec3.ts';

/** Ours: x east, y north, z up. Three.js: x east, y up, z south. Convert only here. */
export const toThree = ([x, y, z]: Vec3, target = new Vector3()): Vector3 => target.set(x, z, -y);
export const fromThree = ({ x, y, z }: Vector3): Vec3 => [x, -z, y];
