import { useState } from 'react';

interface TvRepControlsProps {
  initialReps: number;
  disabled: boolean;
  onComplete: (reps: number | null) => void;
}

export function TvRepControls({ initialReps, disabled, onComplete }: TvRepControlsProps) {
  const [reps, setReps] = useState(initialReps);
  const adjust = (delta: number) => setReps((value) => Math.max(0, value + delta));

  return (
    <div
      className="tv-rep-controls"
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          event.stopPropagation();
          if (!disabled) adjust(event.key === 'ArrowRight' ? 1 : -1);
        }
      }}
    >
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
        onClick={() => onComplete(reps)}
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
      <p className="muted tv-remote-hint">← → Adjust reps · ↑ ↓ Choose action · OK Confirm</p>
    </div>
  );
}
