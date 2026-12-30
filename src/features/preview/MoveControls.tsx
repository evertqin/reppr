export function MoveControls({
  index,
  count,
  onMove,
  compact = false,
}: {
  index: number;
  count: number;
  onMove: (delta: -1 | 1) => void;
  compact?: boolean;
}) {
  return (
    <>
      <button type="button" aria-label="Move up" disabled={!index} onClick={() => onMove(-1)}>
        {compact ? '↑' : 'Move up'}
      </button>
      <button
        type="button"
        aria-label="Move down"
        disabled={index === count - 1}
        onClick={() => onMove(1)}
      >
        {compact ? '↓' : 'Move down'}
      </button>
    </>
  );
}
