/** Axes: x east, y north, z up. Everything in meters. */
export interface Bounds {
  xmin: number;
  xmax: number;
  ymin: number;
  ymax: number;
}

export interface Terrain {
  /** Elevation above sea level, meters. */
  height(x: number, y: number): number;
  /** [dz/dx, dz/dy], dimensionless. */
  gradient(x: number, y: number): [number, number];
  /** [zxx, zxy, zyy], 1/meters. */
  hessian(x: number, y: number): [number, number, number];
  bounds: Bounds;
}
