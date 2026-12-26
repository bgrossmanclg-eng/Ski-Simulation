/** A natural cubic spline through (u[i], f[i]): continuous second derivative, zero at both ends. */
export interface Spline {
  /** [value, first derivative, second derivative] at u. */
  at(u: number): [number, number, number];
}

export function naturalCubicSpline(u: readonly number[], f: readonly number[]): Spline {
  const n = u.length;
  if (n < 2 || f.length !== n) throw new Error('A spline needs at least two points.');

  // Solve the tridiagonal system for the second derivatives M[i], with M[0] = M[n-1] = 0.
  const M = new Array<number>(n).fill(0);
  const upper = new Array<number>(n).fill(0);
  const rhs = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const h0 = u[i] - u[i - 1];
    const h1 = u[i + 1] - u[i];
    const pivot = 2 * (h0 + h1) - h0 * upper[i - 1];
    upper[i] = h1 / pivot;
    const slopeChange = (f[i + 1] - f[i]) / h1 - (f[i] - f[i - 1]) / h0;
    rhs[i] = (6 * slopeChange - h0 * rhs[i - 1]) / pivot;
  }
  for (let i = n - 2; i >= 1; i--) M[i] = rhs[i] - upper[i] * M[i + 1];

  return {
    at(x) {
      let lo = 0;
      let hi = n - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (u[mid] <= x) lo = mid;
        else hi = mid;
      }
      const h = u[hi] - u[lo];
      const a = (u[hi] - x) / h;
      const b = (x - u[lo]) / h;
      return [
        a * f[lo] + b * f[hi] + (((a ** 3 - a) * M[lo] + (b ** 3 - b) * M[hi]) * h * h) / 6,
        (f[hi] - f[lo]) / h + (((1 - 3 * a * a) * M[lo] + (3 * b * b - 1) * M[hi]) * h) / 6,
        a * M[lo] + b * M[hi],
      ];
    },
  };
}
