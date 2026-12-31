import { useState } from 'react';
import { BAND_LEVELS } from '../../domain/types';
import type { SetActual } from '../program/model';

interface TvRepControlsProps {
  initialReps: number;
  disabled: boolean;
  initialLoad?: SetActual;
  stepLb?: number;
  onComplete: (reps: number | null, actual?: SetActual) => void;
}

export function TvRepControls({
  initialReps,
  disabled,
  onComplete,
  initialLoad,
  stepLb = 5,
}: TvRepControlsProps) {
  const [reps, setReps] = useState(initialReps);
  const [actual, setActual] = useState(initialLoad);
  const bodyweight = !!actual && !actual.band && actual.weightLb <= 0;
  const changeLoad = (delta: number) => {
    if (!actual || bodyweight) return;
    if (actual.band) {
      const i = BAND_LEVELS.indexOf(actual.band) + delta;
      setActual({ ...actual, band: BAND_LEVELS[Math.max(0, Math.min(BAND_LEVELS.length - 1, i))] });
      return;
    }
    setActual({
      ...actual,
      weightLb: Math.max(stepLb, Math.min(50, actual.weightLb + delta * stepLb)),
    });
  };
  const adjust = (delta: number) => setReps((value) => Math.max(0, value + delta));

  return (
    <div
      className="tv-rep-controls"
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          event.stopPropagation();
          const delta = event.key === 'ArrowRight' ? 1 : -1;
          if (!disabled) {
            if ((event.target as HTMLElement).closest('[data-load]')) changeLoad(delta);
            else adjust(delta);
          }
        }
      }}
    >
      {actual && !bodyweight && (
        <div className="row arm-load" data-load>
          <button
            type="button"
            disabled={disabled}
            aria-label="Decrease load"
            onClick={() => changeLoad(-1)}
          >
            −
          </button>
          <button
            type="button"
            disabled={disabled || !!actual.band}
            onClick={() =>
              setActual({ ...actual, loadUnit: actual.loadUnit === 'each' ? 'single' : 'each' })
            }
          >
            {actual.band
              ? `${actual.band.replace('-', ' ')} band`
              : `${actual.weightLb} lb ${actual.loadUnit === 'single' ? 'single' : 'each'}`}
          </button>
          <button
            type="button"
            disabled={disabled}
            aria-label="Increase load"
            onClick={() => changeLoad(1)}
          >
            +
          </button>
        </div>
      )}
      <div className="tv-rep-counter">
        <button
          type="button"
          data-tv-pointer
          tabIndex={-1}
          aria-label="Decrease reps"
          disabled={disabled || reps === 0}
          onClick={() => adjust(-1)}
        >
          −
        </button>
        <output aria-live="polite" aria-label="Reps completed">
          {reps}
          <span>reps</span>
        </output>
        <button
          type="button"
          data-tv-pointer
          tabIndex={-1}
          aria-label="Increase reps"
          disabled={disabled}
          onClick={() => adjust(1)}
        >
          +
        </button>
      </div>
      <button
        type="button"
        className="primary tv-log-button"
        data-tv-primary
        disabled={disabled}
        onClick={() => onComplete(reps, actual)}
      >
        Log {reps} reps &amp; continue
      </button>
      <button
        type="button"
        className="danger tv-skip-button"
        disabled={disabled}
        onClick={() => onComplete(null)}
      >
        Skip set
      </button>
      {actual && (
        <div className="row arm-effort">
          <button
            type="button"
            disabled={disabled}
            aria-pressed={!actual.clean}
            onClick={() => setActual({ ...actual, clean: !actual.clean })}
          >
            {actual.clean ? 'Clean reps' : 'Form broke'}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              setActual({
                ...actual,
                repsLeft: actual.repsLeft === 4 ? undefined : (actual.repsLeft ?? -1) + 1,
              })
            }
          >
            Reps left · {actual.repsLeft === 4 ? '4+' : (actual.repsLeft ?? 'Optional')}
          </button>
        </div>
      )}
      <p className="muted tv-remote-hint">← → Adjust reps · ↑ ↓ Choose action · OK Confirm</p>
    </div>
  );
}
