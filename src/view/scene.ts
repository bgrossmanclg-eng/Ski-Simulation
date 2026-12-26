import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, DirectionalLight, HemisphereLight, type Material, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, Points, PointsMaterial,
  RingGeometry, Scene, Spherical, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import type { Vec3 } from '../physics/vec3.ts';
import type { Mountain } from '../terrain/catalog.ts';
import { raycast } from '../terrain/raycast.ts';
import type { Terrain } from '../terrain/types.ts';
import type { Frame } from '../ui/playback.ts';
import { fromThree, toThree } from './axes.ts';
import { createSkier } from './skier.ts';

const LINE_COLOR = '#e2412a';
const AIR_COLOR = '#16307a';
/** Follow camera's angle from straight up, radians. Low enough to see the slope behind the skier. */
const FOLLOW_ANGLE = 1.22;
/** Grid cells along each side of the drawn mountain. Physics never uses this grid. */
const CELLS = 360;

export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export class MountainView {
  /** Called before each frame with the seconds since the last one. */
  onTick: (dt: number) => void = () => {};
  follow = true;

  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(38, 1, 1, 20000);
  private readonly controls: OrbitControls;
  private readonly sun = new DirectionalLight('#fff1dd', 3.5);
  private readonly skier = createSkier();
  private readonly line: Line2;
  private readonly airLines: Line2[] = [];
  private readonly dots: Points<BufferGeometry, PointsMaterial>;
  private readonly airDots: Points<BufferGeometry, PointsMaterial>;
  private readonly cursor: Mesh<RingGeometry, MeshBasicMaterial>;
  private ground: Mesh[] = [];
  private mountain!: Mountain;
  /** Width of the terrain, meters, used to scale everything else. */
  private size = 1;
  private frame: Frame | null = null;
  /** How far the panels reach in from each edge of the screen, pixels. */
  private insets: Insets = { left: 0, right: 0, top: 0, bottom: 0 };
  /** Still flying in toward the skier. Ends on arrival or when the person takes over. */
  private approaching = false;
  /** Seconds left before giving up on the last bit of the approach, which a steep slope can block. */
  private approachTime = 0;
  private following = false;
  /** Showing the whole mountain, and nobody has moved the camera since. */
  private whole = false;
  private dirty = true;
  private lastTime = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly reducedMotion: boolean) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    canvas.addEventListener('webglcontextrestored', () => this.redraw());
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.scene.add(this.sun, this.sun.target, new HemisphereLight('#8dbcf0', '#b5d0ea', 1.5));

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = !reducedMotion;
    this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.addEventListener('change', () => this.redraw());
    this.controls.addEventListener('start', () => (this.approaching = this.whole = false));

    this.line = new Line2(new LineGeometry(), new LineMaterial({ color: LINE_COLOR, linewidth: 4 }));
    this.line.visible = false;
    this.dots = new Points(
      new BufferGeometry(),
      new PointsMaterial({
        map: dotTexture('#ffffff', LINE_COLOR), size: 15, sizeAttenuation: false,
        transparent: true, depthWrite: false, alphaTest: 0.4,
      }),
    );
    // Pull the dots slightly toward the camera so the slope never cuts them in half.
    this.dots.material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\ngl_Position = projectionMatrix * vec4(mvPosition.xyz * 0.985, 1.0);',
      );
    };
    this.airDots = new Points(new BufferGeometry(), this.dots.material.clone());
    this.airDots.material.map = dotTexture(AIR_COLOR, '#ffffff');
    this.airDots.material.onBeforeCompile = this.dots.material.onBeforeCompile;
    this.airDots.renderOrder = 1;
    this.airDots.visible = false;
    this.cursor = new Mesh(
      new RingGeometry(0.72, 1, 40),
      new MeshBasicMaterial({ color: LINE_COLOR, depthTest: false, transparent: true, side: 2 }),
    );
    this.cursor.visible = false;
    this.skier.object.visible = false;
    this.scene.add(this.line, this.dots, this.airDots, this.cursor, this.skier.object);

    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    this.renderer.setAnimationLoop((now) => this.tick(now));
  }

  redraw(): void {
    this.dirty = true;
  }

  /** Center the view in the part of the screen the panels leave clear. */
  setInsets(insets: Insets): void {
    this.insets = insets;
    this.resize();
    if (this.whole) this.showAll();
  }

  setMountain(mountain: Mountain): void {
    this.mountain = mountain;
    const { bounds } = mountain.terrain;
    this.size = Math.max(bounds.xmax - bounds.xmin, bounds.ymax - bounds.ymin);
    for (const mesh of this.ground) {
      mesh.geometry.dispose();
      (mesh.material as Material).dispose();
      this.scene.remove(mesh);
    }
    this.ground = buildGround(mountain.terrain, this.size);
    this.scene.add(...this.ground);

    const center = this.center();
    // Early sun, low in the east-southeast, for long shadows across the face.
    this.sun.target.position.copy(center);
    this.sun.position.copy(center).add(new Vector3(0.85, 0.52, 0.5).multiplyScalar(this.size * 1.4));
    const shadow = this.sun.shadow.camera;
    shadow.left = shadow.bottom = -this.size * 0.75;
    shadow.right = shadow.top = this.size * 0.75;
    shadow.near = this.size * 0.2;
    shadow.far = this.size * 3;
    shadow.updateProjectionMatrix();
    this.sun.shadow.normalBias = this.size / 900;

    this.camera.near = this.size / 2000;
    this.camera.far = this.size * 12;
    this.camera.updateProjectionMatrix();
    this.controls.minDistance = this.size / 60;
    this.controls.maxDistance = this.size * 5;
    this.showAll();
  }

  /** Frame the whole mountain. */
  showAll(): void {
    if (!this.mountain) return;
    this.approaching = this.following = false;
    this.whole = true;
    const { terrain, viewFrom: [east, north] } = this.mountain;
    const { xmin, xmax, ymin, ymax } = terrain.bounds;
    const center = this.center();
    const direction = toThree([east, north, 0.62]).normalize();
    this.camera.position.copy(center).add(direction);
    this.camera.lookAt(center);

    // Back away until every corner and edge midpoint fits in the clear part of the screen.
    const { clientWidth, clientHeight } = this.canvas;
    const { left, right, top, bottom } = this.insets;
    const slopeY = Math.tan((this.camera.fov * Math.PI) / 360);
    const clearX = slopeY * Math.max(clientWidth - left - right, 80) / clientHeight;
    const clearY = slopeY * Math.max(clientHeight - top - bottom, 80) / clientHeight;
    const toCamera = this.camera.quaternion.clone().invert();
    let distance = 0;
    for (const x of [xmin, center.x, xmax]) {
      for (const y of [ymin, -center.z, ymax]) {
        const p = toThree([x, y, terrain.height(x, y)]).sub(center).applyQuaternion(toCamera);
        distance = Math.max(distance, p.z + Math.abs(p.x) / clearX, p.z + Math.abs(p.y) / clearY);
      }
    }
    this.controls.target.copy(center);
    this.camera.position.copy(center).addScaledVector(direction, distance * 1.06);
    this.controls.update();
    this.redraw();
  }

  setLine(points: Vec3[], air: Vec3[][] = []): void {
    this.showPolyline(this.line, points);
    for (const old of this.airLines.splice(0)) {
      old.geometry.dispose();
      old.material.dispose();
      this.scene.remove(old);
    }
    for (const span of air) {
      const mark = new Line2(new LineGeometry(), new LineMaterial({
        color: AIR_COLOR, linewidth: 9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      }));
      this.showPolyline(mark, span);
      this.airLines.push(mark);
      this.scene.add(mark);
    }
    this.showDots(this.airDots, air.map((span) => this.lifted(span[0])));
    this.redraw();
  }

  setDots(clicks: readonly (readonly [number, number])[]): void {
    this.showDots(this.dots, clicks.map(([x, y]) => this.lifted([x, y, this.mountain.terrain.height(x, y)])));
    this.redraw();
  }

  private showDots(dots: Points, at: Vector3[]): void {
    dots.geometry.dispose();
    dots.geometry = new BufferGeometry().setFromPoints(at);
    dots.visible = at.length > 0;
  }

  get isFollowing(): boolean {
    return this.following;
  }

  /** Turn and zoom from the keyboard, the same moves as dragging and scrolling. */
  turn(around: number, over: number, zoom: number): void {
    this.approaching = this.whole = false;
    const arc = new Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    arc.theta += around;
    arc.phi = Math.max(arc.phi + over, 0.05);
    arc.radius *= zoom;
    this.camera.position.setFromSpherical(arc).add(this.controls.target);
    this.controls.update();
    this.redraw();
  }

  /** The ring showing where the next point would go. */
  setCursor(spot: [number, number] | null): void {
    this.cursor.visible = spot !== null;
    if (spot) {
      const [x, y] = spot;
      const [zx, zy] = this.mountain.terrain.gradient(x, y);
      this.cursor.position.copy(this.lifted([x, y, this.mountain.terrain.height(x, y)]));
      this.cursor.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), toThree([-zx, -zy, 1]).normalize());
    }
    this.redraw();
  }

  setSkier(frame: Frame | null): void {
    this.frame = frame;
    this.skier.object.visible = frame !== null;
    this.redraw();
  }

  /** Move in on the skier and keep them in view until someone asks for the whole mountain. */
  startFollowing(): void {
    if (!this.follow) return;
    this.whole = false;
    this.following = this.approaching = true;
    this.approachTime = 6;
    this.redraw();
  }

  stopFollowing(): void {
    this.following = this.approaching = false;
  }

  /** The spot on the snow under a point on the screen, or null. */
  pick(clientX: number, clientY: number): [number, number] | null {
    const { left, top, width, height } = this.canvas.getBoundingClientRect();
    const screen = new Vector2(((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2);
    const through = new Vector3(screen.x, screen.y, 0.5).unproject(this.camera);
    const direction = through.sub(this.camera.position).normalize();
    return raycast(this.mountain.terrain, fromThree(this.camera.position), fromThree(direction));
  }

  private center(): Vector3 {
    const { height, bounds } = this.mountain.terrain;
    const x = (bounds.xmin + bounds.xmax) / 2;
    const y = (bounds.ymin + bounds.ymax) / 2;
    return toThree([x, y, height(x, y)]);
  }

  /** Just above the snow. The snow itself is drawn slightly farther away, so lines stay clean. */
  private lifted(p: Vec3): Vector3 {
    return toThree([p[0], p[1], p[2] + 0.02]);
  }

  private showPolyline(line: Line2, points: Vec3[]): void {
    line.visible = points.length > 1;
    if (!line.visible) return;
    line.geometry.dispose();
    line.geometry = new LineGeometry();
    line.geometry.setPositions(points.flatMap((p) => this.lifted(p).toArray()));
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.canvas;
    if (clientWidth === 0 || clientHeight === 0) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    const { left, right, top, bottom } = this.insets;
    this.camera.setViewOffset(
      clientWidth, clientHeight, (right - left) / 2, (bottom - top) / 2, clientWidth, clientHeight,
    );
    this.redraw();
  }

  private tick(now: number): void {
    const dt = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;
    this.onTick(dt);
    if (this.following && this.frame) this.trackSkier(dt);
    this.controls.update();
    if (!this.dirty || !this.mountain) return;
    this.dirty = false;
    this.keepAboveSnow();

    if (this.frame) {
      const distance = this.camera.position.distanceTo(toThree(this.frame.position));
      // Life size up close, but never too small to see from far away.
      this.skier.pose(this.frame, Math.max(1, distance * 0.018));
    }
    if (this.cursor.visible) {
      this.cursor.scale.setScalar(this.camera.position.distanceTo(this.cursor.position) * 0.009);
    }
    this.renderer.render(this.scene, this.camera);
  }

  private trackSkier(dt: number): void {
    const target = this.controls.target;
    const goal = toThree(this.frame!.position);
    const ease = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 5);
    const shift = goal.sub(target).multiplyScalar(ease);
    target.add(shift);
    this.camera.position.add(shift);
    if (this.approaching) {
      const offset = this.camera.position.clone().sub(target);
      const arc = new Spherical().setFromVector3(offset);
      const wanted = Math.min(arc.radius, Math.max(40, this.size * 0.026));
      const blend = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 1.6);
      arc.radius += (wanted - arc.radius) * blend;
      arc.phi += (FOLLOW_ANGLE - arc.phi) * blend;
      this.camera.position.copy(target).add(offset.setFromSpherical(arc));
      this.approachTime -= dt;
      const arrived = arc.radius < wanted * 1.02 && Math.abs(arc.phi - FOLLOW_ANGLE) < 0.02;
      if (arrived || this.approachTime <= 0) this.approaching = false;
      this.redraw();
    }
    if (shift.lengthSq() > 1e-8) this.redraw();
  }

  private keepAboveSnow(): void {
    const { terrain } = this.mountain;
    const [x, y, z] = fromThree(this.camera.position);
    const { xmin, xmax, ymin, ymax } = terrain.bounds;
    if (x < xmin || x > xmax || y < ymin || y > ymax) return;
    const lowest = terrain.height(x, y) + this.size / 300;
    if (z >= lowest) return;
    this.camera.position.y = lowest;
    this.camera.lookAt(this.controls.target);
  }
}

/** The mountain as a cut block: snow on top, ice-blue sides. */
function buildGround(terrain: Terrain, size: number): Mesh[] {
  const { xmin, xmax, ymin, ymax } = terrain.bounds;
  const n = CELLS + 1;
  const positions = new Float32Array(n * n * 3);
  const normals = new Float32Array(n * n * 3);
  let lowest = Infinity;
  let highest = -Infinity;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = xmin + ((xmax - xmin) * i) / CELLS;
      const y = ymin + ((ymax - ymin) * j) / CELLS;
      const z = terrain.height(x, y);
      lowest = Math.min(lowest, z);
      highest = Math.max(highest, z);
      const [zx, zy] = terrain.gradient(x, y);
      const k = 3 * (j * n + i);
      toThree([x, y, z]).toArray(positions, k);
      toThree([-zx, -zy, 1]).normalize().toArray(normals, k);
    }
  }
  const index: number[] = [];
  for (let j = 0; j < CELLS; j++) {
    for (let i = 0; i < CELLS; i++) {
      const a = j * n + i;
      index.push(a, a + 1, a + n + 1, a, a + n + 1, a + n);
    }
  }
  const top = new BufferGeometry();
  top.setAttribute('position', new BufferAttribute(positions, 3));
  top.setAttribute('normal', new BufferAttribute(normals, 3));
  top.setIndex(index);

  const snow = new MeshStandardMaterial({
    color: '#f7f9fd', roughness: 0.92, polygonOffset: true, polygonOffsetFactor: 6, polygonOffsetUnits: 4,
  });
  // Faint contour lines, evenly spaced in elevation, so that white snow still shows its shape.
  // Finer sets, 5 and 25 times closer, fade in as the camera approaches.
  const interval = niceInterval((highest - lowest) / 24);
  // Three.js reuses compiled shaders; without its own key every mountain would get the first one's spacing.
  snow.customProgramCacheKey = () => `contours ${interval}`;
  snow.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vElevation;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvElevation = position.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vElevation;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float contour = 0.0;
        for (int i = 0; i < 3; i++) {
          float level = vElevation / ${interval.toFixed(3)} * pow(5.0, float(i));
          float width = fwidth(level);
          float line = 1.0 - smoothstep(0.0, width * 1.3, abs(fract(level - 0.5) - 0.5));
          float fade = i == 0 ? 1.0 - smoothstep(0.15, 0.5, width) : 1.0 - smoothstep(0.012, 0.05, width);
          contour = max(contour, line * fade * (i == 0 ? 0.5 : 0.28));
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.43, 0.70), contour);`,
      );
  };
  const topMesh = new Mesh(top, snow);
  topMesh.castShadow = topMesh.receiveShadow = true;

  // The four cut sides, from the snow's edge down to a flat base.
  const base = lowest - size * 0.045;
  const sidePositions: number[] = [];
  const sideColors: number[] = [];
  const rim = new Color('#a9c0e2');
  const foot = new Color('#5f7fb5');
  const wall = (corner: (t: number) => [number, number]) => {
    for (let i = 0; i < CELLS; i++) {
      const [ax, ay] = corner(i / CELLS);
      const [bx, by] = corner((i + 1) / CELLS);
      const quad: [number, number, number, Color][] = [
        [ax, ay, terrain.height(ax, ay), rim], [ax, ay, base, foot], [bx, by, base, foot],
        [ax, ay, terrain.height(ax, ay), rim], [bx, by, base, foot], [bx, by, terrain.height(bx, by), rim],
      ];
      for (const [x, y, z, color] of quad) {
        sidePositions.push(...toThree([x, y, z]).toArray());
        sideColors.push(color.r, color.g, color.b);
      }
    }
  };
  const across = (t: number) => xmin + (xmax - xmin) * t;
  const up = (t: number) => ymin + (ymax - ymin) * t;
  wall((t) => [across(t), ymin]);
  wall((t) => [xmax, up(t)]);
  wall((t) => [across(1 - t), ymax]);
  wall((t) => [xmin, up(1 - t)]);
  const sides = new BufferGeometry();
  sides.setAttribute('position', new BufferAttribute(new Float32Array(sidePositions), 3));
  sides.setAttribute('color', new BufferAttribute(new Float32Array(sideColors), 3));
  return [topMesh, new Mesh(sides, new MeshBasicMaterial({ vertexColors: true }))];
}

function niceInterval(rough: number): number {
  const power = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 5, 10].map((m) => m * power).find((step) => step >= rough)!;
}

function dotTexture(fill: string, edge: string): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d')!;
  context.arc(32, 32, 26, 0, 2 * Math.PI);
  context.fillStyle = fill;
  context.fill();
  context.lineWidth = 11;
  context.strokeStyle = edge;
  context.stroke();
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
