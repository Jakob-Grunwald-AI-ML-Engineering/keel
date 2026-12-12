/** Rounded to 4 decimals, never -0: sub-pixel exact and stable across ports and fixtures. */
export const round4 = (n: number): number => Math.round(n * 1e4) / 1e4 + 0;
