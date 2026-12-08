/** Money helpers: all payroll arithmetic rounds to 2 decimals (DJF has no minor unit in practice but kept configurable). */
export const num = (v: unknown): number => (v === null || v === undefined || v === '' ? 0 : Number(v));
export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
