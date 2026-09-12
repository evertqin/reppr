export const MAX_SET_REST_SEC = 60;

export function capSetRestSec(restSec: number): number {
  return Math.min(MAX_SET_REST_SEC, Math.max(0, restSec));
}
