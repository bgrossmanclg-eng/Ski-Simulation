/** Everything inside the app is SI. These convert only for display. */
export interface Units {
  speed: { label: string; perSI: number };
  length: { label: string; perSI: number };
}

export const UNITS = {
  us: { speed: { label: 'mph', perSI: 3600 / 1609.344 }, length: { label: 'ft', perSI: 1 / 0.3048 } },
  si: { speed: { label: 'm/s', perSI: 1 }, length: { label: 'm', perSI: 1 } },
} satisfies Record<string, Units>;

/** A length rounded to a whole number, with its unit: "1,240 ft". */
export const formatLength = (meters: number, units: Units): string =>
  `${Math.round(meters * units.length.perSI).toLocaleString('en-US')} ${units.length.label}`;

export const formatSpeed = (speed: number, units: Units): string =>
  `${(speed * units.speed.perSI).toFixed(1)} ${units.speed.label}`;

/** Round axis values from 0 to at least max, in steps of 1, 2 or 5 times a power of ten. */
export function ticks(max: number, count: number): number[] {
  const rough = max / count || 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough * 0.999)!;
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => +(i * step).toPrecision(12));
}
