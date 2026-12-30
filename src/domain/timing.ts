export const MAX_SET_REST_SEC = 60;
export const ARM_FOCUS_ID = 'arm-focus-12w-v1';

export function capSetRestSec(restSec: number, programId?: string): number {
  return Math.min(programId === ARM_FOCUS_ID ? 180 : MAX_SET_REST_SEC, Math.max(0, restSec));
}
