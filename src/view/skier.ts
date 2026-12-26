import {
  BoxGeometry, CapsuleGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, SphereGeometry, Vector3,
} from 'three';
import type { Frame } from '../ui/playback.ts';
import { toThree } from './axes.ts';

/** A simple figure about 1.8 m tall, facing +z with y up, standing at the origin. */
export function createSkier(): { object: Group; pose(frame: Frame, scale: number): void } {
  const object = new Group();
  const paint = (color: string) => new MeshStandardMaterial({ color, roughness: 0.75 });
  const jacket = paint('#e2412a');
  const trousers = paint('#1c2b4d');
  const skis = paint('#f2b705');
  const dark = paint('#11192c');

  /** A rounded limb from a to b. */
  const limb = (a: [number, number, number], b: [number, number, number], radius: number, material: MeshStandardMaterial) => {
    const from = new Vector3(...a);
    const along = new Vector3(...b).sub(from);
    const mesh = new Mesh(new CapsuleGeometry(radius, along.length(), 4, 10), material);
    mesh.position.copy(from).addScaledVector(along, 0.5);
    mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), along.normalize());
    object.add(mesh);
  };

  for (const side of [-1, 1]) {
    const x = side * 0.17;
    const ski = new Mesh(new BoxGeometry(0.1, 0.03, 1.75), skis);
    ski.position.set(x, 0.02, 0.1);
    const tip = new Mesh(new BoxGeometry(0.1, 0.03, 0.2), skis);
    tip.position.set(x, 0.065, 1.05);
    tip.rotation.x = -0.5;
    object.add(ski, tip);
    limb([x, 0.1, 0], [x, 0.5, 0.2], 0.075, trousers); // boot to knee
    limb([x, 0.5, 0.2], [x * 0.7, 0.85, -0.12], 0.095, trousers); // knee to hip
    limb([x * 1.3, 1.28, 0.16], [side * 0.4, 1.02, 0.22], 0.06, jacket); // upper arm
    limb([side * 0.4, 1.02, 0.22], [side * 0.38, 1.0, 0.5], 0.05, jacket); // forearm
    limb([side * 0.38, 1.02, 0.52], [side * 0.5, 0.45, -0.45], 0.014, dark); // pole
  }
  limb([0, 0.88, -0.1], [0, 1.3, 0.14], 0.18, jacket);
  const head = new Mesh(new SphereGeometry(0.15, 20, 14), dark);
  head.position.set(0, 1.62, 0.24);
  object.add(head);
  object.traverse((part) => (part.castShadow = true));
  object.matrixAutoUpdate = false;

  const forward = new Vector3();
  const up = new Vector3();
  const side = new Vector3();
  const basis = new Matrix4();
  return {
    object,
    pose(frame, scale) {
      toThree(frame.tangent, forward).normalize();
      // A balanced skier leans along the force from the snow. With almost no force, stand upright.
      toThree(frame.airborne || frame.loadFactor < 0.2 ? frame.normal : frame.snow, up);
      up.addScaledVector(forward, -up.dot(forward)).normalize();
      side.crossVectors(up, forward);
      basis.makeBasis(side, up, forward);
      object.matrix.copy(basis).scale(new Vector3(scale, scale, scale));
      object.matrix.setPosition(toThree(frame.position, side));
      object.matrixWorldNeedsUpdate = true;
    },
  };
}
