/** Air density (kg/m³) at an altitude in meters, from the standard atmosphere below 11 km. */
export function airDensityAt(altitude: number): number {
  const temperature = 288.15 - 0.0065 * altitude; // K
  const pressure = 101325 * (temperature / 288.15) ** 5.25588; // Pa
  return pressure / (287.05 * temperature);
}
