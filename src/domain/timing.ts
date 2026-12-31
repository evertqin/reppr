import type { PlanBlock, PlanItem } from './types';

export const MAX_SET_REST_SEC = 60;
export const HYPERTROPHY_ID = 'hypertrophy-12w-v1';
export const ARM_FOCUS_ID = 'arm-focus-12w-v1';
export const CHEST_ARMS_ID = 'chest-arms-12w-v1';

export function capSetRestSec(restSec: number, programId?: string): number {
  return Math.min(programId === ARM_FOCUS_ID ? 180 : MAX_SET_REST_SEC, Math.max(0, restSec));
}

/** Recover after the exercise just completed, including in older saved hypertrophy sessions. */
export function exerciseTransitionRestSec(block: PlanBlock, item: PlanItem): number {
  return item.programmed?.programId === HYPERTROPHY_ID
    ? capSetRestSec(item.scheme.restSec, item.programmed.programId)
    : block.interItemRestSec;
}
