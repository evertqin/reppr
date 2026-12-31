import { defaultVariant } from '../../animation/resolveDemo';
import type { BandLevel, Equipment, Exercise } from '../../domain/types';
import type { WorkStep } from './machine';

const equipmentNames: Record<Equipment, string> = {
  none: 'No equipment',
  dumbbells: 'Dumbbells',
  bands: 'Resistance bands',
  pullupBar: 'Pull-up bar',
  bench: 'Bench',
  barbell: 'Barbell',
};

export function setupLoadLabel(
  exercise: Pick<Exercise, 'id' | 'equipment'>,
  weightLb?: number,
  unit?: 'each' | 'single',
  band?: BandLevel,
): string {
  if (band) return `${band.replace('-', ' ')} band`;
  if (weightLb == null) return exercise.equipment.every((e) => e === 'none') ? 'Bodyweight' : 'Choose load';
  if (weightLb <= 0) return 'Bodyweight';
  if (!exercise.equipment.includes('dumbbells') && !unit) return `${weightLb} lb`;
  return `${weightLb} lb ${unit ?? defaultVariant(exercise.id)}`;
}

export function setupEquipmentLabel(exercise: Exercise, step: WorkStep): string {
  return exercise.equipment.map((e) => {
    if (e === 'dumbbells') {
      if (step.loadUnit == null && step.prescribedWeightLb == null) return equipmentNames[e];
      const unit = step.loadUnit ?? defaultVariant(exercise.id);
      return unit === 'single' ? '1 dumbbell' : '2 dumbbells';
    }
    return equipmentNames[e];
  }).join(' / ') || 'No equipment';
}

export function setupTarget(step: WorkStep): string {
  if (step.repRange) return `${step.repRange.min}-${step.repRange.max} reps`;
  if (step.reps != null) return `${step.reps} reps`;
  return `${step.durationSec ?? 0} seconds`;
}
